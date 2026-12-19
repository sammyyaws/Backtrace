import json
from decimal import Decimal

import pytest

from apps.marketdata.providers import ctrader as mod
from apps.marketdata.providers.ctrader import CTraderAdapter, clean_symbol
from apps.marketdata.schemas import CandleEvent, QuoteEvent

DAY = 86400


class FakeClient:
    """Stands in for CTraderClient: one account, three symbols, hourly/minute bars every step."""

    calls: list = []

    def __init__(self, *a, **k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        pass

    def open(self):
        pass

    def close(self):
        pass

    def accounts(self, token):
        return [{"ctidTraderAccountId": 7, "isLive": False}]

    def authorize(self, account_id, token):
        pass

    def symbols(self, account_id):
        return [
            {"symbolId": 1, "symbolName": "EURUSD", "symbolCategoryId": 10, "description": "Euro vs US Dollar"},
            {"symbolId": 2, "symbolName": "US 500", "symbolCategoryId": 20},
            {"symbolId": 3, "symbolName": "AAPL.US", "symbolCategoryId": 30},
        ]

    def categories(self, account_id):
        return [
            {"id": 10, "assetClassId": 100, "name": "Majors"},
            {"id": 20, "assetClassId": 200, "name": "US"},
            {"id": 30, "assetClassId": 300, "name": "US"},
        ]

    def asset_classes(self, account_id):
        return [{"id": 100, "name": "Forex"}, {"id": 200, "name": "Indices"}, {"id": 300, "name": "Stocks"}]

    def symbol_details(self, account_id, ids):
        return [{"symbolId": i, "digits": 5 if i == 1 else 1} for i in ids]

    def trendbars(self, account_id, symbol_id, timeframe, start, end):
        FakeClient.calls.append((timeframe, start, end))
        step = mod.STEP[timeframe]
        first = start - start % step + (step if start % step else 0)
        bars = [{"time": t, "open": 1.1, "high": 1.2, "low": 1.0, "close": 1.15, "volume": 1} for t in range(first, end + 1, step)]
        return bars, False


@pytest.fixture
def adapter(monkeypatch, settings):
    settings.MARKET_DATA = {
        **settings.MARKET_DATA,
        "CTRADER_CLIENT_ID": "id",
        "CTRADER_CLIENT_SECRET": "s",
        "CTRADER_ACCESS_TOKEN": "t",
        "CTRADER_STOCKS": False,
    }
    monkeypatch.setattr(mod, "CTraderClient", FakeClient)
    monkeypatch.setattr(mod, "HISTORY_GAP", 0)
    FakeClient.calls = []
    return CTraderAdapter()


def test_catalog_maps_asset_classes_and_leaves_stocks_out(adapter):
    rows = {r["symbol"]: r for r in adapter.list_instruments()}
    assert set(rows) == {"EURUSD", "US500"}  # "US 500" cleaned; the stock left out
    assert rows["EURUSD"]["asset_class"] == "forex" and rows["EURUSD"]["price_precision"] == 5
    assert rows["US500"]["asset_class"] == "index" and rows["US500"]["tick_size"] == "0.1"
    assert clean_symbol("US 500") == "US500"


def test_history_from_a_start_stays_inside_one_window(adapter):
    start = 1_700_000_000 - 1_700_000_000 % 60
    bars = adapter.get_historical_data("EURUSD", "1m", start=start, end=start + 30 * DAY, limit=5000)
    tf, a, b = FakeClient.calls[-1]
    assert tf == "1m" and a == start and b - a <= mod.SPANS["1m"]
    assert bars[0].time == start and bars[0].close == Decimal("1.15000")
    assert adapter.request_span("1m") == mod.SPANS["1m"]


def test_newest_bars_go_back_window_by_window(adapter):
    end = 1_700_000_000 - 1_700_000_000 % 3600
    bars = adapter.get_historical_data("EURUSD", "1H", start=None, end=end, limit=5000)
    assert len(bars) == 5000 and bars[-1].time == end
    assert all(b - a <= mod.SPANS["1H"] for _, a, b in FakeClient.calls) and len(FakeClient.calls) == 2


def test_daily_bars_are_built_by_the_engine(adapter):
    assert "1D" not in CTraderAdapter.native and "4H" not in CTraderAdapter.native


def test_spot_events_become_quotes_and_minute_bars(adapter):
    adapter.list_instruments()
    adapter._live_symbols = {1: "EURUSD"}
    bar = {"period": "M1", "low": 108000, "deltaOpen": 10, "deltaHigh": 30, "deltaClose": 20, "utcTimestampInMinutes": 1000}
    ev = adapter._handle(
        {"payloadType": 2131, "payload": {"symbolId": 1, "bid": 108020, "ask": 108025, "trendbar": [bar], "timestamp": 60_000_000}}
    )
    candle = next(e for e in ev if isinstance(e, CandleEvent))
    quote = next(e for e in ev if isinstance(e, QuoteEvent)).quote
    assert candle.candle.time == 60_000 and candle.candle.close == Decimal("1.08020") and not candle.candle.is_closed
    assert quote.bid == Decimal("1.0802") and quote.ask == Decimal("1.08025")
    # Only the ask moves, then a new minute: the previous bar is closed.
    ev = adapter._handle(
        {"payloadType": 2131, "payload": {"symbolId": 1, "ask": 108030, "trendbar": [{**bar, "utcTimestampInMinutes": 1001}]}}
    )
    closed = [e for e in ev if isinstance(e, CandleEvent) and e.candle.is_closed]
    assert closed and closed[0].candle.time == 60_000
    assert next(e for e in ev if isinstance(e, QuoteEvent)).quote.bid == Decimal("1.0802")
    assert adapter._handle({"payloadType": 51}) == [] and json.dumps({}) == "{}"


@pytest.mark.django_db
def test_symbols_sync_and_daily_chart(adapter, client):
    from apps.instruments.models import Instrument
    from apps.marketdata.providers import registry
    from apps.marketdata.symbols import sync_provider

    registry.clear_cache()
    result = sync_provider("ctrader")
    assert result.created == 2
    assert Instrument.objects.filter(id="ctrader:US500").exists()
    data = client.get("/api/market-data/ctrader:EURUSD/candles/?timeframe=1D&limit=10").json()
    assert len(data["candles"]) >= 5 and all(c["time"] % DAY == 0 for c in data["candles"])
