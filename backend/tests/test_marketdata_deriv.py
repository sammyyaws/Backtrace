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
        adapter.get_historical_data("R_75", "1s", start=None, end=None, limit=3)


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
    assert q.last == Decimal("107.1") and q.change == Decimal("5.1") and q.high == Decimal("110")
    assert round(q.change_percent, 2) == Decimal("5.00")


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
