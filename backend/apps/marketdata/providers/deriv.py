"""
Deriv (synthetic indices, plus forex, stock indices and commodities) over Deriv's public WebSocket.

Docs: https://developers.deriv.com/docs/data/ (active_symbols, ticks, ticks_history, forget).
Public market data needs no login: DERIV_APP_ID identifies the app, DERIV_API_TOKEN is kept for the
authenticated calls added later (account data, trading) and is not used for prices.

Everything goes through one message format, so history and live share the parsing:
  active_symbols   {"active_symbols": "brief"}                           -> the symbol catalog
  ticks_history    {"ticks_history": "R_50", "style": "candles", "granularity": 60, "end": "latest", "count": N}
                   with "subscribe": 1 the first reply is "candles", then "ohlc" updates on every tick
  forget           {"forget": "<subscription id>"}                       -> stop one subscription

Field names differ a little between Deriv's API versions (symbol / underlying_symbol, numbers sent as
strings), so the parsers accept both.

Before public or commercial use, check Deriv's terms for storage, display and redistribution and
record the outcome on the Provider row (spec §22).
"""

import asyncio
import contextlib
import itertools
import json
import logging
import math
import time
from collections.abc import Iterable
from decimal import Decimal, InvalidOperation

from django.conf import settings

from ..schemas import Candle, CandleEvent, Quote, QuoteEvent
from .base import ProviderAdapter, ProviderConfig, ProviderError, RateLimited

logger = logging.getLogger("saysticks.marketdata.deriv")

# SaysTicks timeframe -> Deriv candle granularity in seconds (the values ticks_history accepts).
GRANULARITY = {
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "1H": 3600,
    "2H": 7200,
    "4H": 14400,
    "1D": 86400,
}
_FROM_GRANULARITY = {v: k for k, v in GRANULARITY.items()}
# Seconds: Deriv has no candles under a minute, so 1s bars are built from its ticks (5s/15s/30s from those).
NATIVE = {"1s": 1, **GRANULARITY}
TICKS_PER_REQUEST = 5000
TICK_REQUESTS = 2  # per history window: a busy symbol can tick more than once a second

# Deriv market code -> SaysTicks asset class. Markets not listed here are skipped by the catalog sync.
MARKETS = {
    "forex": "forex",
    "synthetic_index": "synthetic",
    "derived": "synthetic",
    "basket_index": "synthetic",
    "indices": "index",
    "stock_index": "index",
    "commodities": "commodity",
    "cryptocurrency": "crypto",
    "stocks": "stock",
}

SESSIONS = {"synthetic": "24x7", "crypto": "24x7", "forex": "24x5"}

# Deriv's older WebSocket API. Tried after the configured URL fails, so a change on Deriv's side (or an
# app id the newer endpoint doesn't accept) doesn't leave the app without symbols.
LEGACY_WS_URL = "wss://ws.derivws.com/websockets/v3?app_id={app_id}"


def _decimal(value) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return d if d.is_finite() else None


def precision_from_pip(pip) -> int:
    """Deriv's pip_size is the smallest price step (0.001) in active_symbols, or a number of decimals in
    price messages (3). Either way: the number of decimals to show."""
    try:
        p = float(pip)
    except (TypeError, ValueError):
        return 2
    if p <= 0 or not math.isfinite(p):
        return 2
    decimals = round(-math.log10(p)) if p < 1 else int(p) if p == int(p) and p <= 10 else 0
    return max(0, min(10, decimals))


def display_symbol(code: str) -> str:
    """frxEURUSD -> EURUSD, OTC_NDX -> NDX, cryBTCUSD -> BTCUSD; synthetics (R_50, 1HZ100V) unchanged."""
    for prefix in ("frx", "OTC_", "cry", "WLD"):
        if code.startswith(prefix) and len(code) > len(prefix):
            return code[len(prefix) :]
    return code


def parse_symbol(row: dict) -> dict | None:
    """One active_symbols entry -> the fields of an Instrument, or None if its market isn't supported."""
    code = row.get("underlying_symbol") or row.get("symbol")
    market = row.get("market") or ""
    asset_class = MARKETS.get(market)
    if not code or asset_class is None:
        return None
    name = row.get("underlying_symbol_name") or row.get("display_name") or code
    precision = precision_from_pip(row.get("pip_size"))
    suspended = bool(row.get("is_trading_suspended"))
    return {
        "provider_symbol": code,
        "symbol": display_symbol(code),
        "name": name,
        "asset_class": asset_class,
        "market": market,
        "submarket": row.get("submarket") or "",
        "price_precision": precision,
        "tick_size": f"{10**-precision:.{precision}f}" if precision else "1",
        "trading_session": SESSIONS.get(asset_class, "exchange"),
        "suspended": suspended,
    }


def parse_candle(row: dict, closed: bool = True) -> Candle:
    t = int(row.get("open_time") or row["epoch"])
    o, h, lo, c = (_decimal(row.get(k)) for k in ("open", "high", "low", "close"))
    if None in (o, h, lo, c):
        raise ValueError("candle without prices")
    return Candle(time=t, open=o, high=h, low=lo, close=c, volume=None, is_closed=closed)


def bars_from_ticks(times, prices) -> list[Candle]:
    """1-second bars from (epoch, price) ticks, oldest first. Seconds without a tick have no bar."""
    bars: dict[int, list[Decimal]] = {}
    for t, p in zip(times, prices, strict=False):
        price = _decimal(p)
        if price is None:
            continue
        sec = int(t)
        bar = bars.get(sec)
        if bar is None:
            bars[sec] = [price, price, price, price]
        else:
            bar[1], bar[2], bar[3] = max(bar[1], price), min(bar[2], price), price
    return [Candle(t, o, h, lo, c, None, True) for t, (o, h, lo, c) in sorted(bars.items())]


IDLE_RANGE_FRACTION = Decimal("0.05")
IDLE_MIN_SAMPLE = 20


def drop_idle_bars(candles: list[Candle]) -> list[Candle]:
    """Leave out closed candles in which the market was paused. Deriv keeps sending candles through its
    daily break on stock indices (and quiet forex hours): flat, or moving a point or two at a price apart
    from the bars around them. Drawn, they show as specks with empty space around them.

    Dropped: closed bars whose high equals their low, and, in a batch large enough to judge, closed bars
    whose range is under 5% of the batch's median range. The forming bar is always kept. (Seconds bars
    are built from real ticks and don't pass through here.)"""
    ranges = sorted(c.high - c.low for c in candles if c.high > c.low)
    floor = Decimal(0)
    if len(ranges) >= IDLE_MIN_SAMPLE:
        floor = ranges[len(ranges) // 2] * IDLE_RANGE_FRACTION
    return [c for c in candles if not (c.is_closed and (c.high == c.low or c.high - c.low < floor))]


def error_of(message: dict) -> ProviderError | None:
    err = message.get("error")
    if not err:
        return None
    code = err.get("code", "") if isinstance(err, dict) else ""
    text = err.get("message", "") if isinstance(err, dict) else str(err)
    if code in ("RateLimit", "TooManyRequests"):
        return RateLimited("Deriv is rate limiting requests. Try again shortly.", retry_after=10)
    if code in ("InvalidSymbol", "MarketIsClosed", "InputValidationFailed", "StreamingNotAllowed"):
        return ProviderError(f"Deriv: {text or code}", status=400)
    return ProviderError(f"Deriv: {text or code or 'request failed'}")


class DerivAdapter(ProviderAdapter):
    adapter = "deriv"
    native = NATIVE
    live_intervals = ("1s", "1m")
    max_per_request = 5000
    max_stream_symbols = 100
    #: Seconds charts read ticks straight from Deriv: at most this many windows (of 5000 s) per chart load.
    passthrough_max_pages = 6

    def __init__(self, config: ProviderConfig | None = None, connector=None):
        super().__init__(config or ProviderConfig(code="deriv"))
        cfg = settings.MARKET_DATA
        creds = self.config.credentials or {}
        self.app_id = str(creds.get("app_id") or cfg.get("DERIV_APP_ID") or "")
        self.token = creds.get("api_token") or cfg.get("DERIV_API_TOKEN") or ""
        url = self.config.ws_url or cfg.get("DERIV_WS_URL") or ""
        app_id = self.app_id or "1089"  # 1089: Deriv's public test app id
        urls = [url, LEGACY_WS_URL] if url else [LEGACY_WS_URL]
        self.urls = list(dict.fromkeys(u.replace("{app_id}", app_id) for u in urls))
        self.ws_url = self.urls[0]
        self.timeout = self.config.timeout or cfg.get("TIMEOUT_SECONDS", 8)
        self._connector = connector  # tests: (url, headers) -> sync connection with send/recv/close
        self._ws = None
        self._ids = itertools.count(1)
        self._subs: dict[str, str] = {}  # subscription id -> provider symbol
        self._by_symbol: dict[str, set[str]] = {}
        self._forming: dict[str, Candle] = {}
        self._daily: dict[str, dict] = {}  # symbol -> {"day", "prev_close", "high", "low"} for 24h quote fields
        self._candle_streams: set[str] = set()  # symbols with a 1m candle subscription sent
        self._tick_streams: dict[str, str | None] = {}  # symbol -> tick subscription id (None until known)
        self._seconds: dict[str, Candle] = {}  # symbol -> the forming 1s bar
        self._seconds_wanted: set[str] = set()  # symbols whose 1s bars are streamed
        self._keepalive: asyncio.Task | None = None

    def _headers(self) -> dict:
        return {"Deriv-App-ID": self.app_id} if self.app_id else {}

    # ------------------------------------------------------------------ request / response

    def _open_sync(self):
        """Connect to the first endpoint that answers (the one that worked last is tried first)."""
        if self._connector is not None:
            connect = self._connector
        else:
            from websockets.sync.client import connect as ws_connect

            def connect(url, headers):
                return ws_connect(url, additional_headers=headers, open_timeout=self.timeout, close_timeout=2)

        errors = []
        for url in [self.ws_url, *[u for u in self.urls if u != self.ws_url]]:
            try:
                conn = connect(url, self._headers())
            except Exception as exc:  # noqa: BLE001 - any connection failure: try the next endpoint
                errors.append(f"{url.split('?')[0]}: {exc}")
                continue
            if url != self.ws_url:
                logger.warning("Deriv: using %s (the first endpoint failed)", url.split("?")[0])
                self.ws_url = url
            return conn
        logger.error("Deriv can't be reached: %s", " | ".join(errors))
        raise ProviderError("Deriv can't be reached right now: " + " | ".join(errors)[:300])

    def request(self, payload: dict, conn=None) -> dict:
        """Send one request and wait for its reply (matched by req_id)."""
        own = conn is None
        conn = conn or self._open_sync()
        req_id = next(self._ids)
        try:
            conn.send(json.dumps({**payload, "req_id": req_id}))
            deadline = time.monotonic() + self.timeout
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise ProviderError("Deriv didn't answer in time.", status=504)
                try:
                    raw = conn.recv(timeout=remaining)
                except TimeoutError as exc:
                    raise ProviderError("Deriv didn't answer in time.", status=504) from exc
                except ProviderError:
                    raise
                except Exception as exc:  # noqa: BLE001 - a dropped socket
                    raise ProviderError("Deriv closed the connection.") from exc
                try:
                    message = json.loads(raw)
                except ValueError:
                    continue
                if message.get("req_id") not in (None, req_id):
                    continue
                if err := error_of(message):
                    raise err
                return message
        finally:
            if own:
                with contextlib.suppress(Exception):
                    conn.close()

    # ------------------------------------------------------------------ catalog

    def list_instruments(self) -> list[dict]:
        """Every symbol Deriv offers, as Instrument fields (unsupported markets left out). If an endpoint
        connects but refuses or returns nothing, the next one is tried."""
        rows, problems = [], []
        for _ in self.urls:
            try:
                reply = self.request({"active_symbols": "brief"})
                rows = reply.get("active_symbols") or []
            except ProviderError as exc:
                problems.append(f"{self.ws_url.split('?')[0]}: {exc}")
                rows = []
            if rows:
                break
            if not problems:
                problems.append(f"{self.ws_url.split('?')[0]}: no symbols in the answer")
            remaining = [u for u in self.urls if u != self.ws_url]
            if not remaining:
                break
            self.ws_url = remaining[0]
        if not rows and problems:
            raise ProviderError("Deriv returned no symbols: " + " | ".join(problems)[:300])
        out, skipped = [], set()
        for row in rows:
            parsed = parse_symbol(row) if isinstance(row, dict) else None
            if parsed is None:
                skipped.add(str(row.get("market") if isinstance(row, dict) else "?"))
                continue
            out.append(parsed)
        if skipped:
            logger.info("Deriv markets not mapped to an asset class: %s", ", ".join(sorted(skipped)))
        return out

    # ------------------------------------------------------------------ history

    def _tick_history(self, symbol, *, start, end, limit) -> list[Candle]:
        """1s bars built from ticks: newest first, up to TICK_REQUESTS requests to reach `start`."""
        times: list[int] = []
        prices: list = []
        upto = end
        conn = self._open_sync()
        try:
            for _ in range(TICK_REQUESTS):
                payload: dict = {"ticks_history": symbol, "style": "ticks", "end": str(int(upto)) if upto is not None else "latest"}
                payload["count"] = TICKS_PER_REQUEST
                if start is not None:
                    payload["start"] = int(start)
                else:
                    payload["adjust_start_time"] = 1
                history = self.request(payload, conn=conn).get("history") or {}
                t, p = list(history.get("times") or []), list(history.get("prices") or [])
                if not t:
                    break
                times, prices = t + times, p + prices
                first = int(t[0])
                if len(t) < TICKS_PER_REQUEST or (start is not None and first <= start) or (start is None and len(times) >= limit):
                    break
                upto = first - 1
        finally:
            with contextlib.suppress(Exception):
                conn.close()
        bars = bars_from_ticks(times, prices)
        # The oldest second may be cut by the tick count: drop it unless it's at the window's start.
        if bars and len(times) >= TICKS_PER_REQUEST and (start is None or bars[0].time > start):
            bars = bars[1:]
        now = time.time()
        bars = [b.with_closed(b.time + 1 <= now) for b in bars]
        if start is not None:
            bars = [b for b in bars if b.time >= start]
        if end is not None:
            bars = [b for b in bars if b.time <= end]
        return bars[-limit:]

    def request_span(self, timeframe: str) -> int | None:
        # Each window is cut to `max_per_request` bars (below), and a closed market (nights, weekends on
        # stock indices) or a dropped paused bar makes the reply shorter than that without meaning the
        # history has ended.
        granularity = GRANULARITY.get(timeframe)
        return granularity * self.max_per_request if granularity else None

    def get_historical_data(self, symbol, timeframe, *, start, end, limit):
        if timeframe == "1s":
            return self._tick_history(symbol, start=start, end=end, limit=limit)
        granularity = GRANULARITY.get(timeframe)
        if granularity is None:
            raise ProviderError(f"Deriv doesn't serve {timeframe} bars.", status=400)
        count = max(1, min(limit, self.max_per_request))
        if start is not None:
            # Deriv returns the newest `count` bars of a window. A window holding more than that would come
            # back without its start (and be recorded as complete), so it is never asked for.
            last = int(start) + (count - 1) * granularity
            end = last if end is None else min(int(end), last)
        payload: dict = {
            "ticks_history": symbol,
            "style": "candles",
            "granularity": granularity,
            "end": str(int(end)) if end is not None else "latest",
            "count": count,
        }
        if start is not None:
            payload["start"] = int(start)
        else:
            payload["adjust_start_time"] = 1  # newest bars: step back over a closed market
        reply = self.request(payload)
        try:
            candles = [parse_candle(r) for r in reply.get("candles") or []]
        except (KeyError, TypeError, ValueError) as exc:
            raise ProviderError("Deriv returned data in an unexpected format.") from exc
        candles.sort(key=lambda c: c.time)
        now = time.time()
        candles = drop_idle_bars([c.with_closed(c.time + granularity <= now) for c in candles])
        if start is not None:
            candles = [c for c in candles if c.time >= start]
        if end is not None:
            candles = [c for c in candles if c.time <= end]
        return candles[-limit:]

    def get_latest_quotes(self, symbols: Iterable[str]) -> dict[str, Quote]:
        """Deriv has no 24h ticker: today's daily candle against yesterday's close, plus the latest tick
        for the current price with bid and ask."""
        symbols = sorted(set(symbols))
        if not symbols:
            return {}
        out: dict[str, Quote] = {}
        conn = self._open_sync()
        try:
            for symbol in symbols:
                try:
                    reply = self.request(
                        {"ticks_history": symbol, "style": "candles", "granularity": 86400, "end": "latest", "count": 2}, conn=conn
                    )
                    bars = sorted((parse_candle(r) for r in reply.get("candles") or []), key=lambda c: c.time)
                except ProviderError as exc:
                    if isinstance(exc, RateLimited):
                        break
                    continue
                except (KeyError, TypeError, ValueError):
                    continue
                if not bars:
                    continue
                today = bars[-1]
                last, bid, ask, at = today.close, None, None, time.time()
                try:
                    tick = self.request({"ticks": symbol}, conn=conn).get("tick") or {}
                except ProviderError as exc:
                    if isinstance(exc, RateLimited):
                        break
                    tick = {}
                if (price := _decimal(tick.get("quote"))) is not None:
                    last, at = price, float(tick.get("epoch") or at)
                    bid, ask = _decimal(tick.get("bid")), _decimal(tick.get("ask"))
                    if bid is not None and ask is not None and ask < bid:
                        bid = ask = None
                prev_close = bars[-2].close if len(bars) > 1 else today.open
                change = last - prev_close
                pct = (change / prev_close * 100) if prev_close else None
                out[symbol] = Quote(
                    symbol=symbol,
                    provider=self.code,
                    time=at,
                    bid=bid,
                    ask=ask,
                    last=last,
                    change=change,
                    change_percent=pct,
                    high=max(today.high, last),
                    low=min(today.low, last),
                )
        finally:
            with contextlib.suppress(Exception):
                conn.close()
        return out

    # ------------------------------------------------------------------ live

    async def connect(self):
        import websockets

        await self.disconnect()
        errors = []
        for url in [self.ws_url, *[u for u in self.urls if u != self.ws_url]]:
            try:
                self._ws = await websockets.connect(
                    url, additional_headers=self._headers(), ping_interval=20, ping_timeout=20, max_queue=4096, open_timeout=15
                )
            except Exception as exc:  # noqa: BLE001 - try the next endpoint
                errors.append(f"{url.split('?')[0]}: {exc}")
                continue
            self.ws_url = url
            break
        if self._ws is None:
            raise ProviderError("Deriv can't be reached right now: " + " | ".join(errors)[:300])
        # Deriv drops connections that send nothing for a while; a ping message keeps it open.
        self._keepalive = asyncio.create_task(self._ping_loop())

    async def _ping_loop(self):
        with contextlib.suppress(asyncio.CancelledError, Exception):
            while self._ws is not None:
                await asyncio.sleep(30)
                await self._ws.send(json.dumps({"ping": 1}))

    async def disconnect(self):
        if self._keepalive is not None:
            self._keepalive.cancel()
            self._keepalive = None
        if self._ws is not None:
            ws, self._ws = self._ws, None
            with contextlib.suppress(Exception):
                await ws.close()
        self._subs.clear()
        self._by_symbol.clear()
        self._forming.clear()
        self._daily.clear()
        self._candle_streams.clear()
        self._tick_streams.clear()
        self._seconds.clear()
        self._seconds_wanted.clear()

    async def _send(self, payload: dict) -> None:
        await self._ws.send(json.dumps({**payload, "req_id": next(self._ids)}))
        await asyncio.sleep(0.05)

    async def subscribe(self, symbols, intervals=("1m",)):
        if self._ws is None:
            raise ProviderError("Deriv stream isn't connected.")
        intervals = set(intervals)
        for symbol in symbols:
            if "1m" in intervals and symbol not in self._candle_streams:
                self._candle_streams.add(symbol)
                self._by_symbol.setdefault(symbol, set())
                # One 1-minute candle stream per symbol: every tick updates the forming bar (and the quote).
                await self._send(
                    {"ticks_history": symbol, "style": "candles", "granularity": 60, "end": "latest", "count": 1, "subscribe": 1,
                     "passthrough": {"symbol": symbol}}
                )  # fmt: skip
                # Today's and yesterday's daily bars, so live quotes carry the day's change, high and low.
                await self._send(
                    {"ticks_history": symbol, "style": "candles", "granularity": 86400, "end": "latest", "count": 2,
                     "passthrough": {"symbol": symbol, "daily": 1}}
                )  # fmt: skip
            if "1s" in intervals:
                self._seconds_wanted.add(symbol)
            if symbol not in self._tick_streams:
                # Every tick: the live quote (bid, ask, last) and, for seconds charts, 1s bars.
                self._tick_streams[symbol] = None
                await self._send({"ticks": symbol, "subscribe": 1, "passthrough": {"symbol": symbol}})

    async def unsubscribe_interval(self, symbols, interval: str):
        for symbol in symbols:
            if interval == "1s":
                # The tick stream stays for the quote while the 1m stream is still wanted.
                self._seconds_wanted.discard(symbol)
                self._seconds.pop(symbol, None)
                if symbol not in self._candle_streams:
                    await self._forget_ticks(symbol)
            elif interval == "1m" and symbol in self._candle_streams:
                self._candle_streams.discard(symbol)
                if symbol not in self._seconds_wanted:
                    await self._forget_ticks(symbol)
                self._forming.pop(symbol, None)
                self._daily.pop(symbol, None)
                for sub_id in self._by_symbol.pop(symbol, set()):
                    self._subs.pop(sub_id, None)
                    if self._ws is not None:
                        with contextlib.suppress(Exception):
                            await self._ws.send(json.dumps({"forget": sub_id}))

    async def _forget_ticks(self, symbol: str) -> None:
        sub_id = self._tick_streams.pop(symbol, None)
        if sub_id and self._ws is not None:
            with contextlib.suppress(Exception):
                await self._ws.send(json.dumps({"forget": sub_id}))

    def _quote(
        self, symbol: str, price: Decimal, event_time: float, bid: Decimal | None = None, ask: Decimal | None = None
    ) -> Quote | None:
        """The live quote, once the day's reference has arrived (a price without the day's change would
        replace the full REST quote in the watchlist)."""
        day = int(event_time) - int(event_time) % 86400
        ref = self._daily.get(symbol)
        if ref is None:
            return None
        if day > ref["day"]:  # a new UTC day: yesterday's last price is the new reference
            ref.update(day=day, prev_close=ref.get("last") or ref["prev_close"], high=price, low=price)
        ref["high"], ref["low"], ref["last"] = max(ref["high"], price), min(ref["low"], price), price
        prev = ref["prev_close"]
        change = price - prev if prev else None
        pct = change / prev * 100 if prev else None
        return Quote(
            symbol=symbol,
            provider=self.code,
            time=event_time,
            bid=bid,
            ask=ask,
            last=price,
            change=change,
            change_percent=pct,
            high=ref["high"],
            low=ref["low"],
        )

    async def unsubscribe(self, symbols):
        await self.unsubscribe_interval(symbols, "1m")
        await self.unsubscribe_interval(symbols, "1s")

    def _handle(self, message: dict):
        """One stream message -> events (a closed bar, the forming bar, a quote)."""
        kind = message.get("msg_type")
        sub_id = (message.get("subscription") or {}).get("id")
        if err := message.get("error"):
            echo = message.get("echo_req") or {}
            symbol = (echo.get("passthrough") or {}).get("symbol")
            logger.warning("Deriv stream error for %s: %s", symbol or "?", err)
            if symbol and "ticks" in echo:
                self._tick_streams.pop(symbol, None)
            elif symbol:
                self._by_symbol.pop(symbol, None)
                self._candle_streams.discard(symbol)
            return []
        if kind == "tick":
            return self._on_tick(message, sub_id)
        if kind == "candles":
            echo = message.get("echo_req") or {}
            passthrough = echo.get("passthrough") or {}
            symbol = passthrough.get("symbol") or echo.get("ticks_history")
            if passthrough.get("daily"):
                bars = sorted((parse_candle(r) for r in message.get("candles") or []), key=lambda c: c.time)
                if symbol and bars:
                    today = bars[-1]
                    prev = bars[-2].close if len(bars) > 1 else today.open
                    self._daily[symbol] = {"day": today.time, "prev_close": prev, "high": today.high, "low": today.low, "last": today.close}
                return []
            if symbol and sub_id:
                self._subs[sub_id] = symbol
                self._by_symbol.setdefault(symbol, set()).add(sub_id)
            rows = message.get("candles") or []
            if symbol and rows:
                last = parse_candle(rows[-1], closed=False)
                self._forming[symbol] = last
                return [CandleEvent(symbol=symbol, timeframe="1m", candle=last, provider=self.code, event_time=time.time())]
            return []
        if kind != "ohlc":
            return []
        ohlc = message.get("ohlc") or {}
        symbol = self._subs.get(sub_id or ohlc.get("id")) or ohlc.get("symbol") or ohlc.get("underlying_symbol")
        timeframe = _FROM_GRANULARITY.get(int(ohlc.get("granularity") or 60))
        if not symbol or timeframe != "1m":
            return []
        bar = parse_candle(ohlc, closed=False)
        event_time = float(ohlc.get("epoch") or time.time())
        events = []
        previous = self._forming.get(symbol)
        if previous is not None and bar.time > previous.time and previous.high != previous.low:
            # A new minute started: the previous bar is final (a flat one, from a paused market, isn't kept).
            events.append(CandleEvent(symbol, "1m", previous.with_closed(True), self.code, event_time=event_time))
        if previous is None or bar.time >= previous.time:
            self._forming[symbol] = bar
            events.append(CandleEvent(symbol, "1m", bar, self.code, event_time=event_time))
            # Quotes come from the tick stream (with bid and ask) when there is one.
            if symbol not in self._tick_streams and (quote := self._quote(symbol, bar.close, event_time)) is not None:
                events.append(QuoteEvent(quote))
        return events

    def _on_tick(self, message: dict, sub_id: str | None):
        tick = message.get("tick") or {}
        symbol = (
            tick.get("symbol") or tick.get("underlying_symbol") or ((message.get("echo_req") or {}).get("passthrough") or {}).get("symbol")
        )
        price = _decimal(tick.get("quote"))
        if not symbol or price is None or symbol not in self._tick_streams:
            return []
        if sub_id:
            self._tick_streams[symbol] = sub_id
        t = int(tick.get("epoch") or time.time())
        events = []
        bid, ask = _decimal(tick.get("bid")), _decimal(tick.get("ask"))
        if bid is not None and ask is not None and ask < bid:
            bid = ask = None
        if (quote := self._quote(symbol, price, float(tick.get("epoch") or t), bid, ask)) is not None:
            events.append(QuoteEvent(quote))
        if symbol not in self._seconds_wanted:
            return events
        current = self._seconds.get(symbol)
        if current is not None and t < current.time:
            return events  # late tick for a finished second
        if current is not None and t > current.time:
            events.append(CandleEvent(symbol, "1s", current.with_closed(True), self.code, event_time=float(t)))
            current = None
        if current is None:
            bar = Candle(t, price, price, price, price, None, False)
        else:
            bar = Candle(t, current.open, max(current.high, price), min(current.low, price), price, None, False)
        self._seconds[symbol] = bar
        events.append(CandleEvent(symbol, "1s", bar, self.code, event_time=float(t)))
        return events

    async def stream(self):
        if self._ws is None:
            raise ProviderError("Deriv stream isn't connected.")
        async for raw in self._ws:
            try:
                message = json.loads(raw)
                events = self._handle(message)
            except (ValueError, KeyError, TypeError, ArithmeticError):
                logger.warning("Unreadable Deriv message: %.200s", raw)
                continue
            for event in events:
                yield event
