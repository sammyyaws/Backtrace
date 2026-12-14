"""
Normalization and validation (spec §6.3, §17). Every bar, from any provider or stream, passes here
before it is stored or sent anywhere.
"""

import math
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

from .schemas import Candle, Quote

MIN_TIME = 0
MAX_TIME = 32503680000  # year 3000


def to_decimal(value) -> Decimal | None:
    """Provider value -> Decimal. Floats go through str() so 0.1 stays 0.1. None/blank/garbage -> None."""
    if value is None or value == "":
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    if isinstance(value, float) and not math.isfinite(value):
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return None
    return d if d.is_finite() else None


def to_seconds(value) -> int | None:
    """Accept seconds or milliseconds since the epoch; return whole seconds (UTC)."""
    try:
        t = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(t):
        return None
    if t > 1e11:  # milliseconds
        t /= 1000
    return int(t)


@dataclass
class Report:
    """What cleaning dropped, so quality issues can be recorded."""

    invalid: int = 0
    duplicates: int = 0
    reasons: dict[str, int] = field(default_factory=dict)

    def reject(self, reason: str) -> None:
        self.invalid += 1
        self.reasons[reason] = self.reasons.get(reason, 0) + 1


def candle_problem(c: Candle) -> str | None:
    """Why a bar is unusable, or None if it's fine."""
    if not isinstance(c.time, int) or not MIN_TIME <= c.time <= MAX_TIME:
        return "bad_time"
    prices = (c.open, c.high, c.low, c.close)
    if any(p is None or not p.is_finite() for p in prices):
        return "bad_price"
    if any(p <= 0 for p in prices):
        return "non_positive_price"
    if c.high < max(c.open, c.close, c.low) or c.low > min(c.open, c.close, c.high):
        return "broken_ohlc"
    if c.volume is not None and (not c.volume.is_finite() or c.volume < 0):
        return "bad_volume"
    return None


def normalize_candle(c: Candle) -> Candle | None:
    """Coerce every field to its canonical type. None if a required field can't be read."""
    values = [to_decimal(v) for v in (c.open, c.high, c.low, c.close)]
    t = to_seconds(c.time)
    if t is None or any(v is None for v in values):
        return None
    volume = to_decimal(c.volume) if c.volume is not None else None
    return Candle(t, *values, volume=volume, is_closed=bool(c.is_closed))


def clean(candles, report: Report | None = None) -> list[Candle]:
    """
    Normalize, drop invalid bars and duplicates, sort by time. On duplicate times the later item wins
    (the provider's most recent value).
    """
    report = report or Report()
    by_time: dict[int, Candle] = {}
    for raw in candles:
        c = normalize_candle(raw)
        if c is None:
            report.reject("unreadable")
            continue
        if problem := candle_problem(c):
            report.reject(problem)
            continue
        if c.time in by_time:
            report.duplicates += 1
        by_time[c.time] = c
    return [by_time[t] for t in sorted(by_time)]


def outliers(candles: list[Candle], threshold: float, previous_close: Decimal | None = None) -> list[Candle]:
    """
    Bars whose move from the previous close is larger than `threshold` (a fraction, 0.2 = 20%), or whose
    range is. They are kept (markets do gap) but flagged for investigation.
    """
    out = []
    prev = previous_close
    limit = Decimal(str(threshold))
    for c in candles:
        ref = prev if prev is not None else c.open
        if ref > 0 and (abs(c.close - ref) / ref > limit or (c.high - c.low) / ref > limit * 2):
            out.append(c)
        prev = c.close
    return out


def quote_problem(q: Quote) -> str | None:
    for name in ("bid", "ask", "last"):
        v = getattr(q, name)
        if v is not None and (not v.is_finite() or v <= 0):
            return f"bad_{name}"
    if q.bid is not None and q.ask is not None and q.ask < q.bid:
        return "crossed_book"
    if q.price is None:
        return "no_price"
    return None
