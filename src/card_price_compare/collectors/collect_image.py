from __future__ import annotations

import io
import logging
import re
import subprocess
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import median

import numpy as np
from PIL import Image, ImageFilter, ImageOps

from ..models import PriceRecord
from ..normalize import build_match_key, classify_product_kind, clean_text, detect_condition


LOGGER = logging.getLogger(__name__)

SOURCE_URL = "https://x.com/collect_tendo"
DRIVE_FOLDER_NAME = "コレクト画像"
DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files"
DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.readonly"

# Prices older than this are dropped rather than compared with today's prices.
MAX_AGE_DAYS = 3
# A price outside this range of the other stores' median is treated as a misread.
OUTLIER_RATIO_RANGE = (0.5, 1.6)
NEEDS_CHECK_STATUS = "needs_check"

# The shop renders every price image from one 1920px-wide template.
TEMPLATE_WIDTH = 1920
HEADER_BOTTOM = 262
# Digits start to be confused below this width.
MINIMUM_WIDTH = 1000
# Cards are pure white (blue 255); the page and the price rows are cream (blue ~232).
WHITE_BLUE_LEVEL = 244
ROW_LABELS = {
    "シュリンク付き": ("シュリンク付き", "shrink_wrapped"),
    "シュリンクなし": ("シュリンクなし", "no_shrink"),
    "買取価格": ("", ""),
}
_PRICE_TEXT_RE = re.compile(r"¥?(\d{1,3}(?:,\d{3})+|\d{3})")

# (image crop, "text" | "price") -> recognized text
Recognizer = Callable[[Image.Image, str], str]


class CollectImageError(ValueError):
    """The image does not look like the shop's price template."""


@dataclass(frozen=True, slots=True)
class PriceRow:
    label: tuple[int, int, int, int]
    price: tuple[int, int, int, int]


@dataclass(frozen=True, slots=True)
class Card:
    title: tuple[int, int, int, int]
    rows: tuple[PriceRow, ...]


def recognize_with_tesseract(image: Image.Image, kind: str) -> str:
    command = ["tesseract", "stdin", "stdout"]
    if kind == "price":
        command += ["-l", "eng", "--psm", "7", "-c", "tessedit_char_whitelist=0123456789,¥"]
    else:
        command += ["-l", "jpn", "--psm", "7"]
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    result = subprocess.run(
        command, input=buffer.getvalue(), capture_output=True, check=True, timeout=60
    )
    return result.stdout.decode("utf-8", errors="replace").strip()


def _runs(mask: np.ndarray, minimum: int) -> list[tuple[int, int]]:
    """Return [start, end) spans of consecutive True values at least `minimum` long."""
    padded = np.concatenate(([False], mask, [False])).astype(np.int8)
    edges = np.flatnonzero(np.diff(padded))
    return [(int(a), int(b)) for a, b in zip(edges[::2], edges[1::2]) if b - a >= minimum]


def _crop_to_template(image: Image.Image) -> Image.Image:
    """Cut away anything around the template (phone screenshots) and unify the scale."""
    rgb = np.asarray(image.convert("RGB")).astype(np.int16)
    red, green, blue = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    maroon = (abs(red - 128) < 30) & (abs(green - 27) < 28) & (abs(blue - 38) < 28)
    rows = np.flatnonzero(maroon.mean(axis=1) > 0.5)
    if rows.size == 0:
        raise CollectImageError("コレクトの価格画像の見出し帯が見つかりません。")
    top, bottom = int(rows[0]), int(rows[-1]) + 1
    columns = np.flatnonzero(maroon[rows].mean(axis=0) > 0.3)
    left, right = int(columns[0]), int(columns[-1]) + 1
    if right - left < MINIMUM_WIDTH:
        raise CollectImageError(f"画像が小さすぎます（幅{right - left}px）。元の大きさで保存してください。")
    cropped = image.convert("RGB").crop((left, top, right, bottom))
    scale = TEMPLATE_WIDTH / cropped.width
    return cropped.resize((TEMPLATE_WIDTH, round(cropped.height * scale)), Image.LANCZOS)


def find_cards(image: Image.Image) -> list[Card]:
    """Locate product cards by the gold bar on their left edge."""
    rgb = np.asarray(image).astype(np.int16)
    blue = rgb[..., 2]
    # Averaging neighbours keeps the bar unbroken in heavily compressed images.
    smooth = np.asarray(image.filter(ImageFilter.BoxBlur(2))).astype(np.int16)
    gold = (
        (smooth[..., 0] > 185)
        & (abs(smooth[..., 1] - 162) < 36)
        & (smooth[..., 2] < 135)
        & (smooth[..., 0] - smooth[..., 2] > 80)
    )

    def is_white(area: np.ndarray, axis: int | None = None) -> np.ndarray:
        return area.mean(axis=axis) > WHITE_BLUE_LEVEL

    # Columns crossing the same bar are merged so its rounded corners do not shorten it.
    bars: list[list[int]] = []  # [left, right, top, bottom]
    for x in range(0, image.width - 200, 2):
        for top, bottom in _runs(gold[HEADER_BOTTOM:, x], 150):
            top, bottom = top + HEADER_BOTTOM, bottom + HEADER_BOTTOM
            for bar in bars:
                if x - bar[1] <= 4 and top < bar[3] and bottom > bar[2]:
                    bar[1], bar[2], bar[3] = x, min(bar[2], top), max(bar[3], bottom)
                    break
            else:
                bars.append([x, x, top, bottom])

    cards: list[Card] = []
    for x, bar_right, top, bottom in sorted(bars, key=lambda bar: (bar[2] // 60, bar[0])):
        middle_row = (top + bottom) // 2
        beside = blue[middle_row - 20 : middle_row + 20]
        inside = is_white(beside[:, bar_right + 5 : bar_right + 8])
        outside = beside[:, max(0, x - 10) : max(1, x - 6)].mean()
        if bar_right - x > 16 or not inside or not 215 < outside < WHITE_BLUE_LEVEL:
            continue  # Gold artwork on a product photo, not a card edge.
        # Just inside the bottom border the card is white up to its right border. Take the
        # last white column before the neighbouring card, as photos can reach this low.
        limit = min(
            (bar[0] for bar in bars if bar[0] > x + 200 and abs(bar[2] - top) < 60),
            default=image.width,
        )
        spans = _runs(is_white(blue[bottom - 7 : bottom - 2, x:limit], 0), 4)
        if not spans:
            continue
        right = x + spans[-1][1]
        probe = ~is_white(blue[top:bottom, right - 14 : right - 8], 1)
        strips = [(a + top, b + top) for a, b in _runs(probe, 20)]
        if not strips:
            continue
        # The gap between two price rows is ~3px and can vanish, so split by height.
        area_top, area_bottom = strips[0][0], strips[-1][1]
        row_count = max(1, round((area_bottom - area_top) / 59))
        clear = ~is_white(blue[area_top + 3 : area_top + 8, :right], 0)
        left = right - 16
        while left > x and clear[left]:
            left -= 1
        height = (area_bottom - area_top) / row_count
        middle = left + 250
        rows = tuple(
            PriceRow(
                label=(left + 4, row_top, middle, row_bottom),
                price=(middle, row_top, right - 10, row_bottom),
            )
            for row_top, row_bottom in (
                (round(area_top + height * i) + 2, round(area_top + height * (i + 1)) - 2)
                for i in range(row_count)
            )
        )
        cards.append(Card(title=(left - 2, top + 4, right - 8, area_top - 2), rows=rows))
    return cards


def _text_lines(image: Image.Image, box: tuple[int, int, int, int]) -> list[tuple[int, int, int, int]]:
    """Return tight boxes around each text line inside `box`."""
    ink = np.asarray(image.crop(box).convert("L")) < 170
    spans: list[list[int]] = []
    for top, bottom in _runs(ink.any(axis=1), 6):
        # Dakuten and similar marks can be detached from the glyph below them.
        if spans and top - spans[-1][1] < 5:
            spans[-1][1] = bottom
        else:
            spans.append([top, bottom])
    lines = []
    for top, bottom in spans:
        if bottom - top < 14:  # The grey "no price" dash and compression specks.
            continue
        columns = np.flatnonzero(ink[top:bottom].any(axis=0))
        lines.append((box[0] + int(columns[0]), box[1] + top, box[0] + int(columns[-1]) + 1, box[1] + bottom))
    return lines


def _line_image(image: Image.Image, line: tuple[int, int, int, int], height: int = 48) -> Image.Image:
    """Black text on white at the size Tesseract reads best (measured on real posts)."""
    left, top, right, bottom = line
    crop = image.crop((left - 2, top - 2, right + 2, bottom + 2)).convert("L")
    crop = crop.resize((max(1, round(crop.width * height / crop.height)), height), Image.LANCZOS)
    values = np.asarray(crop).astype(np.float32)
    low, high = float(values.min()), float(np.percentile(values, 95))
    binary = np.where((values - low) / max(high - low, 1.0) * 255 > 140, 255, 0).astype(np.uint8)
    padded = Image.new("L", (crop.width + 40, height + 40), 255)
    padded.paste(Image.fromarray(binary), (20, 20))
    return padded


def _read_text(image: Image.Image, box: tuple[int, int, int, int], recognize: Recognizer) -> str:
    lines = _text_lines(image, box)
    return _clean_ocr_text(" ".join(recognize(_line_image(image, line), "text") for line in lines))


def _read_price(image: Image.Image, box: tuple[int, int, int, int], recognize: Recognizer) -> int | None:
    """Return the price, None for the "no price" dash, or raise when the reading is unsure."""
    lines = _text_lines(image, box)
    if not lines:
        return None
    if len(lines) > 1:
        raise CollectImageError("価格欄に複数の行があります。")
    readings: list[int] = []
    # Two independent readings must agree: one wrong digit would become a wrong best price.
    for height in (48, 36):
        text = re.sub(r"\s+", "", recognize(_line_image(image, lines[0], height), "price"))
        match = _PRICE_TEXT_RE.fullmatch(text)
        if not match:
            raise CollectImageError(f"価格を読み取れません: {text!r}")
        readings.append(int(match.group(1).replace(",", "")))
    if readings[0] != readings[1]:
        raise CollectImageError(f"価格の読み取り結果が一致しません: {readings}")
    return readings[0]


def _clean_ocr_text(text: str) -> str:
    text = clean_text(unicodedata.normalize("NFKC", text))
    # Tesseract sometimes puts spaces between Japanese characters.
    japanese = r"[ぁ-んァ-ヶー一-龠々]"
    return re.sub(rf"(?<={japanese}) (?={japanese}{{1,2}}(?: |$))", "", text)


def _match_label(text: str) -> tuple[str, str] | None:
    compact = re.sub(r"\s+", "", text)
    if "リンク" in compact:
        return ROW_LABELS["シュリンクなし" if "な" in compact else "シュリンク付き"]
    return ROW_LABELS["買取価格"] if "価格" in compact else None


def _resolve_date(text: str, today: date) -> date:
    match = re.search(r"(\d{1,2})\s*/\s*(\d{1,2})", clean_text(text))
    if not match:
        raise CollectImageError(f"更新日を読み取れません: {text!r}")
    month, day = int(match.group(1)), int(match.group(2))
    try:
        resolved = date(today.year, month, day)
        # An image from late December read in January belongs to the previous year.
        return resolved if resolved <= today + timedelta(days=1) else date(today.year - 1, month, day)
    except ValueError as exc:
        raise CollectImageError(f"更新日が不正です: {text!r}") from exc


def parse_collect_image(
    image: Image.Image,
    *,
    fetched_at: str,
    recognize: Recognizer = recognize_with_tesseract,
) -> tuple[date | None, list[PriceRecord]]:
    """Read one price image. Pages for other card games return (None, [])."""
    page = _crop_to_template(image)
    # The heading and the date sit on dark backgrounds or badges; invert the white heading.
    heading_band = ImageOps.invert(page.crop((215, 85, 1250, 172)))
    heading = re.sub(r"\s+", "", _read_text(heading_band, (0, 0, *heading_band.size), recognize))
    if "ポケ" not in heading:
        LOGGER.info("collect: ポケモンカード以外の画像のため対象外です（見出し: %s）", heading)
        return None, []

    today = datetime.fromisoformat(fetched_at).date()
    updated_on = _resolve_date(_read_text(page, (1552, 52, 1842, 130), recognize), today)
    update_label = f"{updated_on.month}月{updated_on.day}日"
    cards = find_cards(page)
    if not cards:
        raise CollectImageError("商品の枠が見つかりません。画像の様式が変わった可能性があります。")

    records: list[PriceRecord] = []
    for card in cards:
        name = _read_text(page, card.title, recognize)
        for row in card.rows:
            try:
                label = _match_label(_read_text(page, row.label, recognize))
                if not name or label is None:
                    raise CollectImageError("商品名または価格欄の見出しを読み取れません。")
                price = _read_price(page, row.price, recognize)
            except CollectImageError as exc:
                LOGGER.warning("collect: %s を読み飛ばしました（%s）", name or "商品名不明", exc)
                continue
            if price is None:
                continue
            variant, condition = label
            condition = condition or detect_condition(name)
            normalized, key = build_match_key(name, condition)
            records.append(
                PriceRecord(
                    source="collect",
                    product_name_raw=name,
                    product_name_normalized=normalized,
                    match_key=key,
                    variant=variant,
                    condition=condition,
                    product_kind=classify_product_kind(name, force_box=bool(variant)),
                    price_yen=price,
                    price_min_yen=price,
                    price_max_yen=price,
                    stock_status="active",
                    product_url=SOURCE_URL,
                    source_updated_label=update_label,
                    fetched_at=fetched_at,
                    notes="X投稿画像から自動読み取り",
                )
            )
    return updated_on, records


def collect_records_from_images(
    images: list[tuple[str, bytes]],
    *,
    fetched_at: str,
    recognize: Recognizer = recognize_with_tesseract,
) -> list[PriceRecord]:
    """Merge images (newest upload first), keeping the latest price of each product."""
    today = datetime.fromisoformat(fetched_at).date()
    dated: list[tuple[date, list[PriceRecord]]] = []
    failures: list[str] = []
    for name, content in images:
        try:
            with Image.open(io.BytesIO(content)) as image:
                updated_on, records = parse_collect_image(
                    image, fetched_at=fetched_at, recognize=recognize
                )
        except (CollectImageError, OSError) as exc:
            LOGGER.warning("collect: 画像 %s を読み取れません（%s）", name, exc)
            failures.append(name)
            continue
        if updated_on is None:
            continue
        if (today - updated_on).days > MAX_AGE_DAYS:
            LOGGER.info("collect: 画像 %s は%s更新で古いため使いません", name, updated_on)
            continue
        dated.append((updated_on, records))

    if failures and not dated:
        raise CollectImageError(f"コレクトの画像を1枚も読み取れませんでした（{len(failures)}枚）。")

    latest: dict[str, PriceRecord] = {}
    # Stable sort: for the same date, the newest upload stays first.
    for _, records in sorted(dated, key=lambda item: item[0], reverse=True):
        for record in records:
            latest.setdefault(record.match_key, record)
    return list(latest.values())


def hold_outliers(records: list[PriceRecord], others: list[PriceRecord]) -> None:
    """Keep likely misreads visible in the raw tab but out of the comparison."""
    reference: dict[str, list[int]] = {}
    for other in others:
        if other.price_yen and other.product_kind == "sealed_box" and other.stock_status == "active":
            reference.setdefault(other.match_key, []).append(other.price_yen)
    low, high = OUTLIER_RATIO_RANGE
    for record in records:
        prices = reference.get(record.match_key)
        if not prices or not record.price_yen:
            continue
        typical = median(prices)
        if not low <= record.price_yen / typical <= high:
            record.stock_status = NEEDS_CHECK_STATUS
            record.notes = f"要確認: 他店の中央値 {typical:,.0f}円と差が大きいため比較から除外"
            LOGGER.warning("collect: %s %s円 %s", record.product_name_raw, record.price_yen, record.notes)


def _images_from_drive(credentials_file: str | Path, *, fetched_at: str) -> list[tuple[str, bytes]]:
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2.service_account import Credentials

    session = AuthorizedSession(
        Credentials.from_service_account_file(str(credentials_file), scopes=[DRIVE_SCOPE])
    )

    def list_files(query: str, **params: object) -> list[dict[str, str]]:
        response = session.get(
            DRIVE_FILES_URL,
            params={"q": query, "fields": "files(id,name,createdTime)", **params},
            timeout=30,
        )
        response.raise_for_status()
        return response.json().get("files", [])

    # The service account only sees folders that were explicitly shared with it.
    folders = list_files(
        f"name = '{DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
    )
    if not folders:
        raise CollectImageError(
            f"Googleドライブの「{DRIVE_FOLDER_NAME}」フォルダが見つかりません（サービスアカウントとの共有を確認してください）。"
        )
    since = datetime.fromisoformat(fetched_at) - timedelta(days=MAX_AGE_DAYS + 1)
    parents = " or ".join(f"'{folder['id']}' in parents" for folder in folders)
    files = list_files(
        f"({parents}) and mimeType contains 'image/' and trashed = false "
        f"and createdTime > '{since.isoformat(timespec='seconds')}'",
        orderBy="createdTime desc",
        pageSize=40,
    )
    images: list[tuple[str, bytes]] = []
    for file in files:
        response = session.get(f"{DRIVE_FILES_URL}/{file['id']}", params={"alt": "media"}, timeout=60)
        response.raise_for_status()
        images.append((file["name"], response.content))
    return images


def _images_from_directory(directory: str | Path) -> list[tuple[str, bytes]]:
    paths = [
        path
        for path in Path(directory).iterdir()
        if path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    ]
    paths.sort(key=lambda path: path.stat().st_mtime, reverse=True)
    return [(path.name, path.read_bytes()) for path in paths]


def fetch_collect_image_records(
    *,
    fetched_at: str,
    credentials_file: str | Path | None = None,
    image_dir: str | Path | None = None,
) -> list[PriceRecord]:
    if image_dir:
        images = _images_from_directory(image_dir)
    elif credentials_file:
        images = _images_from_drive(credentials_file, fetched_at=fetched_at)
    else:
        LOGGER.warning("collect: --google-credentials も --collect-image-dir もないため取得しません")
        return []
    if not images:
        LOGGER.info("collect: 直近の画像がありません")
    return collect_records_from_images(images, fetched_at=fetched_at)
