"""
Market data providers (SRS §6.1: the market data layer is provider-independent).

A provider turns (provider symbol, native interval, time range) into candles. Everything else
(validation, aggregation to timeframes the provider lacks, caching) is shared in service.py, so a
new provider only implements `fetch` and lists the intervals it supports natively.
"""

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Candle:
    time: int  # bar open time, seconds since the epoch (UTC)
    open: float
    high: float
    low: float
    close: float
    volume: float | None = None

    def as_dict(self) -> dict:
        out = {"time": self.time, "open": self.open, "high": self.high, "low": self.low, "close": self.close}
        if self.volume is not None:
            out["volume"] = self.volume
        return out


class ProviderError(Exception):
    """The provider failed or returned something unusable. `status` is the HTTP code to answer with."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class MarketDataProvider:
    id: str = ""
    #: Backtrace timeframe -> the provider's own interval name, for timeframes it serves directly.
    native: dict[str, str] = {}
    #: Most candles one request may return.
    max_per_request: int = 1000

    def fetch(self, symbol: str, interval: str, *, start: int | None, end: int | None, limit: int) -> list[Candle]:
        """Candles in [start, end] (seconds, inclusive), oldest first, at most `limit`."""
        raise NotImplementedError
