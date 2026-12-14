"""
Candle service: pick the provider, fetch the native interval, build timeframes the provider lacks
(e.g. 45m from 15m, 3H from 1H, 5s from 1s), validate, and cache briefly (SRS §6.2, §6.3).
"""

import hashlib
import math

from django.conf import settings
from django.core.cache import cache

from apps.instruments.models import Instrument

from .providers.base import Candle, ProviderError
from .providers.registry import get_provider
from .timeframes import TIMEFRAMES

#: Timeframe -> (base timeframe, how many base bars make one bar), used when a provider lacks it.
DERIVED = {
    "5s": ("1s", 5),
    "15s": ("1s", 15),
    "30s": ("1s", 30),
    "3m": ("1m", 3),
    "45m": ("15m", 3),
    "2H": ("1H", 2),
    "3H": ("1H", 3),
    "4H": ("1H", 4),
}


def cache_seconds(timeframe: str) -> int:
    """Short for fast timeframes (the last bar is still forming), longer for slow ones."""
    return max(1, min(60, TIMEFRAMES[timeframe] // 10))


def get_candles(instrument: Instrument, timeframe: str, *, start: int | None, end: int | None, limit: int) -> list[dict]:
    if instrument.status != Instrument.Status.ACTIVE:
        raise ProviderError("Data for this instrument isn't available yet.", status=404)
    key = "candles:" + hashlib.sha1(f"{instrument.id}|{timeframe}|{start}|{end}|{limit}".encode(), usedforsecurity=False).hexdigest()
    if (hit := cache.get(key)) is not None:
        return hit
    provider = get_provider(instrument.provider)
    candles = _fetch(provider, instrument.provider_symbol, timeframe, start=start, end=end, limit=limit)
    data = [c.as_dict() for c in clean(candles)][-limit:]
    cache.set(key, data, cache_seconds(timeframe))
    return data


def _fetch(provider, symbol, timeframe, *, start, end, limit) -> list[Candle]:
    if timeframe in provider.native:
        return provider.fetch(symbol, provider.native[timeframe], start=start, end=end, limit=limit)
    if timeframe in DERIVED and DERIVED[timeframe][0] in provider.native:
        base_tf, factor = DERIVED[timeframe]
        base_limit = min(limit * factor + factor, provider.max_per_request)
        base = provider.fetch(symbol, provider.native[base_tf], start=start, end=end, limit=base_limit)
        return aggregate(base, TIMEFRAMES[timeframe])
    raise ProviderError(f"The {timeframe} timeframe isn't available for this instrument.", status=400)


def aggregate(candles: list[Candle], seconds: int) -> list[Candle]:
    """Merge bars into buckets of `seconds`, aligned to the epoch (same rule as src/lib/market/aggregate.ts)."""
    out: list[Candle] = []
    for c in candles:
        bucket = c.time - c.time % seconds
        if out and out[-1].time == bucket:
            last = out[-1]
            volume = None if last.volume is None and c.volume is None else (last.volume or 0) + (c.volume or 0)
            out[-1] = Candle(bucket, last.open, max(last.high, c.high), min(last.low, c.low), c.close, volume)
        else:
            out.append(Candle(bucket, c.open, c.high, c.low, c.close, c.volume))
    return out


def clean(candles: list[Candle]) -> list[Candle]:
    """Drop invalid bars (non-finite, negative, broken OHLC), drop duplicate times, sort by time."""
    by_time: dict[int, Candle] = {}
    for c in candles:
        values = (c.open, c.high, c.low, c.close)
        if not all(math.isfinite(v) and v >= 0 for v in values):
            continue
        if c.high < max(c.open, c.close, c.low) or c.low > min(c.open, c.close, c.high):
            continue
        by_time[c.time] = c  # later duplicate wins (the provider's most recent value)
    return [by_time[t] for t in sorted(by_time)]


def max_candles() -> int:
    return settings.MARKET_DATA["MAX_CANDLES"]
