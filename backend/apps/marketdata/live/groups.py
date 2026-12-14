"""Channel-layer group names and message shapes shared by the feed worker and WebSocket consumers."""

from ..timeframes import group_token


def _safe(instrument_id: str) -> str:
    # Group names allow letters, digits, '-', '_' and '.', under 100 characters.
    return instrument_id.replace(":", "__")[:80]


def quote_group(instrument_id: str) -> str:
    return f"md.q.{_safe(instrument_id)}"


def candle_group(instrument_id: str, timeframe: str) -> str:
    return f"md.c.{_safe(instrument_id)}.{group_token(timeframe)}"


def base_interval(timeframe: str) -> str:
    """The live bar interval a timeframe is built from: seconds from 1s bars, the rest from 1m bars."""
    return "1s" if timeframe.endswith("s") else "1m"
