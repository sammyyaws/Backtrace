"""Deriv adapter and provider symbol catalogs, against a fake Deriv WebSocket."""

import json
from decimal import Decimal

import pytest

from apps.instruments.models import Instrument
from apps.marketdata.models import Provider, ProviderInstrument
from apps.marketdata.providers import registry
from apps.marketdata.providers.base import ProviderError
from apps.marketdata.providers.deriv import DerivAdapter, display_symbol, parse_symbol, precision_from_pip
from apps.marketdata.schemas import CandleEvent, QuoteEvent
from apps.marketdata.symbols import sync_provider

ACTIVE_SYMBOLS = [
    {
        "underlying_symbol": "R_75",
        "underlying_symbol_name": "Volatility 75 Index",
        "market": "synthetic_index",
        "submarket": "random_index",
        "subgroup": "synthetics",
        "pip_size": 0.0001,
        "exchange_is_open": 1,
        "is_trading_suspended": 0,
        "trade_count": 1,
    },
    {
        "underlying_symbol": "frxEURUSD",
        "underlying_symbol_name": "EUR/USD",
        "market": "forex",
        "submarket": "major_pairs",
        "subgroup": "none",
        "pip_size": 0.00001,
        "exchange_is_open": 1,
        "is_trading_suspended": 0,
        "trade_count": 1,
    },
    {
        "underlying_symbol": "OTC_NDX",
        "underlying_symbol_name": "US Tech 100",
        "market": "indices",
        "submarket": "americas_OTC",
        "subgroup": "none",
        "pip_size": 0.01,
        "exchange_is_open": 0,
        "is_trading_suspended": 0,
        "trade_count": 1,
    },
    {
        "underlying_symbol": "cryBTCUSD",
        "underlying_symbol_name": "BTC/USD",
        "market": "cryptocurrency",
        "submarket": "non_stable_coin",
        "subgroup": "none",
        "pip_size": 0.001,
        "exchange_is_open": 1,
        "is_trading_suspended": 0,
        "trade_count": 1,
    },
]


class FakeConn:
    """Sync WebSocket stand-in: answers each request with `responder(payload)`, echoing its req_id."""

    def __init__(self, responder):
        self.responder = responder
        self.sent: list[dict] = []
        self.inbox: list[str] = []
        self.closed = False

    def send(self, raw):
        payload = json.loads(raw)
        self.sent.append(payload)
        reply = self.responder(payload)
        self.inbox.append(json.dumps({**reply, "echo_req": payload, "req_id": payload["req_id"]}))

    def recv(self, timeout=None):
        if not self.inbox:
            raise TimeoutError
        return self.inbox.pop(0)

    def close(self):
        self.closed = True


def respond(payload):
    if "active_symbols" in payload:
        return {"msg_type": "active_symbols", "active_symbols": ACTIVE_SYMBOLS}
    if "ticks" in payload:
        return {"msg_type": "tick", "tick": {"epoch": 1765281600, "quote": 107.3, "bid": 107.2, "ask": 107.4, "symbol": payload["ticks"]}}
    if "ticks_history" in payload:
        g = payload["granularity"]
        base = 1765281600  # 2025-12-09 12:00 UTC
        if g == 86400:
            base -= base % 86400
            rows = [
                {"epoch": base - 86400, "open": 100, "high": 105, "low": 99, "close": 102},
                {"epoch": base, "open": 102, "high": 110, "low": 101, "close": 107.1},
            ]
        else:
            rows = [{"epoch": base + i * g, "open": "1.1", "high": "1.2", "low": "1.0", "close": "1.15"} for i in range(3)]
        return {"msg_type": "candles", "candles": rows, "pip_size": 4}
    return {"msg_type": "error", "error": {"code": "UnrecognisedRequest", "message": "Unrecognised request"}}


def adapter_with(responder=respond):
    conns: list[FakeConn] = []

    def connect(url, headers):
        conn = FakeConn(responder)
        conns.append(conn)
        return conn

    return DerivAdapter(connector=connect), conns


def test_symbol_parsing():
    assert precision_from_pip(0.001) == 3
    assert precision_from_pip(0.00001) == 5
    assert precision_from_pip(2) == 2  # decimals, as price messages send it
    assert precision_from_pip(None) == 2
    assert display_symbol("frxEURUSD") == "EURUSD"
    assert display_symbol("OTC_NDX") == "NDX"
    assert display_symbol("R_75") == "R_75"
    v75 = parse_symbol(ACTIVE_SYMBOLS[0])
    assert v75["asset_class"] == "synthetic" and v75["trading_session"] == "24x7" and v75["price_precision"] == 4
    assert parse_symbol({"underlying_symbol": "X", "market": "something_new"}) is None
    # the older API's field names
    old = parse_symbol({"symbol": "R_10", "display_name": "Volatility 10 Index", "market": "synthetic_index", "pip_size": 0.001})
    assert old["provider_symbol"] == "R_10" and old["name"] == "Volatility 10 Index"


def test_falls_back_to_the_older_endpoint(settings):
    settings.MARKET_DATA = {**settings.MARKET_DATA, "DERIV_APP_ID": "12345"}
    tried = []

    def connect(url, headers):
        tried.append(url)
        if "api.derivws.com" in url:
            raise OSError("HTTP 401")
        return FakeConn(respond)

    adapter = DerivAdapter(connector=connect)
    assert [r["provider_symbol"] for r in adapter.list_instruments()][:2] == ["R_75", "frxEURUSD"]
    assert tried[-1] == "wss://ws.derivws.com/websockets/v3?app_id=12345"
    # the endpoint that worked is used first from then on
    adapter.get_historical_data("R_75", "1m", start=None, end=None, limit=2)
    assert tried[-1].startswith("wss://ws.derivws.com")


def test_an_endpoint_without_symbols_is_skipped():
    def connect(url, headers):
        if "api.derivws.com" in url:
            return FakeConn(lambda p: {"msg_type": "active_symbols", "active_symbols": []})
        return FakeConn(respond)

    assert len(DerivAdapter(connector=connect).list_instruments()) == 4


def test_unreachable_says_why():
    def connect(url, headers):
        raise OSError("blocked")

    with pytest.raises(ProviderError) as exc:
        DerivAdapter(connector=connect).list_instruments()
    assert "blocked" in str(exc.value)


def test_history_request_and_parsing():
    adapter, conns = adapter_with()
    bars = adapter.get_historical_data("R_75", "5m", start=None, end=None, limit=3)
    sent = conns[0].sent[0]
    assert sent["ticks_history"] == "R_75" and sent["style"] == "candles" and sent["granularity"] == 300
    assert sent["end"] == "latest" and sent["count"] == 3
    assert [b.time for b in bars] == sorted(b.time for b in bars) and bars[0].close == Decimal("1.15")
    assert conns[0].closed
    with pytest.raises(ProviderError):
        adapter.get_historical_data("R_75", "1W", start=None, end=None, limit=3)  # built from 1D, not served


def test_a_window_never_holds_more_bars_than_one_reply():
    adapter, conns = adapter_with()
    adapter.get_historical_data("R_75", "1m", start=1_000_020, end=2_000_000, limit=100)
    sent = conns[0].sent[0]
    # Deriv returns the newest `count` bars of a window, so the window is cut to `count` bars
    assert sent["start"] == 1_000_020 and sent["end"] == str(1_000_020 + 99 * 60) and sent["count"] == 100
    assert "adjust_start_time" not in sent


def test_idle_bars_are_left_out():
    from apps.marketdata.providers.deriv import drop_idle_bars
    from apps.marketdata.schemas import Candle

    def bar(t, o, h, lo, c, closed=True):
        return Candle(t, Decimal(o), Decimal(h), Decimal(lo), Decimal(c), None, closed)

    bars = [
        bar(0, 10, 12, 9, 11),
        bar(60, 11, 11, 11, 11),  # the price never moved (pause): dropped
        bar(120, 9, 9, 9, 9),  # flat at a price apart from its neighbours (Deriv's pause quote): dropped
        bar(180, 12, 13, 12, 13),
        bar(240, 12, 12, 12, 12, closed=False),  # the forming bar: kept
    ]
    assert [b.time for b in drop_idle_bars(bars)] == [0, 180, 240]

    # In a larger batch, bars that move a point or two while the rest move ~100 are paused bars too.
    normal = [bar(i * 60, 1000, 1100, 1000, 1050) for i in range(30)]
    paused = bar(30 * 60, 1050, 1051, 1050, 1051)
    quiet = bar(31 * 60, 1050, 1070, 1050, 1060)  # 20% of the usual range: kept
    kept = drop_idle_bars([*normal, paused, quiet])
    assert paused not in kept and quiet in kept and len(kept) == 31


def test_seconds_bars_are_built_from_ticks():
    t0 = 1_765_281_600
    times = [t0, t0, t0 + 1, t0 + 3]
    prices = ["10", "11", "10.5", "9"]

    def respond_ticks(payload):
        assert payload["style"] == "ticks"
        return {"msg_type": "history", "history": {"times": times, "prices": prices}}

    adapter, _ = adapter_with(respond_ticks)
    bars = adapter.get_historical_data("frxGBPUSD", "1s", start=t0, end=t0 + 10, limit=100)
    assert [(b.time, b.open, b.high, b.low, b.close) for b in bars] == [
        (t0, 10, 11, 10, 11),
        (t0 + 1, Decimal("10.5"), Decimal("10.5"), Decimal("10.5"), Decimal("10.5")),
        (t0 + 3, 9, 9, 9, 9),
    ]
    assert "1s" in adapter.native and "5s" not in adapter.native  # 5s/15s/30s are aggregated from 1s


def test_live_ticks_give_quotes_with_bid_and_ask():
    adapter = DerivAdapter()
    adapter._tick_streams["frxGBPUSD"] = None
    adapter._daily["frxGBPUSD"] = {"day": 1_765_238_400, "prev_close": Decimal("1.25"), "high": Decimal("1.26"), "low": Decimal("1.24")}
    tick = {"epoch": 1_765_281_600, "quote": 1.2600, "bid": 1.2599, "ask": 1.2601, "symbol": "frxGBPUSD"}
    events = adapter._handle({"msg_type": "tick", "tick": tick})
    assert len(events) == 1  # a quote; no 1s bars unless a seconds chart wants them
    q = events[0].quote
    assert q.bid == Decimal("1.2599") and q.ask == Decimal("1.2601") and q.last == Decimal("1.26") and q.change == Decimal("0.01")


def test_live_ticks_become_1s_bars():
    adapter = DerivAdapter()
    adapter._tick_streams["frxGBPUSD"] = None
    adapter._seconds_wanted.add("frxGBPUSD")
    t0 = 1_765_281_600

    def tick(t, q):
        return {"msg_type": "tick", "tick": {"epoch": t, "quote": q, "symbol": "frxGBPUSD", "id": "t1"}, "subscription": {"id": "t1"}}

    first = adapter._handle(tick(t0, 1.25))
    assert first[0].timeframe == "1s" and not first[0].candle.is_closed
    adapter._handle(tick(t0, 1.27))
    events = adapter._handle(tick(t0 + 1, 1.26))
    closed, forming = events
    assert closed.candle.is_closed and closed.candle.high == Decimal("1.27") and closed.candle.close == Decimal("1.27")
    assert forming.candle.time == t0 + 1 and adapter._tick_streams["frxGBPUSD"] == "t1"
    assert adapter._handle(tick(t0, 1.30)) == []  # late tick for a finished second


def test_errors_become_provider_errors():
    adapter, _ = adapter_with(
        lambda p: {"msg_type": "ticks_history", "error": {"code": "InvalidSymbol", "message": "Symbol R_X is invalid."}}
    )
    with pytest.raises(ProviderError) as exc:
        adapter.get_historical_data("R_X", "1m", start=None, end=None, limit=5)
    assert exc.value.status == 400 and "invalid" in str(exc.value)


def test_quotes_from_daily_bars():
    adapter, conns = adapter_with()
    quotes = adapter.get_latest_quotes(["R_75", "frxEURUSD"])
    assert len(conns) == 1  # one connection for every symbol
    q = quotes["R_75"]
    # the latest tick gives the price with bid and ask; the daily bars give the day's change
    assert q.last == Decimal("107.3") and q.bid == Decimal("107.2") and q.ask == Decimal("107.4")
    assert q.change == Decimal("5.3") and q.high == Decimal("110")
    assert round(q.change_percent, 2) == Decimal("5.20")


@pytest.mark.django_db
def test_sync_brings_symbols_into_the_catalog(settings, client, placeholders):
    settings.MARKET_DATA = {**settings.MARKET_DATA, "DERIV_MARKETS": ["synthetic_index", "forex", "indices"]}
    adapter, _ = adapter_with()
    registry.register("deriv", lambda *a: adapter)
    try:
        result = sync_provider("deriv")
        assert result.created == 3 and result.skipped_markets == {"cryptocurrency"}
        v75 = Instrument.objects.get(id="deriv:R_75")
        assert v75.asset_class == "synthetic" and v75.exchange == "Deriv" and v75.status == "active"
        assert ProviderInstrument.objects.get(instrument=v75).provider_symbol == "R_75"

        # search finds it by name and shows where it comes from
        found = client.get("/api/instruments/search/?q=volatility").json()
        assert found[0]["id"] == "deriv:R_75" and found[0]["provider"] == "deriv"
        # the "unassigned:EURUSD" placeholder gives way to the real listing
        assert [i["id"] for i in client.get("/api/instruments/search/?q=eurusd").json()] == ["deriv:frxEURUSD"]
        assert [i["id"] for i in client.get("/api/instruments/search/?q=v&asset_class=synthetic").json()] == ["deriv:R_75"]

        # a symbol Deriv stops listing goes unavailable, and is not deleted
        ACTIVE_SYMBOLS_BACKUP = list(ACTIVE_SYMBOLS)
        ACTIVE_SYMBOLS[:] = ACTIVE_SYMBOLS[1:]
        try:
            again = sync_provider("deriv")
        finally:
            ACTIVE_SYMBOLS[:] = ACTIVE_SYMBOLS_BACKUP
        assert again.created == 0 and again.unavailable == 1
        assert Instrument.objects.get(id="deriv:R_75").status == "unavailable"
        assert not ProviderInstrument.objects.get(instrument_id="deriv:R_75").is_active
    finally:
        registry._overrides.pop("deriv", None)
        registry.clear_cache()


@pytest.mark.django_db
def test_deriv_provider_is_registered():
    provider = Provider.objects.get(code="deriv")
    assert provider.adapter == "deriv" and provider.is_enabled and "synthetic" in provider.asset_classes


def test_live_messages_become_bars_and_quotes():
    adapter = DerivAdapter()
    t0 = 1765281600
    sub = {"subscription": {"id": "abc"}}
    first = adapter._handle(
        {
            "msg_type": "candles",
            "echo_req": {"ticks_history": "R_75", "passthrough": {"symbol": "R_75"}},
            "candles": [{"epoch": t0, "open": 10, "high": 11, "low": 9, "close": 10.5}],
            **sub,
        }
    )
    assert isinstance(first[0], CandleEvent) and not first[0].candle.is_closed
    # no quote until the day's reference has arrived
    tick = {
        "msg_type": "ohlc",
        "ohlc": {"open_time": t0, "epoch": t0 + 5, "granularity": 60, "open": "10", "high": "12", "low": "9", "close": "11.5", "id": "abc"},
        **sub,
    }
    assert all(isinstance(e, CandleEvent) for e in adapter._handle(tick))
    adapter._handle(
        {
            "msg_type": "candles",
            "echo_req": {"ticks_history": "R_75", "passthrough": {"symbol": "R_75", "daily": 1}},
            "candles": [
                {"epoch": t0 - t0 % 86400 - 86400, "open": 9, "high": 11, "low": 8, "close": 10},
                {"epoch": t0 - t0 % 86400, "open": 10, "high": 12, "low": 9, "close": 11},
            ],
        }
    )
    events = adapter._handle(tick)
    quote = next(e for e in events if isinstance(e, QuoteEvent)).quote
    assert quote.last == Decimal("11.5") and quote.change == Decimal("1.5") and quote.change_percent == Decimal("15")

    # next minute: the previous bar is sent once more, closed
    nxt = {
        "msg_type": "ohlc",
        "ohlc": {
            "open_time": t0 + 60,
            "epoch": t0 + 61,
            "granularity": 60,
            "open": "11.5",
            "high": "11.6",
            "low": "11.4",
            "close": "11.6",
            "id": "abc",
        },
        **sub,
    }
    bars = [e for e in adapter._handle(nxt) if isinstance(e, CandleEvent)]
    assert bars[0].candle.time == t0 and bars[0].candle.is_closed and bars[0].candle.close == Decimal("11.5")
    assert bars[1].candle.time == t0 + 60 and not bars[1].candle.is_closed


@pytest.mark.django_db
def test_sync_command_carries_on_past_an_unreachable_provider():
    """Binance failing must not stop Deriv's symbols from being refreshed."""
    from io import StringIO

    from django.core.management import call_command
    from django.core.management.base import CommandError

    class Unreachable:
        def __init__(self, *a, **k):
            pass

        def list_instruments(self):
            raise ProviderError("Binance can't be reached right now.")

    adapter, _ = adapter_with()
    registry.register("binance", Unreachable)
    registry.register("deriv", lambda *a: adapter)
    registry.register("dukascopy", Unreachable)
    err = StringIO()
    try:
        with pytest.raises(CommandError, match="binance"):
            call_command("sync_symbols", stdout=StringIO(), stderr=err)
        assert Instrument.objects.filter(provider="deriv").exists()  # still synced
        assert "already in the catalog are kept" in err.getvalue()
    finally:
        for code in ("binance", "deriv", "dukascopy"):
            registry._overrides.pop(code, None)
        registry.clear_cache()
