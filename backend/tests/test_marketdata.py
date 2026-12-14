import pytest

from apps.marketdata.providers.base import Candle, MarketDataProvider, ProviderError
from apps.marketdata.providers.registry import register
from apps.marketdata.service import aggregate, clean

pytestmark = pytest.mark.django_db


class FakeProvider(MarketDataProvider):
    id = "binance"
    native = {"1m": "1m", "15m": "15m", "1H": "1h", "1s": "1s"}
    calls: list = []

    def fetch(self, symbol, interval, *, start, end, limit):
        FakeProvider.calls.append((symbol, interval, limit))
        step = {"1m": 60, "15m": 900, "1h": 3600, "1s": 1}[interval]
        return [Candle(t * step, 10 + t, 12 + t, 9 + t, 11 + t, 1.0) for t in range(limit)]


@pytest.fixture(autouse=True)
def fake_provider():
    FakeProvider.calls = []
    register("binance", FakeProvider)
    yield
    from apps.marketdata.providers.binance import BinanceProvider

    register("binance", BinanceProvider)


def test_native_timeframe(client):
    data = client.get("/api/market-data/binance:BTCUSDT/candles/?timeframe=1H&limit=3").json()
    assert data["instrument"] == "binance:BTCUSDT" and len(data["candles"]) == 3
    assert data["candles"][0] == {"time": 0, "open": 10.0, "high": 12.0, "low": 9.0, "close": 11.0, "volume": 1.0}
    assert FakeProvider.calls == [("BTCUSDT", "1h", 3)]


def test_derived_timeframe_is_built_from_a_smaller_one(client):
    data = client.get("/api/market-data/BTCUSD/candles/?timeframe=45m&limit=2").json()
    assert FakeProvider.calls[0][1] == "15m"
    # Newest 2 bars are returned. The 45m bar at 2700s merges the 15m bars at t=3,4,5.
    bar = data["candles"][0]
    assert bar == {"time": 2700, "open": 13.0, "high": 17.0, "low": 12.0, "close": 16.0, "volume": 3.0}


def test_responses_are_cached(client):
    for _ in range(3):
        client.get("/api/market-data/binance:BTCUSDT/candles/?timeframe=1H&limit=5")
    assert len(FakeProvider.calls) == 1


def test_errors(client):
    assert client.get("/api/market-data/nope:X/candles/?timeframe=1H").status_code == 404
    unavailable = client.get("/api/market-data/unassigned:EURUSD/candles/?timeframe=1H")
    assert unavailable.status_code == 404 and "isn't available" in unavailable.json()["detail"]
    bad = client.get("/api/market-data/binance:BTCUSDT/candles/?timeframe=7m&start=10&end=5")
    assert bad.status_code == 400 and "timeframe" in bad.json()


def test_limit_is_capped(client):
    data = client.get("/api/market-data/binance:BTCUSDT/candles/?timeframe=1m&limit=99999").json()
    assert len(data["candles"]) == 1000


def test_provider_failure_becomes_a_clear_error(client):
    class Down(FakeProvider):
        def fetch(self, *a, **k):
            raise ProviderError("Binance can't be reached right now.")

    register("binance", Down)
    response = client.get("/api/market-data/binance:BTCUSDT/candles/?timeframe=1H")
    assert response.status_code == 502 and response.json() == {"detail": "Binance can't be reached right now."}


def test_clean_drops_bad_bars_and_duplicates():
    bars = [
        Candle(120, 1, 2, 0.5, 1.5),
        Candle(60, 1, 2, 0.5, 1.5),
        Candle(60, 1, 3, 0.5, 2),  # duplicate time: the later one wins
        Candle(180, 1, 0.9, 0.5, 1),  # high below open
        Candle(240, float("nan"), 1, 1, 1),
    ]
    assert [(c.time, c.high) for c in clean(bars)] == [(60, 3), (120, 2)]


def test_aggregate_aligns_to_the_epoch():
    bars = [Candle(t, 1, 2, 0.5, 1, 1) for t in (3600, 5400, 7200)]
    assert [c.time for c in aggregate(bars, 7200)] == [0, 7200]
