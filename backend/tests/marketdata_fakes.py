"""Shared test doubles for the Data Engine tests."""

import time
from datetime import UTC, datetime
from decimal import Decimal

from apps.marketdata.providers.base import Candle, ProviderAdapter, ProviderError, Quote
from apps.marketdata.timeframes import bucket_start, next_bucket

# Wednesday 2026-12-09 12:00:30 UTC
NOW = int(datetime(2026, 12, 9, 12, 0, 30, tzinfo=UTC).timestamp())


def value(t: int) -> Decimal:
    return Decimal(100 + (t // 60) % 50)


def make_bar(t: int, timeframe: str = "1m", closed: bool = True) -> Candle:
    v = value(t)
    return Candle(t, v, v + 2, v - 1, v + 1, Decimal(1), closed)


class FakeAdapter(ProviderAdapter):
    """Serves a bar for every period (no closures), and records every request."""

    adapter = "fake"
    native = {tf: tf for tf in ("1s", "1m", "3m", "5m", "15m", "30m", "1H", "2H", "4H", "1D", "1W", "1M")}
    max_per_request = 1000
    calls: list = []
    quotes: dict = {}
    fail: bool = False

    def get_historical_data(self, symbol, timeframe, *, start, end, limit):
        FakeAdapter.calls.append((symbol, timeframe, start, end, limit))
        if FakeAdapter.fail:
            raise ProviderError("Binance can't be reached right now.")
        now = int(time.time())
        last = bucket_start(min(end if end is not None else now, now), timeframe)
        times = []
        if start is not None:
            t = bucket_start(start, timeframe)
            while t <= last and len(times) < limit:
                times.append(t)
                t = next_bucket(t, timeframe)
        else:
            t = last
            while len(times) < limit:
                times.append(t)
                t = bucket_start(t - 1, timeframe)
            times.reverse()
        return [make_bar(t, timeframe) for t in times]

    def get_latest_quotes(self, symbols):
        return {s: FakeAdapter.quotes[s] for s in symbols if s in FakeAdapter.quotes}


def quote(symbol: str, last: str, provider: str = "binance") -> Quote:
    return Quote(symbol=symbol, provider=provider, time=NOW, bid=Decimal(last) - 1, ask=Decimal(last) + 1, last=Decimal(last))
