"""The shop's real posts are not committed, so these tests draw the same layout themselves."""

import io
import json
from datetime import date

import pytest
from PIL import Image, ImageDraw

from card_price_compare.collectors import collect_image
from card_price_compare.collectors.collect_image import (
    NEEDS_CHECK_STATUS,
    CollectImageError,
    collect_records_from_images,
    fetch_collect_image_records,
    find_cards,
    hold_outliers,
    parse_collect_image,
)
from card_price_compare.compare import build_box_comparison, records_to_frame
from card_price_compare.models import PriceRecord


FETCHED_AT = "2026-12-23T13:30:00+09:00"
MAROON, CREAM, GOLD, WHITE = (128, 27, 38), (255, 246, 232), (217, 160, 61), (255, 255, 255)
INK, DASH = (160, 33, 46), (125, 145, 145)


def _draw(cards: int, *, rows: int = 2, dashes: frozenset[tuple[int, int]] = frozenset()) -> Image.Image:
    """Draw the template with solid blocks in place of glyphs."""
    lines = (cards + 1) // 2
    height = 262 + 265 * lines + 126
    image = Image.new("RGB", (1920, height), CREAM)
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, 1919, 213), fill=MAROON)
    draw.rectangle((0, height - 116, 1919, height - 1), fill=MAROON)
    draw.rectangle((225, 100, 900, 160), fill=WHITE)  # heading
    draw.rounded_rectangle((1535, 39, 1858, 142), 20, fill=(255, 223, 152))
    draw.rectangle((1575, 70, 1820, 115), fill=INK)  # date
    for index in range(cards):
        x, y = 53 + 918 * (index % 2), 273 + 265 * (index // 2)
        draw.rounded_rectangle((x, y, x + 897, y + 244), 18, fill=WHITE, outline=GOLD, width=3)
        draw.rectangle((x, y + 12, x + 10, y + 232), fill=GOLD)
        # A yellow product photo that reaches the bottom edge must not be taken for a card.
        draw.rectangle((x + 60, y + 20, x + 160, y + 241), fill=GOLD)
        draw.rectangle((x + 230, y + 14, x + 500, y + 52), fill=INK)  # name
        for row in range(rows):
            top = y + 233 - 60 * (rows - row)
            draw.rounded_rectangle((x + 223, top, x + 881, top + 56), 6, fill=CREAM)
            draw.rectangle((x + 236, top + 14, x + 400, top + 42), fill=INK)  # label
            if (index, row) in dashes:
                draw.rectangle((x + 830, top + 27, x + 868, top + 31), fill=DASH)
            else:
                draw.rectangle((x + 700, top + 10, x + 868, top + 46), fill=INK)
    return image


def _reader(*texts: str):
    """Return the given texts in reading order: heading, date, then each card."""
    remaining = list(texts)

    def recognize(_image: Image.Image, _kind: str) -> str:
        return remaining.pop(0)

    recognize.remaining = remaining
    return recognize


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def _record(source: str, price: int, *, name: str = "ハドウシーカー", condition: str = "shrink_wrapped") -> PriceRecord:
    return PriceRecord(
        source=source, product_name_raw=name, product_name_normalized=name,
        match_key=f"{name}|{condition}", variant="", condition=condition, product_kind="sealed_box",
        price_yen=price, price_min_yen=price, price_max_yen=price, stock_status="active",
        product_url="", source_updated_label="", fetched_at=FETCHED_AT,
    )


@pytest.mark.parametrize(("cards", "rows"), [(1, 2), (6, 1), (7, 2), (10, 2)])
def test_finds_every_card_and_price_row(cards: int, rows: int) -> None:
    found = find_cards(_draw(cards, rows=rows))
    assert [len(card.rows) for card in found] == [rows] * cards


def test_finds_cards_in_a_compressed_phone_screenshot() -> None:
    template = _draw(7).resize((1170, round(_draw(7).height * 1170 / 1920)))
    screenshot = Image.new("RGB", (1170, 2532), (0, 0, 0))
    screenshot.paste(template, (0, 700))
    buffer = io.BytesIO()
    screenshot.save(buffer, format="JPEG", quality=70)
    page = collect_image._crop_to_template(Image.open(buffer))
    assert [len(card.rows) for card in find_cards(page)] == [2] * 7


def test_reads_prices_with_condition_and_skips_the_dash() -> None:
    reader = _reader(
        "ポケカBOX 買取強化", "12/23 更新",
        "ハドウシーカー", "シュリンク付き", "¥5,600", "¥5,600", "シュリンクなし", "¥5,400", "¥5,400",
        "スペースジャグラー", "シュリンク付き", "¥15,000", "¥15,000", "シュリンクなし",
    )
    updated_on, records = parse_collect_image(
        _draw(2, dashes=frozenset({(1, 1)})), fetched_at=FETCHED_AT, recognize=reader
    )
    assert reader.remaining == []
    assert updated_on == date(2026, 12, 23)
    assert [(r.match_key, r.price_yen, r.product_kind) for r in records] == [
        ("ハドウシーカー|shrink_wrapped", 5_600, "sealed_box"),
        ("ハドウシーカー|no_shrink", 5_400, "sealed_box"),
        ("スペースジャグラー|shrink_wrapped", 15_000, "sealed_box"),
    ]
    assert records[0].source_updated_label == "12月23日"


def test_limited_items_do_not_mix_with_the_regular_box() -> None:
    reader = _reader(
        "ポケカ限定品 買取強化", "12/23 更新",
        "ロケット団の栄光 アタッシュケース", "買取価格", "¥23,000", "¥23,000",
    )
    _, records = parse_collect_image(_draw(1, rows=1), fetched_at=FETCHED_AT, recognize=reader)
    assert records[0].product_kind == "sealed_other"
    assert records[0].match_key != "ロケット団の栄光|unspecified"


def test_other_card_games_are_ignored() -> None:
    assert parse_collect_image(
        _draw(2), fetched_at=FETCHED_AT, recognize=_reader("ワンピース 買取強化")
    ) == (None, [])


@pytest.mark.parametrize("readings", [("¥5,600", "¥9,600"), ("¥72500", "¥72500"), ("", "")])
def test_an_unsure_price_is_dropped_but_the_rest_is_kept(readings: tuple[str, str]) -> None:
    # Reading stops at the first malformed text, so only the disagreeing pair is read twice.
    first = readings if readings[0] == "¥5,600" else readings[:1]
    reader = _reader(
        "ポケカBOX 買取強化", "12/23 更新",
        "ハドウシーカー", "シュリンク付き", *first, "シュリンクなし", "¥5,400", "¥5,400",
    )
    _, records = parse_collect_image(_draw(1), fetched_at=FETCHED_AT, recognize=reader)
    assert [record.price_yen for record in records] == [5_400]


def test_a_late_december_image_read_in_january_is_last_year() -> None:
    assert collect_image._resolve_date("12/31 更新", date(2027, 1, 1)) == date(2026, 12, 31)


def test_newest_image_wins_and_stale_images_expire() -> None:
    def page(day: str, price: str) -> list[str]:
        return ["ポケカ限定品", f"{day} 更新", "プレシャスコレクターボックス", "買取価格", price, price]

    image = _png(_draw(1, rows=1))
    reader = _reader(*page("12/21", "¥40,000"), *page("12/23", "¥47,000"), *page("12/19", "¥30,000"))
    records = collect_records_from_images(
        [("a", image), ("b", image), ("c", image)], fetched_at=FETCHED_AT, recognize=reader
    )
    assert [record.price_yen for record in records] == [47_000]

    stale = collect_records_from_images(
        [("c", image)], fetched_at=FETCHED_AT, recognize=_reader(*page("12/19", "¥30,000"))
    )
    assert stale == []


def test_unrelated_or_tiny_images_are_reported() -> None:
    photo = _png(Image.new("RGB", (1200, 900), (90, 140, 200)))
    small = _png(_draw(1).resize((680, 228)))
    with pytest.raises(CollectImageError, match="1枚も読み取れません"):
        collect_records_from_images([("photo", photo), ("small", small)], fetched_at=FETCHED_AT)
    assert collect_records_from_images([], fetched_at=FETCHED_AT) == []


def test_likely_misread_is_kept_out_of_the_comparison() -> None:
    others = [_record("homura", 5_800), _record("runto", 5_500)]
    good, bad = _record("collect", 5_600), _record("collect", 56_000)
    hold_outliers([good], others)
    hold_outliers([bad], others)
    assert good.stock_status == "active"
    assert bad.stock_status == NEEDS_CHECK_STATUS
    assert "要確認" in bad.notes
    comparison = build_box_comparison(records_to_frame([*others, bad]))
    assert comparison.iloc[0]["best_price_yen"] == 5_800


class _FakeDrive:
    def __init__(self, folders: list[dict[str, str]], files: list[dict[str, str]], content: bytes) -> None:
        self.folders, self.files, self.content, self.queries = folders, files, content, []

    def get(self, url: str, params: dict[str, object], timeout: int):
        outer = self

        class Response:
            content = outer.content

            def raise_for_status(self) -> None: ...

            def json(self) -> dict[str, object]:
                query = str(params["q"])
                outer.queries.append(query)
                return {"files": outer.folders if "google-apps.folder" in query else outer.files}

        return Response()


def test_reads_recent_images_from_the_shared_drive_folder(monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:
    from google.auth.transport import requests as google_requests
    from google.oauth2.service_account import Credentials

    drive = _FakeDrive([{"id": "FOLDER"}], [{"id": "1", "name": "a.png"}], b"image")
    monkeypatch.setattr(Credentials, "from_service_account_file", lambda *_args, **_kwargs: object())
    monkeypatch.setattr(google_requests, "AuthorizedSession", lambda _credentials: drive)
    credentials = tmp_path / "key.json"
    credentials.write_text(json.dumps({}), encoding="utf-8")

    assert collect_image._images_from_drive(credentials, fetched_at=FETCHED_AT) == [("a.png", b"image")]
    assert "'FOLDER' in parents" in drive.queries[1]
    assert "createdTime > '2026-12-19T13:30:00+09:00'" in drive.queries[1]

    drive.folders = []
    with pytest.raises(CollectImageError, match="コレクト画像"):
        fetch_collect_image_records(fetched_at=FETCHED_AT, credentials_file=credentials)


def test_without_credentials_the_other_stores_can_still_run() -> None:
    assert fetch_collect_image_records(fetched_at=FETCHED_AT) == []
