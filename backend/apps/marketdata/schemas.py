"""
Canonical market data (spec §6). Adapters translate provider responses into these types and nothing
past the adapter layer ever sees a provider's own JSON.

- Times are Unix seconds, UTC (bars: open time). Quote times may carry milliseconds as a fraction.
- Prices and volumes are Decimal inside the engine. They become JSON numbers only at the API edge,
  because the chart library takes numbers.
- A field a provider doesn't supply stays None.
"""

from dataclasses import dataclass, field, replace
from decimal import Decimal


def _num(value: Decimal | None) -> float | None:
    return None if value is None else float(value)


@dataclass(frozen=True, slots=True)
class Candle:
    time: int  # bar open time, seconds since the epoch (UTC)
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: Decimal | None = None
    is_closed: bool = True

    def as_dict(self) -> dict:
        """The frontend's Candle shape ({time, open, high, low, close, volume?})."""
        out = {"time": self.time, "open": float(self.open), "high": float(self.high), "low": float(self.low), "close": float(self.close)}
        if self.volume is not None:
            out["volume"] = float(self.volume)
        return out

    def with_closed(self, closed: bool) -> "Candle":
        return self if self.is_closed == closed else replace(self, is_closed=closed)


@dataclass(frozen=True, slots=True)
class Quote:
    """Latest price for an instrument. 24h fields are filled when the provider has them."""

    symbol: str  # the provider's symbol until ingestion resolves it
    provider: str
    time: float
    bid: Decimal | None = None
    ask: Decimal | None = None
    last: Decimal | None = None
    change: Decimal | None = None
    change_percent: Decimal | None = None
    high: Decimal | None = None
    low: Decimal | None = None
    volume: Decimal | None = None
    instrument_id: str = ""
    market_type: str = ""
    ingested_at: float = 0.0
    sequence: int | None = None

    @property
    def mid(self) -> Decimal | None:
        if self.bid is not None and self.ask is not None:
            return (self.bid + self.ask) / 2
        return None

    @property
    def spread(self) -> Decimal | None:
        if self.bid is not None and self.ask is not None:
            return self.ask - self.bid
        return None

    @property
    def price(self) -> Decimal | None:
        """Best single price: last trade, else mid."""
        return self.last if self.last is not None else self.mid

    def as_dict(self) -> dict:
        """camelCase, a superset of the frontend's Quote type."""
        return {
            "instrumentId": self.instrument_id,
            "symbol": self.symbol,
            "marketType": self.market_type,
            "provider": self.provider,
            "time": self.time,
            "ingestedAt": self.ingested_at,
            "bid": _num(self.bid),
            "ask": _num(self.ask),
            "mid": _num(self.mid),
            "last": _num(self.price),
            "spread": _num(self.spread),
            "change": _num(self.change),
            "changePercent": _num(self.change_percent),
            "high": _num(self.high),
            "low": _num(self.low),
            "volume": _num(self.volume),
        }

    @classmethod
    def from_dict(cls, data: dict) -> "Quote":
        def d(key):
            v = data.get(key)
            return None if v is None else Decimal(str(v))

        return cls(
            symbol=data.get("symbol", ""),
            provider=data.get("provider", ""),
            time=data.get("time", 0),
            bid=d("bid"),
            ask=d("ask"),
            last=d("last"),
            change=d("change"),
            change_percent=d("changePercent"),
            high=d("high"),
            low=d("low"),
            volume=d("volume"),
            instrument_id=data.get("instrumentId", ""),
            market_type=data.get("marketType", ""),
            ingested_at=data.get("ingestedAt", 0.0),
        )


@dataclass(frozen=True, slots=True)
class CandleEvent:
    """A live bar update from a stream (the bar so far, or its final value when is_closed)."""

    symbol: str
    timeframe: str
    candle: Candle
    provider: str
    event_time: float = 0.0  # provider's event time, used to drop out-of-order updates
    sequence: int | None = None


@dataclass(frozen=True, slots=True)
class QuoteEvent:
    quote: Quote


@dataclass(frozen=True, slots=True)
class TradeEvent:
    """A trade. Streams send candle updates only every second or two; trades move the forming candle in
    between, so charts update tick by tick."""

    symbol: str
    price: Decimal
    quantity: Decimal
    time: float  # seconds since the epoch, with milliseconds
    provider: str


@dataclass(slots=True)
class FetchResult:
    """What one historical request returned, before validation."""

    candles: list[Candle] = field(default_factory=list)
