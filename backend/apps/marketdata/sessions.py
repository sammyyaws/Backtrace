"""
Trading sessions (spec §11, §17): when a market is closed, so closures aren't mistaken for missing data.

Sessions come from Instrument.trading_session:
  24x7       crypto: never closed
  24x5       forex: closed over the weekend, Friday ~21:00 UTC to Sunday ~22:00 UTC (wide enough for both
             daylight-saving states)
  exchange   exchange-traded (indices, stocks, some commodities): weekends closed

Exchange holidays and daily breaks aren't modelled yet. Such holes inside fetched ranges are recorded as
quality issues (the provider had nothing) but never refetched, so they cost nothing.
"""

WEEK = 7 * 86400
_MONDAY = 4 * 86400  # 1970-01-05 00:00 UTC

# Closed windows as (start, end) seconds after Monday 00:00 UTC.
CLOSURES = {
    "24x7": [],
    "24x5": [(4 * 86400 + 21 * 3600, 6 * 86400 + 22 * 3600)],
    "exchange": [(5 * 86400, 7 * 86400)],
}


def closures(session: str) -> list[tuple[int, int]]:
    return CLOSURES.get(session, CLOSURES["exchange"])


def closed_overlap(session: str, start: int, end: int) -> int:
    """Seconds of [start, end) during which the market is closed."""
    windows = closures(session)
    if not windows or end <= start:
        return 0
    total = 0
    week = (start - _MONDAY) // WEEK
    while True:
        base = _MONDAY + week * WEEK
        if base >= end:
            break
        for a, b in windows:
            lo, hi = max(start, base + a), min(end, base + b)
            if hi > lo:
                total += hi - lo
        week += 1
    return total


def is_open(session: str, t: int) -> bool:
    return closed_overlap(session, t, t + 1) == 0
