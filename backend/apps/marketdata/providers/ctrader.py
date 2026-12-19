"""
cTrader Open API (Spotware) adapter: forex, metals, indices, energy and crypto CFDs from a cTrader
broker, with history back many years (1m bars included) and live prices.

For now the server reads prices with one cTrader account (CTRADER_* settings, or the Provider row's
credentials): its broker's symbols become instruments "ctrader:EURUSD", ... Each user connecting their
own cTrader account comes later.

History: trendbars (bid prices). Each request is cut to a window (`request_span`): cTrader silently
drops the older part of a range that is too long. Daily and 4-hour bars are left to the engine to build
from hourly ones, because cTrader's open at the broker's day start (21:00/22:00 UTC), not UTC.
Live: spot prices (bid/ask) and the forming 1-minute bar for each subscribed symbol.
Prices are decoded by ctrader_client (integers in 1/100000).
"""

import asyncio
import contextlib
import itertools
import json
import logging
import re
import threading
import time
from collections.abc import Iterable
from decimal import Decimal

from django.conf import settings

from ..schemas import Candle, CandleEvent, Quote, QuoteEvent
from .base import ProviderAdapter, ProviderError, RateLimited
from .ctrader_client import (
    ACCOUNT_AUTH_REQ,
    APP_AUTH_REQ,
    HEARTBEAT,
    HOSTS,
    PERIODS,
    PORT,
    PRICE_SCALE,
    CTraderClient,
    CTraderError,
    bar_from_trendbar,
)

logger = logging.getLogger("saysticks.marketdata.ctrader")

DAY = 86400
# How far one request reaches, per timeframe (about 4300 bars each; well inside cTrader's limits).
SPANS = {"1m": 3 * DAY, "5m": 15 * DAY, "15m": 45 * DAY, "30m": 90 * DAY, "1H": 180 * DAY}
STEP = {"1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1H": 3600}
# Older windows looked at when reading back from a date without a start (closed markets, weekends).
MAX_BACK_WINDOWS = 8
# Pause between history requests: cTrader allows only a few per second.
HISTORY_GAP = 0.25

SPOT_EVENT = 2131
SUBSCRIBE_SPOTS_REQ = 2127
SUBSCRIBE_LIVE_TRENDBAR_REQ = 2135
UNSUBSCRIBE_SPOTS_REQ = 2129

# cTrader asset class names (broker-defined) -> SaysTicks asset class and market.
ASSET_CLASSES = {
    "forex": "forex",
    "fx": "forex",
    "metals": "commodity",
    "metal": "commodity",
    "commodities": "commodity",
    "commodity": "commodity",
    "energy": "commodity",
    "energies": "commodity",
    "softs": "commodity",
    "agriculture": "commodity",
    "indices": "index",
    "index": "index",
    "crypto": "crypto",
    "cryptocurrency": "crypto",
    "cryptocurrencies": "crypto",
    "stocks": "stock",
    "shares": "stock",
    "equities": "stock",
    "etfs": "stock",
    "etf": "stock",
}
SESSIONS = {"forex": "24x5", "commodity": "exchange", "index": "exchange", "crypto": "24x7", "stock": "exchange"}


def clean_symbol(name: str) -> str:
    """A broker's symbol name as an instrument code: "US 500" -> "US500", "EURUSD.r" stays."""
    return re.sub(r"[^A-Za-z0-9._-]", "", name or "")


def _market(name: str) -> str:
    return re.sub(r"[^a-z]", "", (name or "").lower())


def _price(value) -> Decimal | None:
    if value in (None, 0, "0"):
        return None
    return Decimal(int(value)) / PRICE_SCALE


class CTraderAdapter(ProviderAdapter):
    adapter = "ctrader"
    native = {tf: PERIODS[tf] for tf in SPANS}
    live_intervals = ("1m",)
    max_per_request = 5000
    max_stream_symbols = 200

    def __init__(self, config=None):
        super().__init__(config)
        conf = settings.MARKET_DATA
        creds = self.config.credentials or {}
        self.client_id = creds.get("client_id") or conf.get("CTRADER_CLIENT_ID")
        self.client_secret = creds.get("client_secret") or conf.get("CTRADER_CLIENT_SECRET")
        self.access_token = creds.get("access_token") or conf.get("CTRADER_ACCESS_TOKEN")
        self.account_wanted = creds.get("account_id") or conf.get("CTRADER_ACCOUNT_ID")
        self.timeout = max(20.0, self.config.timeout)
        self._account: tuple[int, str] | None = None  # (ctidTraderAccountId, host)
        self._symbols: dict[str, dict] = {}  # clean name -> {"id", "digits", "name"}
        self._client: CTraderClient | None = None
        self._lock = threading.RLock()
        self._last_history = 0.0
        # live
        self._ws = None
        self._keepalive = None
        self._ids = itertools.count(1)
        self._live_symbols: dict[int, str] = {}  # symbolId -> clean name
        self._bidask: dict[str, list] = {}  # clean name -> [bid, ask]
        self._forming: dict[str, Candle] = {}

    def request_span(self, timeframe: str) -> int | None:
        return SPANS.get(timeframe)

    # ------------------------------------------------------------------ connection (history side)

    def _configured(self):
        if not (self.client_id and self.client_secret and self.access_token):
            raise ProviderError(
                "cTrader isn't configured: set CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET and CTRADER_ACCESS_TOKEN.", status=503
            )

    def _pick_account(self) -> tuple[int, str]:
        if self._account is None:
            self._configured()
            with CTraderClient(self.client_id, self.client_secret, host="live", timeout=self.timeout) as c:
                accounts = c.accounts(self.access_token)
            if not accounts:
                raise ProviderError("The cTrader token has no trading accounts.", status=503)
            wanted = str(self.account_wanted or "")
            account = next((a for a in accounts if str(a["ctidTraderAccountId"]) == wanted), None) if wanted else accounts[0]
            if account is None:
                raise ProviderError(f"CTRADER_ACCOUNT_ID={wanted} isn't one of the token's accounts.", status=503)
            self._account = (int(account["ctidTraderAccountId"]), "live" if account.get("isLive") else "demo")
        return self._account

    def _call(self, fn):
        """Run fn(client, account_id) on the shared connection, reconnecting once if it dropped."""
        with self._lock:
            for attempt in (1, 2):
                account_id, host = self._pick_account()
                if self._client is None:
                    client = CTraderClient(self.client_id, self.client_secret, host=host, timeout=self.timeout)
                    client.open()
                    client.authorize(account_id, self.access_token)
                    self._client = client
                try:
                    return fn(self._client, account_id)
                except (RateLimited, CTraderError):
                    raise
                except ProviderError:
                    self._client.close()
                    self._client = None
                    if attempt == 2:
                        raise
            return None

    def _symbol(self, name: str) -> dict:
        if name not in self._symbols:
            self._load_symbols()
        try:
            return self._symbols[name]
        except KeyError:
            raise ProviderError(f"cTrader has no symbol {name}.", status=404) from None

    def _load_symbols(self) -> list[dict]:
        def load(c, account_id):
            light = [s for s in c.symbols(account_id) if s.get("enabled", True) and s.get("symbolName")]
            categories = {cat["id"]: cat for cat in c.categories(account_id)}
            try:
                classes = {a["id"]: a.get("name", "") for a in c.asset_classes(account_id)}
            except CTraderError:
                classes = {}
            digits = {}
            ids = [s["symbolId"] for s in light]
            for i in range(0, len(ids), 200):
                for full in c.symbol_details(account_id, ids[i : i + 200]):
                    digits[full["symbolId"]] = int(full.get("digits", 5))
            return light, categories, classes, digits

        light, categories, classes, digits = self._call(load)
        rows = []
        for s in light:
            cat = categories.get(s.get("symbolCategoryId"), {})
            # The asset class names the market; a broker without them: the category's name.
            market = _market(classes.get(cat.get("assetClassId"), "") or cat.get("name", ""))
            name = clean_symbol(s["symbolName"])
            if not name:
                continue
            self._symbols[name] = {"id": int(s["symbolId"]), "digits": digits.get(s["symbolId"], 5), "name": s["symbolName"]}
            rows.append({**s, "_clean": name, "_market": market, "_category": cat.get("name", "")})
        return rows

    def _wait_turn(self):
        gap = HISTORY_GAP - (time.monotonic() - self._last_history)
        if gap > 0:
            time.sleep(gap)
        self._last_history = time.monotonic()

    # ------------------------------------------------------------------ catalog

    def list_instruments(self) -> list[dict]:
        out = []
        for row in self._load_symbols():
            asset_class = ASSET_CLASSES.get(row["_market"])
            if asset_class is None or (asset_class == "stock" and not settings.MARKET_DATA.get("CTRADER_STOCKS")):
                continue  # unknown markets; single stocks unless CTRADER_STOCKS is on (brokers list thousands)
            info = self._symbols[row["_clean"]]
            decimals = info["digits"]
            out.append(
                {
                    "provider_symbol": row["_clean"],
                    "symbol": row["_clean"],
                    "name": row.get("description") or row["symbolName"],
                    "asset_class": asset_class,
                    "market": row["_market"],
                    "price_precision": decimals,
                    "tick_size": f"{10**-decimals:.{decimals}f}" if decimals else "1",
                    "trading_session": SESSIONS[asset_class],
                    "suspended": False,
                }
            )
        return out

    # ------------------------------------------------------------------ history

    def _bars(self, symbol: str, timeframe: str, start: int, end: int) -> list[Candle]:
        info = self._symbol(symbol)
        q = Decimal(1).scaleb(-info["digits"]) if info["digits"] else Decimal(1)
        now = int(time.time())

        def fetch(c, account_id):
            self._wait_turn()
            return c.trendbars(account_id, info["id"], timeframe, start, end)

        raw, _more = self._call(fetch)
        step = STEP[timeframe]
        out = []
        for b in raw:
            if not start <= b["time"] <= end:
                continue
            out.append(
                Candle(
                    time=b["time"],
                    open=Decimal(str(b["open"])).quantize(q),
                    high=Decimal(str(b["high"])).quantize(q),
                    low=Decimal(str(b["low"])).quantize(q),
                    close=Decimal(str(b["close"])).quantize(q),
                    volume=Decimal(str(b["volume"])),
                    is_closed=b["time"] + step <= now,
                )
            )
        return out

    def get_historical_data(self, symbol, timeframe, *, start, end, limit):
        if timeframe not in SPANS:
            raise ProviderError(f"cTrader doesn't serve {timeframe} bars directly.", status=400)
        span, step = SPANS[timeframe], STEP[timeframe]
        limit = max(1, min(limit, self.max_per_request))
        now = int(time.time())
        if start is not None:
            start = int(start)
            stop = start + min(span, (limit - 1) * step)
            stop = stop if end is None else min(int(end), stop)
            return self._bars(symbol, timeframe, start, stop)[:limit]
        # Newest `limit` bars up to `end`: windows going back until there are enough.
        stop = int(end) if end is not None else now
        bars: list[Candle] = []
        for _ in range(MAX_BACK_WINDOWS):
            first = max(0, stop - min(span, limit * step))
            page = self._bars(symbol, timeframe, first, stop)
            bars = page + [b for b in bars if b.time > stop]
            if len(bars) >= limit or first == 0:
                break
            stop = first - 1
        return bars[-limit:]

    def get_latest_quotes(self, symbols: Iterable[str]) -> dict[str, Quote]:
        """Last price with the day's change, from the last two days of hourly bars."""
        out = {}
        now = int(time.time())
        for symbol in sorted(set(symbols)):
            try:
                bars = self._bars(symbol, "1H", now - 4 * DAY, now)
            except RateLimited:
                break
            except ProviderError:
                continue
            if not bars:
                continue
            last = bars[-1]
            day = now - now % DAY
            today = [b for b in bars if b.time >= day] or [last]
            before = [b for b in bars if b.time < today[0].time]
            prev_close = before[-1].close if before else today[0].open
            change = last.close - prev_close
            out[symbol] = Quote(
                symbol=symbol,
                provider=self.code,
                time=float(last.time),
                last=last.close,
                change=change,
                change_percent=(change / prev_close * 100) if prev_close else None,
                high=max(b.high for b in today),
                low=min(b.low for b in today),
            )
        return out

    # ------------------------------------------------------------------ live

    async def _send(self, payload_type: int, payload: dict) -> None:
        await self._ws.send(json.dumps({"clientMsgId": f"lv{next(self._ids)}", "payloadType": payload_type, "payload": payload}))

    async def _expect(self, payload_type: int) -> dict:
        while True:
            message = json.loads(await asyncio.wait_for(self._ws.recv(), self.timeout))
            kind = message.get("payloadType")
            if kind in (50, 2142):
                body = message.get("payload") or {}
                raise CTraderError(str(body.get("errorCode", "ERROR")), str(body.get("description", "")))
            if kind == payload_type:
                return message.get("payload") or {}

    async def connect(self):
        import websockets

        await self.disconnect()
        account_id, host = await asyncio.to_thread(self._pick_account)
        if not self._symbols:
            await asyncio.to_thread(self._load_symbols)
        try:
            self._ws = await websockets.connect(f"wss://{HOSTS[host]}:{PORT}", max_queue=4096, open_timeout=20, max_size=64 * 2**20)
        except Exception as exc:  # noqa: BLE001
            raise ProviderError(f"cTrader can't be reached right now: {exc}") from exc
        await self._send(APP_AUTH_REQ, {"clientId": self.client_id, "clientSecret": self.client_secret})
        await self._expect(APP_AUTH_REQ + 1)
        await self._send(ACCOUNT_AUTH_REQ, {"ctidTraderAccountId": account_id, "accessToken": self.access_token})
        await self._expect(ACCOUNT_AUTH_REQ + 1)
        self._keepalive = asyncio.create_task(self._heartbeat())

    async def _heartbeat(self):
        with contextlib.suppress(asyncio.CancelledError, Exception):
            while self._ws is not None:
                await asyncio.sleep(10)
                await self._ws.send(json.dumps({"payloadType": HEARTBEAT, "payload": {}}))

    async def disconnect(self):
        if self._keepalive is not None:
            self._keepalive.cancel()
            self._keepalive = None
        if self._ws is not None:
            ws, self._ws = self._ws, None
            with contextlib.suppress(Exception):
                await ws.close()
        self._live_symbols.clear()
        self._bidask.clear()
        self._forming.clear()

    async def subscribe(self, symbols, intervals=("1m",)):
        if self._ws is None:
            raise ProviderError("cTrader stream isn't connected.")
        account_id, _ = self._account
        new = []
        for name in symbols:
            info = self._symbols.get(name)
            if info is None or info["id"] in self._live_symbols:
                continue
            self._live_symbols[info["id"]] = name
            new.append(info["id"])
        if not new:
            return
        await self._send(SUBSCRIBE_SPOTS_REQ, {"ctidTraderAccountId": account_id, "symbolId": new})
        await asyncio.sleep(0.2)
        if "1m" in set(intervals):
            for symbol_id in new:
                await self._send(SUBSCRIBE_LIVE_TRENDBAR_REQ, {"ctidTraderAccountId": account_id, "symbolId": symbol_id, "period": "M1"})
                await asyncio.sleep(0.05)

    async def unsubscribe(self, symbols):
        if self._ws is None:
            return
        account_id, _ = self._account
        ids = [sid for sid, name in list(self._live_symbols.items()) if name in set(symbols)]
        for sid in ids:
            name = self._live_symbols.pop(sid)
            self._forming.pop(name, None)
            self._bidask.pop(name, None)
        if ids:
            await self._send(UNSUBSCRIBE_SPOTS_REQ, {"ctidTraderAccountId": account_id, "symbolId": ids})

    def _handle(self, message: dict) -> list:
        if message.get("payloadType") != SPOT_EVENT:
            return []
        body = message.get("payload") or {}
        name = self._live_symbols.get(int(body.get("symbolId", -1)))
        if name is None:
            return []
        events = []
        prices = self._bidask.setdefault(name, [None, None])
        if (bid := _price(body.get("bid"))) is not None:
            prices[0] = bid
        if (ask := _price(body.get("ask"))) is not None:
            prices[1] = ask
        at = (int(body["timestamp"]) / 1000) if body.get("timestamp") else time.time()
        digits = self._symbols.get(name, {}).get("digits", 5)
        q = Decimal(1).scaleb(-digits) if digits else Decimal(1)
        for t in body.get("trendbar") or []:
            if t.get("period") not in (None, "M1", 1):
                continue
            b = bar_from_trendbar(t)
            bar = Candle(
                b["time"],
                Decimal(str(b["open"])).quantize(q),
                Decimal(str(b["high"])).quantize(q),
                Decimal(str(b["low"])).quantize(q),
                Decimal(str(b["close"])).quantize(q),
                Decimal(str(b["volume"])),
                False,
            )
            previous = self._forming.get(name)
            if previous is not None and bar.time > previous.time:
                events.append(CandleEvent(name, "1m", previous.with_closed(True), self.code, event_time=at))
            if previous is None or bar.time >= previous.time:
                self._forming[name] = bar
                events.append(CandleEvent(name, "1m", bar, self.code, event_time=at))
        bid, ask = prices
        if bid is not None or ask is not None:
            last = bid if bid is not None else ask
            if bid is not None and ask is not None and ask < bid:
                bid = ask = None
            events.append(QuoteEvent(Quote(symbol=name, provider=self.code, time=at, bid=bid, ask=ask, last=last)))
        return events

    async def stream(self):
        if self._ws is None:
            raise ProviderError("cTrader stream isn't connected.")
        async for raw in self._ws:
            try:
                events = self._handle(json.loads(raw))
            except (ValueError, KeyError, TypeError, ArithmeticError):
                logger.warning("Unreadable cTrader message: %.200s", raw)
                continue
            for event in events:
                yield event
