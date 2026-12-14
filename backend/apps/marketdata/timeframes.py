"""
Timeframes, matching the frontend (src/lib/market/timeframes.ts). Durations in seconds; months are
calendar months and handled separately where it matters.
"""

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
    "1M": 2592000,
}


def is_timeframe(value: str) -> bool:
    return value in TIMEFRAMES
