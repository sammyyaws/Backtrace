"""
Timeframes, matching the frontend (src/lib/market/timeframes.ts). Note the case: "1m" is one minute,
"1M" is one month.

Bars are keyed by their open time in Unix seconds (UTC). Intraday buckets align to the epoch, which is
also UTC midnight for every intraday timeframe. Weeks start on Monday 00:00 UTC and months on the 1st
at 00:00 UTC (calendar months), the same boundaries Binance and most providers use.
"""

from datetime import UTC, datetime

from django.conf import settings

TIMEFRAMES: dict[str, int] = {
    "1s": 1,
    "5s": 5,
    "15s": 15,
    "30s": 30,
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "45m": 2700,
    "1H": 3600,
    "2H": 7200,
    "3H": 10800,
    "4H": 14400,
    "1D": 86400,
    "1W": 604800,
    "1M": 2592000,  # nominal (30 days); real month buckets use the calendar
}

_MONDAY = 4 * 86400  # 1970-01-05, the first Monday after the epoch
WEEK = 604800


def is_timeframe(value: str) -> bool:
    return value in TIMEFRAMES


def seconds(timeframe: str) -> int:
    """Nominal bar length. Exact for everything except months."""
    return TIMEFRAMES[timeframe]


def bucket_start(t: int, timeframe: str) -> int:
    """Open time of the bar that contains `t`."""
    if timeframe == "1W":
        return t - (t - _MONDAY) % WEEK
    if timeframe == "1M":
        d = datetime.fromtimestamp(t, UTC)
        return int(datetime(d.year, d.month, 1, tzinfo=UTC).timestamp())
    step = TIMEFRAMES[timeframe]
    return t - t % step


def next_bucket(t: int, timeframe: str) -> int:
    """Open time of the bar after the one that contains `t` (= close time of that bar)."""
    if timeframe == "1M":
        d = datetime.fromtimestamp(bucket_start(t, "1M"), UTC)
        year, month = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
        return int(datetime(year, month, 1, tzinfo=UTC).timestamp())
    return bucket_start(t, timeframe) + TIMEFRAMES[timeframe]


def is_intraday(timeframe: str) -> bool:
    return TIMEFRAMES[timeframe] < 86400


def divides(small: str, large: str) -> bool:
    """Whether bars of `small` fit exactly into bars of `large` (so `large` can be built from `small`)."""
    if small == large:
        return True
    if large == "1M":
        return small in ("1D",) or (is_intraday(small) and 86400 % TIMEFRAMES[small] == 0)
    if large == "1W":
        return small == "1D" or (is_intraday(small) and 86400 % TIMEFRAMES[small] == 0)
    return TIMEFRAMES[small] < TIMEFRAMES[large] and TIMEFRAMES[large] % TIMEFRAMES[small] == 0


def plan(target: str, available) -> tuple[str, int] | None:
    """
    How to serve `target` from timeframes a source has: (source timeframe, nominal factor). Prefers the
    target itself, otherwise the largest available timeframe that divides it. Same rule as the
    frontend's planTimeframe. None when it can't be served (missing small bars are never invented).
    """
    available = set(available)
    if target in available:
        return target, 1
    best = None
    for tf in available:
        if tf in TIMEFRAMES and divides(tf, target) and (best is None or TIMEFRAMES[tf] > TIMEFRAMES[best]):
            best = tf
    if best is None:
        return None
    return best, max(1, TIMEFRAMES[target] // TIMEFRAMES[best])


def stored_timeframes() -> tuple[str, ...]:
    """Timeframes kept in the historical repository. Others are built from these when read."""
    return tuple(settings.MARKET_DATA["STORED_TIMEFRAMES"])


def rollup_timeframes() -> tuple[str, ...]:
    """Stored timeframes that are built from stored 1m bars instead of being requested separately."""
    return tuple(settings.MARKET_DATA["ROLLUP_TIMEFRAMES"])


def group_token(timeframe: str) -> str:
    """A case-safe name for channel groups and cache keys ("1M" month vs "1m" minute)."""
    return "1mo" if timeframe == "1M" else timeframe
