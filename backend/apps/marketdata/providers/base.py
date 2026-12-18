"""
Provider adapter contract (spec §4.2). Every provider implements the same interface and returns
canonical types (schemas.py); nothing outside providers/ knows a provider's own formats.

Historical side (synchronous, used by API requests and background jobs):
    get_historical_data(symbol, timeframe, start=, end=, limit=) -> [Candle]
    get_latest_quotes([symbol]) -> {symbol: Quote}          (get_latest_quote for one)

Live side (asyncio, used by the feed worker):
    await connect() / await disconnect()
    await subscribe(symbols, intervals) / await unsubscribe(symbols)
    async for event in stream(): ...                        CandleEvent | QuoteEvent | TradeEvent

Adding a provider: subclass ProviderAdapter in its own module, map its timeframes in `native`, register
it in registry.py, then add a Provider row and its ProviderInstrument mappings in the admin.
"""

from collections.abc import AsyncIterator, Iterable
from dataclasses import dataclass, field

from ..schemas import Candle, CandleEvent, Quote, QuoteEvent, TradeEvent

__all__ = [
    "Candle",
    "CandleEvent",
    "ProviderAdapter",
    "ProviderConfig",
    "ProviderError",
    "Quote",
    "QuoteEvent",
    "RateLimited",
    "TradeEvent",
]


class ProviderError(Exception):
    """The provider failed or returned something unusable. `status` is the HTTP code to answer with."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class RateLimited(ProviderError):
    def __init__(self, message: str, retry_after: float = 5.0):
        super().__init__(message, status=503)
        self.retry_after = retry_after


@dataclass
class ProviderConfig:
    """What an adapter gets from its Provider row. Credentials are already decrypted."""

    code: str
    rest_url: str = ""
    ws_url: str = ""
    credentials: dict = field(default_factory=dict)
    timeout: float = 8.0
    options: dict = field(default_factory=dict)


class ProviderAdapter:
    #: Adapter id used in Provider.adapter.
    adapter: str = ""
    #: SaysTicks timeframe -> the provider's own interval name, for timeframes it serves directly.
    native: dict[str, str] = {}
    #: Live bar intervals the stream can deliver.
    live_intervals: tuple[str, ...] = ("1m",)
    #: Most candles one historical request may return.
    max_per_request: int = 1000
    #: Most symbols one live connection may carry.
    max_stream_symbols: int = 200
    #: Generated data (the mock provider). The API marks it so it is never mistaken for a real market.
    simulated: bool = False

    def coverage_until(self, now: int) -> int:
        """Up to when the provider's history is final. Override for a provider that publishes late
        (Dukascopy: once a day is over), so the engine fetches the rest again later."""
        return now

    def request_span(self, timeframe: str) -> int | None:
        """How far one request with a `start` reaches (seconds), when the adapter cuts the window itself.
        A short reply then only means "nothing more in this window", not "nothing more up to the end".
        None: a request covers everything up to the `end` asked for."""
        return None

    def __init__(self, config: ProviderConfig | None = None):
        self.config = config or ProviderConfig(code=self.adapter)

    @property
    def code(self) -> str:
        return self.config.code

    # ------------------------------------------------------------------ historical

    def get_historical_data(self, symbol: str, timeframe: str, *, start: int | None, end: int | None, limit: int) -> list[Candle]:
        """Bars with open time in [start, end] (seconds, inclusive), oldest first, at most `limit`.
        With only `end` (or neither), the newest `limit` bars up to it."""
        raise ProviderError(f"{self.code} doesn't provide historical data.", status=400)

    def get_latest_quotes(self, symbols: Iterable[str]) -> dict[str, Quote]:
        return {}

    def get_latest_quote(self, symbol: str) -> Quote | None:
        return self.get_latest_quotes([symbol]).get(symbol)

    # ------------------------------------------------------------------ live

    async def connect(self) -> None:
        raise ProviderError(f"{self.code} has no live stream.", status=400)

    async def disconnect(self) -> None:
        return None

    async def subscribe(self, symbols: Iterable[str], intervals: Iterable[str] = ("1m",)) -> None:
        raise ProviderError(f"{self.code} has no live stream.", status=400)

    async def unsubscribe(self, symbols: Iterable[str]) -> None:
        return None

    def stream(self) -> AsyncIterator[CandleEvent | QuoteEvent]:
        raise ProviderError(f"{self.code} has no live stream.", status=400)


# Backwards-compatible name used before the adapter contract existed.
MarketDataProvider = ProviderAdapter
