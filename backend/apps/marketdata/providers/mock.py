"""
Mock provider for development and automated tests (spec §4.2). Prices are a deterministic function of
(symbol, time), so history is identical on every request, live bars close exactly on the values
history later returns, and every timeframe is consistent with the others.

The data is simulated. Its Provider row is created disabled, and the API marks its responses
`simulated: true` so it can never pass for a real market (SRS §6.3).
"""

import asyncio
import hashlib
import math
import time as _time
from decimal import Decimal

from ..schemas import Candle, CandleEvent, Quote, QuoteEvent
from ..timeframes import TIMEFRAMES, bucket_start, next_bucket
from .base import ProviderAdapter, ProviderError

NATIVE = {tf: tf for tf in ("1s", "1m", "5m", "15m", "30m", "1H", "4H", "1D", "1W", "1M")}


def _seed(symbol: str) -> int:
    return int.from_bytes(hashlib.sha256(symbol.encode()).digest()[:4], "big")


def _noise(seed: int, t: int) -> float:
    """Repeatable pseudo-random number in [-1, 1] for (seed, second)."""
    h = (seed * 2654435761 + t * 40503) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 1274126177) & 0xFFFFFFFF
    h ^= h >> 16
    return (h / 0xFFFFFFFF) * 2 - 1


def price_at(symbol: str, t: float) -> float:
    seed = _seed(symbol)
    base = 1 + (seed % 2000) if seed % 3 else 1 + (seed % 200) / 100  # some symbols ~1.x like FX, others larger
    phase = (seed % 1000) / 1000 * math.tau
    wave = (
        0.08 * math.sin(math.tau * t / (86400 * 23) + phase)
        + 0.03 * math.sin(math.tau * t / (86400 * 3.1) + phase * 2)
        + 0.01 * math.sin(math.tau * t / 5400 + phase * 3)
        + 0.002 * math.sin(math.tau * t / 600 + phase)
    )
    return base * (1 + wave + 0.0006 * _noise(seed, int(t)))


def _precision(symbol: str) -> Decimal:
    return Decimal("0.00001") if price_at(symbol, 0) < 50 else Decimal("0.01")


def _q(value: float, step: Decimal) -> Decimal:
    return Decimal(str(value)).quantize(step)


def bar(symbol: str, timeframe: str, t: int, until: float | None = None) -> Candle:
    """The bar opening at `t`. With `until`, the bar as it stood at that moment (still forming)."""
    end = next_bucket(t, timeframe)
    last = end if until is None else min(end, until)
    span = max(1, int(last - t))
    count = min(span, 60)
    samples = [price_at(symbol, t + span * i / count) for i in range(count + 1)]
    step = _precision(symbol)
    seed = _seed(symbol)
    volume = Decimal(abs(_noise(seed, t + 7)) * TIMEFRAMES[timeframe] * 3 + 1).quantize(Decimal("0.001"))
    return Candle(
        time=t,
        open=_q(samples[0], step),
        high=_q(max(samples), step),
        low=_q(min(samples), step),
        close=_q(samples[-1], step),
        volume=volume,
        is_closed=until is None or until >= end,
    )


class MockAdapter(ProviderAdapter):
    adapter = "mock"
    native = NATIVE
    live_intervals = ("1s", "1m")
    max_per_request = 1000
    simulated = True
    tick_seconds = 1.0

    def __init__(self, config=None):
        super().__init__(config)
        self._subs: dict[str, set[str]] = {}
        self._connected = False
        self.fail_after: int | None = self.config.options.get("fail_after")  # tests: drop the stream after N events

    def get_historical_data(self, symbol, timeframe, *, start, end, limit):
        if timeframe not in NATIVE:
            raise ProviderError(f"Mock doesn't serve {timeframe} bars.", status=400)
        now = _time.time()
        limit = max(1, min(limit, self.max_per_request))
        last = bucket_start(int(min(end if end is not None else now, now)), timeframe)
        if start is not None:
            times, t = [], bucket_start(start, timeframe)
            while t <= last and len(times) < limit:
                times.append(t)
                t = next_bucket(t, timeframe)
        else:
            times, t = [], last
            while len(times) < limit:
                times.append(t)
                t = bucket_start(t - 1, timeframe)
            times.reverse()
        return [bar(symbol, timeframe, t, until=now if next_bucket(t, timeframe) > now else None) for t in times]

    def get_latest_quotes(self, symbols):
        now = _time.time()
        return {s: self._quote(s, now) for s in symbols}

    def _quote(self, symbol: str, now: float) -> Quote:
        step = _precision(symbol)
        p = price_at(symbol, now)
        half = p * 0.00005
        day = price_at(symbol, now - 86400)
        return Quote(
            symbol=symbol,
            provider=self.code,
            time=now,
            bid=_q(p - half, step),
            ask=_q(p + half, step),
            last=_q(p, step),
            change=_q(p - day, step),
            change_percent=Decimal(str(round((p - day) / day * 100, 3))),
            high=_q(max(p, day) * 1.01, step),
            low=_q(min(p, day) * 0.99, step),
        )

    async def connect(self):
        self._connected = True

    async def disconnect(self):
        self._connected = False

    async def subscribe(self, symbols, intervals=("1m",)):
        for s in symbols:
            self._subs.setdefault(s, set()).update(iv for iv in intervals if iv in self.live_intervals)

    async def unsubscribe(self, symbols):
        for s in symbols:
            self._subs.pop(s, None)

    async def unsubscribe_interval(self, symbols, interval):
        for s in symbols:
            self._subs.get(s, set()).discard(interval)

    async def stream(self):
        last_bucket: dict[tuple[str, str], int] = {}
        sent = 0
        while self._connected:
            now = _time.time()
            for symbol, intervals in list(self._subs.items()):
                yield QuoteEvent(self._quote(symbol, now))
                for iv in sorted(intervals | {"1m"}):
                    current = bucket_start(int(now), iv)
                    key = (symbol, iv)
                    previous = last_bucket.get(key)
                    if previous is not None and previous < current:
                        yield CandleEvent(symbol, iv, bar(symbol, iv, previous), self.code, event_time=now)
                    last_bucket[key] = current
                    yield CandleEvent(symbol, iv, bar(symbol, iv, current, until=now), self.code, event_time=now)
                sent += 1
                if self.fail_after is not None and sent >= self.fail_after:
                    raise ConnectionError("mock stream dropped")
            await asyncio.sleep(self.tick_seconds)
