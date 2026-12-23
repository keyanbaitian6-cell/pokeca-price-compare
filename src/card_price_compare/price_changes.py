"""Price changes measured only on stores that priced the box on both days.

最高値 alone cannot tell "the market moved" from "the set of stores changed": a
store joining or dropping out of a run moves the peak without any price moving.
The daily history therefore keeps every store's price, and 前回比 / 7日前比 compare
the peak of the stores both days have in common.
"""

from __future__ import annotations

from typing import Iterable, Mapping, NamedTuple

import pandas as pd

from .stores import ALL_SOURCE_ORDER, SOURCE_LABELS


STORE_PRICES_COLUMN = "店舗別価格"

# Rows written before 店舗別価格 existed hold only the peak. Collect was paused on
# these days, so it is the one store known to be missing from their peaks.
_COLLECT_PAUSED_DAYS = ("2026-11-24", "2026-12-22")


class PricePoint(NamedTuple):
    """One box on one day of the trend history."""

    day: str
    price: int
    store_label: str = ""
    store_prices: str = ""


class PriceChange(NamedTuple):
    reference_price: int
    diff: int


def price_points(group: pd.DataFrame) -> list[PricePoint]:
    """One box's trend history rows, oldest first."""
    columns = ["日付", "最高値", "最高値の店", STORE_PRICES_COLUMN]
    ordered = group.reindex(columns=columns).sort_values("日付", kind="mergesort")
    return [
        PricePoint(str(day), int(price), str(store), store_prices)
        for day, price, store, store_prices in ordered.itertuples(index=False, name=None)
    ]


def format_store_prices(prices: Mapping[str, int]) -> str:
    """Serialize as ``homura:14400,runto:13000`` in the fixed store order."""
    order = {code: index for index, code in enumerate(ALL_SOURCE_ORDER)}
    codes = sorted(prices, key=lambda code: (order.get(code, len(order)), code))
    return ",".join(f"{code}:{int(prices[code])}" for code in codes)


def parse_store_prices(text: object) -> dict[str, int]:
    """Read the serialized cell; anything unreadable counts as "not recorded"."""
    prices: dict[str, int] = {}
    # Empty cells come back from CSV files as NaN, which is not a string.
    for part in text.split(",") if isinstance(text, str) else ():
        code, _, price = part.strip().partition(":")
        if not code or not price.isdigit():
            return {}
        prices[code] = int(price)
    return prices


def merge_store_prices(texts: Iterable[object]) -> str:
    """Combine one run's records of the same box, keeping each store's highest price."""
    merged: dict[str, int] = {}
    for text in texts:
        for code, price in parse_store_prices(text).items():
            merged[code] = max(price, merged.get(code, 0))
    return format_store_prices(merged)


def _recorded_prices(point: PricePoint) -> dict[str, int]:
    prices = parse_store_prices(point.store_prices)
    # A breakdown that does not explain the recorded peak is stale or incomplete.
    return prices if prices and max(prices.values()) == point.price else {}


def price_change(latest: PricePoint, reference: PricePoint) -> PriceChange | None:
    """Return the same-store change, or None when the two days share no store."""
    today = _recorded_prices(latest)
    if not today:
        return PriceChange(reference.price, latest.price - reference.price)

    before = _recorded_prices(reference)
    if before:
        common = today.keys() & before.keys()
        if not common:
            return None
        reference_price = max(before[code] for code in common)
        return PriceChange(reference_price, max(today[code] for code in common) - reference_price)

    # The reference day has only a peak and the store that paid it. Compare against
    # it only while that store is still listed; otherwise its peak has no counterpart.
    if _COLLECT_PAUSED_DAYS[0] <= reference.day <= _COLLECT_PAUSED_DAYS[1]:
        today.pop("collect", None)
    labels = set(reference.store_label.split("・"))
    winners = {code for code, label in SOURCE_LABELS.items() if label in labels}
    if not today or (winners and not winners & today.keys()):
        return None
    return PriceChange(reference.price, max(today.values()) - reference.price)
