import json

import pandas as pd
import pytest

from card_price_compare.compare import build_box_comparison
from card_price_compare.google_output import (
    TREND_ARCHIVE_HEADERS,
    TREND_HEADERS,
    TREND_SHEET_TITLE,
    _comparison_sheet_frame,
    _merge_trend_history,
    _previous_price_changes,
    _publish_shrink_trends_with_history,
    _shrink_trend_frame,
    _trend_matrix_frame,
)
from card_price_compare.market_analysis import analyze_market
from card_price_compare.price_changes import (
    PriceChange,
    PricePoint,
    format_store_prices,
    merge_store_prices,
    parse_store_prices,
    price_change,
)
from card_price_compare.prompt_builder import find_leaked_store_terms
from card_price_compare.web_export import build_web_market_payload


def _raw(**prices: int) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "source": source,
                "product_name_raw": "スペースジャグラー",
                "product_name_normalized": "スペースジャグラー",
                "match_key": "スペースジャグラー|shrink_wrapped",
                "variant": "シュリンク有り",
                "condition": "shrink_wrapped",
                "product_kind": "sealed_box",
                "price_yen": price,
                "price_min_yen": price,
                "price_max_yen": price,
                "stock_status": "active",
                "product_url": f"https://example.com/{source}",
                "source_updated_label": "",
                "notes": "",
            }
            for source, price in prices.items()
        ]
    )


def _day(day: str, **prices: int) -> pd.DataFrame:
    return _shrink_trend_frame(
        pd.DataFrame(), fetched_at=f"{day}T13:30:00+09:00", raw=_raw(**prices)
    )


def _history(*days: pd.DataFrame) -> pd.DataFrame:
    merged = pd.DataFrame(columns=TREND_ARCHIVE_HEADERS)
    for frame in days:
        merged = _merge_trend_history(merged, frame)
    return merged


def test_store_prices_survive_a_round_trip_in_store_order() -> None:
    text = format_store_prices({"collect": 15_000, "homura": 13_100})

    assert text == "homura:13100,collect:15000"
    assert parse_store_prices(text) == {"homura": 13_100, "collect": 15_000}


@pytest.mark.parametrize("value", ["", float("nan"), None, "homura", "homura:高い", "homura:-1"])
def test_unreadable_store_prices_count_as_not_recorded(value: object) -> None:
    assert parse_store_prices(value) == {}


def test_records_of_the_same_box_keep_each_stores_highest_price() -> None:
    assert merge_store_prices(["homura:100,runto:90", "", "homura:95,runto:120"]) == (
        "homura:100,runto:120"
    )


def test_a_store_joining_or_leaving_is_not_a_price_change() -> None:
    without = PricePoint("2026-12-25", 13_000, "買取ホムラ", "homura:13000,runto:12000")
    joined = PricePoint("2026-12-26", 15_000, "コレクト", "homura:13100,runto:12000,collect:15000")
    left = PricePoint("2026-12-27", 13_100, "買取ホムラ", "homura:13100,runto:12000")

    assert price_change(joined, without) == PriceChange(13_000, 100)
    assert price_change(left, joined) == PriceChange(13_100, 0)


def test_no_shared_store_means_no_comparison() -> None:
    before = PricePoint("2026-12-25", 13_000, "買取ホムラ", "homura:13000")
    after = PricePoint("2026-12-26", 15_000, "runto", "runto:15000")

    assert price_change(after, before) is None


def test_peak_only_history_leaves_out_collect_while_it_was_paused() -> None:
    today = PricePoint("2026-12-24", 15_000, "コレクト", "homura:13100,collect:15000")

    paused = PricePoint("2026-12-22", 12_750, "買取ホムラ")
    assert price_change(today, paused) == PriceChange(12_750, 350)
    # Collect was read again on 12-23, so its peak that day is compared with Collect.
    resumed = PricePoint("2026-12-23", 14_800, "コレクト")
    assert price_change(today, resumed) == PriceChange(14_800, 200)


def test_peak_only_history_needs_the_store_that_paid_the_peak() -> None:
    today = PricePoint("2026-12-27", 13_100, "買取ホムラ", "homura:13100")

    assert price_change(today, PricePoint("2026-12-23", 15_000, "コレクト")) is None
    tied = PricePoint("2026-12-23", 13_000, "買取ホムラ・コレクト")
    assert price_change(today, tied) == PriceChange(13_000, 100)
    # "4店同額" does not say which stores tied, so the peak is used as is.
    assert price_change(today, PricePoint("2026-12-23", 13_000, "4店同額")) == PriceChange(13_000, 100)


def test_store_prices_that_do_not_explain_the_peak_are_ignored() -> None:
    today = PricePoint("2026-12-26", 13_100, "買取ホムラ", "homura:13100")
    stale = PricePoint("2026-12-25", 13_000, "買取ホムラ", "homura:9000")

    assert price_change(today, stale) == PriceChange(13_000, 100)


def test_every_output_reports_the_same_store_change() -> None:
    trend = _history(
        _day("2026-12-24", homura=13_000, runto=12_000),
        _day("2026-12-31", homura=12_900, runto=12_000),
        _day("2027-01-01", homura=13_100, runto=12_500, collect=15_000),
    )
    comparison = build_box_comparison(_raw(homura=13_100, runto=12_500, collect=15_000))
    fetched_at = "2027-01-01T13:30:00+09:00"

    matrix = _trend_matrix_frame(trend).iloc[0]
    assert (matrix["最新最高値"], matrix["前回比"], matrix["7日前比"]) == (15_000, 200, 100)

    changes = _previous_price_changes(trend, comparison, current_day="2027-01-01")
    assert _comparison_sheet_frame(comparison, price_changes=changes).iloc[0]["前回比"] == 200

    mover = analyze_market(comparison, trend, fetched_at=fetched_at).prev_gainers[0]
    assert (mover.latest_price_yen, mover.reference_price_yen, mover.diff_yen) == (15_000, 12_900, 200)
    assert mover.diff_rate == pytest.approx(200 / 12_900, abs=1e-4)

    payload = build_web_market_payload(comparison, trend, fetched_at=fetched_at)
    item = payload["items"][0]
    assert (item["high_yen"], item["prev_diff_yen"], item["week_diff_yen"]) == (15_000, 200, 100)
    assert [set(point) for point in item["trend"]] == [{"date", "price"}] * 3
    serialized = json.dumps(payload, ensure_ascii=False)
    assert find_leaked_store_terms(serialized) == []
    assert "homura" not in serialized and "店舗別価格" not in serialized


def test_a_box_without_shared_stores_is_left_out_of_market_breadth() -> None:
    trend = _history(_day("2026-12-24", homura=13_000), _day("2026-12-25", runto=15_000))

    insights = analyze_market(None, trend, fetched_at="2026-12-25T13:30:00+09:00")

    assert insights.sentiment.compared_prev_count == 0
    assert insights.prev_gainers == []
    assert _trend_matrix_frame(trend).iloc[0]["前回比"] == ""


def test_a_later_run_on_the_same_day_replaces_the_earlier_price() -> None:
    morning = _history(
        _day("2026-12-23", homura=13_000, runto=12_500),
        _day("2026-12-24", homura=13_000, runto=12_500),
    )

    fallen = _history(morning, _day("2026-12-24", homura=12_000, runto=12_500))
    assert list(fallen["最高値"]) == [13_000, 12_500]
    assert list(fallen["最高値の店"]) == ["買取ホムラ", "runto"]
    assert list(fallen["店舗別価格"])[-1] == "homura:12000,runto:12500"
    assert _trend_matrix_frame(fallen).iloc[0]["前回比"] == -500

    # A store that failed in the later run is not carried over from the earlier one.
    failed = _history(morning, _day("2026-12-24", runto=12_600))
    assert _trend_matrix_frame(failed).iloc[0]["前回比"] == 100


def test_a_box_missing_from_the_later_run_keeps_its_earlier_price() -> None:
    earlier = _day("2026-12-24", homura=13_000)
    later = _day("2026-12-24", homura=9_000).assign(商品名="151")

    merged = _history(earlier, later)

    assert dict(zip(merged["商品名"], merged["最高値"])) == {"スペースジャグラー": 13_000, "151": 9_000}


class _Worksheet:
    def __init__(self, sheet_id: int, rows: list[list[object]], col_count: int) -> None:
        self.id = sheet_id
        self.rows = rows
        self.row_count = 100
        self.col_count = col_count
        self.requested: list[str] = []

    def get_values(self, range_name: str, **_kwargs: object) -> list[list[object]]:
        self.requested.append(range_name)
        if range_name == "A1:F1":
            return self.rows[:1]
        width = ord(range_name[-1]) - ord("A") + 1
        assert width <= self.col_count, "シートの幅を超える範囲は読めない"
        return [row[:width] for row in self.rows]

    def update(self, *, values: list[list[object]], range_name: str, **_kwargs: object) -> None:
        if range_name == "A1":
            assert len(values[0]) <= self.col_count, "シートの幅を超える範囲には書けない"
            self.rows = values

    def resize(self, *, rows: int, cols: int) -> None:
        self.row_count, self.col_count = rows, cols


class _Spreadsheet:
    def __init__(self, archive: _Worksheet) -> None:
        self.archive = archive
        self.trend = _Worksheet(1, [], 36)

    def worksheet(self, title: str) -> _Worksheet:
        return self.trend if title == TREND_SHEET_TITLE else self.archive

    def fetch_sheet_metadata(self, **_kwargs: object) -> dict[str, object]:
        return {"sheets": []}

    def batch_update(self, _body: dict[str, object]) -> None:
        pass


def test_the_four_column_archive_is_widened_without_losing_history() -> None:
    old_rows = [["2026-12-16", "スペースジャグラー", 13_100, "買取ホムラ"],
                ["2026-12-22", "スペースジャグラー", 12_750, "買取ホムラ"]]
    archive = _Worksheet(2, [TREND_HEADERS, *old_rows], col_count=4)
    spreadsheet = _Spreadsheet(archive)

    def publish(day: str, **prices: int) -> dict[str, int]:
        raw = _raw(**prices)
        changes, _ = _publish_shrink_trends_with_history(
            spreadsheet, build_box_comparison(raw), fetched_at=f"{day}T13:30:00+09:00", raw=raw
        )
        return changes

    assert publish("2026-12-24", homura=13_100, collect=15_000) == {"スペースジャグラー": 350}
    assert archive.requested[-1] == "A1:D"
    assert archive.rows[0] == TREND_ARCHIVE_HEADERS
    assert [row[:4] for row in archive.rows[1:3]] == old_rows
    assert archive.rows[3][4] == "homura:13100,collect:15000"

    # Next day Collect has expired: the drop to 13,200 is a rise at the remaining store.
    assert publish("2026-12-25", homura=13_200) == {"スペースジャグラー": 100}
    assert archive.requested[-1] == "A1:E"
    assert len(archive.rows) == 5
