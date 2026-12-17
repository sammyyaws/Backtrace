"""
Binance spot (public market data, no key needed).
REST: https://developers.binance.com/docs/binance-spot-api-docs/rest-api
Streams: https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams

Before public or commercial use, check Binance's terms for storage, display and redistribution and
record the outcome on the Provider row (spec §22).
"""

import asyncio
import json
import logging
from decimal import Decimal, InvalidOperation

import httpx
from django.conf import settings

from ..schemas import Candle, CandleEvent, Quote, QuoteEvent, TradeEvent
from ..validation import to_decimal
from .base import ProviderAdapter, ProviderConfig, ProviderError, RateLimited

logger = logging.getLogger("saysticks.marketdata.binance")

INTERVALS = {
    "1s": "1s",
    "1m": "1m",
    "3m": "3m",
    "5m": "5m",
    "15m": "15m",
    "30m": "30m",
    "1H": "1h",
    "2H": "2h",
    "4H": "4h",
    "1D": "1d",
    "1W": "1w",
    "1M": "1M",
}
_FROM_INTERVAL = {v: k for k, v in INTERVALS.items()}


# Quote-like assets: their USDT pairs barely move, so they aren't charting instruments.
STABLECOINS = {"USDC", "FDUSD", "TUSD", "BUSD", "USDP", "DAI", "USDD", "PYUSD", "EUR", "EURI", "AEUR", "XUSD", "USD1"}


def precision_of(tick_size) -> int:
    """Decimals of a tick size like "0.01000000" -> 2 (2 if unknown, at most 8)."""
    try:
        d = Decimal(str(tick_size)).normalize()
    except (InvalidOperation, ValueError, TypeError):
        return 2
    if d <= 0:
        return 2
    return max(0, min(8, -d.as_tuple().exponent))


def parse_kline_row(row) -> Candle:
    return Candle(
        time=int(row[0]) // 1000,
        open=Decimal(row[1]),
        high=Decimal(row[2]),
        low=Decimal(row[3]),
        close=Decimal(row[4]),
        volume=Decimal(row[5]),
    )


def parse_ticker(row: dict, provider: str) -> Quote:
    return Quote(
        symbol=row["symbol"],
        provider=provider,
        time=int(row.get("closeTime") or 0) / 1000,
        bid=to_decimal(row.get("bidPrice")),
        ask=to_decimal(row.get("askPrice")),
        last=to_decimal(row.get("lastPrice")),
        change=to_decimal(row.get("priceChange")),
        change_percent=to_decimal(row.get("priceChangePercent")),
        high=to_decimal(row.get("highPrice")),
        low=to_decimal(row.get("lowPrice")),
        volume=to_decimal(row.get("volume")),
    )


def parse_stream_message(message: dict, provider: str):
    """One combined-stream message -> CandleEvent / QuoteEvent, or None for anything else."""
    data = message.get("data") if "stream" in message else message
    if not isinstance(data, dict):
        return None
    kind = data.get("e")
    if kind == "kline":
        k = data["k"]
        timeframe = _FROM_INTERVAL.get(k["i"])
        if timeframe is None:
            return None
        candle = Candle(
            time=int(k["t"]) // 1000,
            open=Decimal(k["o"]),
            high=Decimal(k["h"]),
            low=Decimal(k["l"]),
            close=Decimal(k["c"]),
            volume=Decimal(k["v"]),
            is_closed=bool(k["x"]),
        )
        return CandleEvent(
            symbol=k["s"], timeframe=timeframe, candle=candle, provider=provider, event_time=data["E"] / 1000, sequence=k.get("L")
        )
    if kind == "aggTrade":
        price, quantity = to_decimal(data.get("p")), to_decimal(data.get("q"))
        if price is None or quantity is None:
            return None
        return TradeEvent(symbol=data["s"], price=price, quantity=quantity, time=(data.get("T") or data["E"]) / 1000, provider=provider)
    if kind == "24hrTicker":
        quote = Quote(
            symbol=data["s"],
            provider=provider,
            time=data["E"] / 1000,
            bid=to_decimal(data.get("b")),
            ask=to_decimal(data.get("a")),
            last=to_decimal(data.get("c")),
            change=to_decimal(data.get("p")),
            change_percent=to_decimal(data.get("P")),
            high=to_decimal(data.get("h")),
            low=to_decimal(data.get("l")),
            volume=to_decimal(data.get("v")),
            sequence=data.get("L"),
        )
        return QuoteEvent(quote)
    return None


class BinanceAdapter(ProviderAdapter):
    adapter = "binance"
    native = INTERVALS
    live_intervals = ("1s", "1m")
    max_per_request = 1000
    max_stream_symbols = 250  # each symbol uses up to 4 streams; Binance allows 1024 per connection

    def __init__(self, config: ProviderConfig | None = None, client: httpx.Client | None = None):
        super().__init__(config or ProviderConfig(code="binance"))
        cfg = settings.MARKET_DATA
        self.base_url = (self.config.rest_url or cfg["BINANCE_API_URL"]).rstrip("/")
        self.ws_url = self.config.ws_url or cfg["BINANCE_WS_URL"]
        self.client = client or httpx.Client(timeout=self.config.timeout or cfg["TIMEOUT_SECONDS"])
        self._ws = None
        self._streams: set[str] = set()
        self._request_id = 0

    # ------------------------------------------------------------------ REST

    def _get(self, path: str, params: dict):
        try:
            response = self.client.get(f"{self.base_url}{path}", params=params)
        except httpx.HTTPError as exc:
            raise ProviderError("Binance can't be reached right now.") from exc
        if response.status_code in (418, 429):
            retry = float(response.headers.get("Retry-After") or 10)
            raise RateLimited("Binance is rate limiting requests. Try again shortly.", retry_after=retry)
        if response.status_code == 400:
            raise ProviderError("Binance doesn't recognise this symbol or range.", status=400)
        if response.status_code != 200:
            raise ProviderError(f"Binance answered {response.status_code}.")
        try:
            return response.json()
        except ValueError as exc:
            raise ProviderError("Binance returned data in an unexpected format.") from exc

    def list_instruments(self) -> list[dict]:
        """Binance's spot pairs quoted in USDT that are trading, the most traded first (24h quote
        volume), up to BINANCE_MAX_SYMBOLS. Stablecoin pairs are left out (and Binance's old leveraged
        tokens no longer trade)."""
        info = self._get("/exchangeInfo", {"permissions": "SPOT"})
        tickers = self._get("/ticker/24hr", {})
        volume = {}
        for t in tickers if isinstance(tickers, list) else []:
            try:
                volume[t["symbol"]] = float(t.get("quoteVolume") or 0)
            except (KeyError, TypeError, ValueError):
                continue
        limit = settings.MARKET_DATA.get("BINANCE_MAX_SYMBOLS", 200)
        rows = []
        for s in (info or {}).get("symbols", []):
            base, quote, code = s.get("baseAsset", ""), s.get("quoteAsset", ""), s.get("symbol", "")
            if quote != "USDT" or s.get("status") != "TRADING" or not code or base in STABLECOINS:
                continue
            tick = next((f.get("tickSize") for f in s.get("filters", []) if f.get("filterType") == "PRICE_FILTER"), None)
            precision = precision_of(tick)
            rows.append(
                {
                    "provider_symbol": code,
                    "symbol": f"{base}USD",
                    "name": f"{base} / Tether",
                    "asset_class": "crypto",
                    "market": "crypto",
                    "price_precision": precision,
                    "tick_size": f"{10**-precision:.{precision}f}" if precision else "1",
                    "trading_session": "24x7",
                    "suspended": False,
                    "rank": -volume.get(code, 0.0),
                }
            )
        rows.sort(key=lambda r: r["rank"])
        return rows[:limit]

    def get_historical_data(self, symbol, timeframe, *, start, end, limit):
        interval = INTERVALS.get(timeframe)
        if interval is None:
            raise ProviderError(f"Binance doesn't serve {timeframe} bars.", status=400)
        params: dict[str, str | int] = {"symbol": symbol, "interval": interval, "limit": max(1, min(limit, self.max_per_request))}
        if start is not None:
            params["startTime"] = start * 1000
        if end is not None:
            params["endTime"] = end * 1000 + 999
        rows = self._get("/klines", params)
        try:
            return [parse_kline_row(r) for r in rows]
        except (ValueError, TypeError, IndexError, KeyError, ArithmeticError) as exc:
            raise ProviderError("Binance returned data in an unexpected format.") from exc

    def get_latest_quotes(self, symbols):
        symbols = sorted(set(symbols))
        if not symbols:
            return {}
        rows = self._get("/ticker/24hr", {"symbols": json.dumps(symbols, separators=(",", ":"))})
        out = {}
        for row in rows if isinstance(rows, list) else []:
            try:
                q = parse_ticker(row, self.code)
            except (KeyError, TypeError, ValueError):
                continue
            out[q.symbol] = q
        return out

    # ------------------------------------------------------------------ streams

    async def connect(self):
        import websockets

        await self.disconnect()
        self._ws = await websockets.connect(self.ws_url, ping_interval=20, ping_timeout=20, max_queue=4096, open_timeout=15)
        self._streams = set()

    async def disconnect(self):
        if self._ws is not None:
            ws, self._ws = self._ws, None
            try:
                await ws.close()
            except Exception:  # noqa: BLE001, S110 - closing a broken socket may fail; nothing to do
                pass
        self._streams = set()

    async def _send(self, method: str, params: list[str]):
        # Binance accepts at most 5 incoming messages a second per connection.
        for i in range(0, len(params), 200):
            self._request_id += 1
            await self._ws.send(json.dumps({"method": method, "params": params[i : i + 200], "id": self._request_id}))
            await asyncio.sleep(0.25)

    async def subscribe(self, symbols, intervals=("1m",)):
        if self._ws is None:
            raise ProviderError("Binance stream isn't connected.")
        wanted = []
        for s in symbols:
            lower = s.lower()
            wanted.append(f"{lower}@ticker")
            # Kline updates come every 2 s; trades arrive in real time and move the forming candle between them.
            wanted.append(f"{lower}@aggTrade")
            wanted.extend(f"{lower}@kline_{INTERVALS[iv]}" for iv in intervals if iv in INTERVALS)
        new = [p for p in wanted if p not in self._streams]
        if new:
            await self._send("SUBSCRIBE", new)
            self._streams.update(new)

    async def unsubscribe(self, symbols):
        if self._ws is None:
            return
        prefixes = tuple(f"{s.lower()}@" for s in symbols)
        gone = [p for p in self._streams if p.startswith(prefixes)]
        if gone:
            await self._send("UNSUBSCRIBE", gone)
            self._streams.difference_update(gone)

    async def unsubscribe_interval(self, symbols, interval: str):
        if self._ws is None or interval not in INTERVALS:
            return
        gone = [f"{s.lower()}@kline_{INTERVALS[interval]}" for s in symbols]
        gone = [p for p in gone if p in self._streams]
        if gone:
            await self._send("UNSUBSCRIBE", gone)
            self._streams.difference_update(gone)

    async def stream(self):
        if self._ws is None:
            raise ProviderError("Binance stream isn't connected.")
        async for raw in self._ws:
            try:
                message = json.loads(raw)
                event = parse_stream_message(message, self.code)
            except (ValueError, KeyError, TypeError, ArithmeticError):
                logger.warning("Unreadable Binance message: %.200s", raw)
                continue
            if event is not None:
                yield event


# Name used by older code and tests.
BinanceProvider = BinanceAdapter
