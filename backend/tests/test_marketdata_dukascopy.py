"""Dukascopy historical adapter, against a fake datafeed."""

import lzma
import struct
from datetime import UTC, datetime
from decimal import Decimal

import httpx
import pytest

from apps.instruments.models import Instrument
from apps.marketdata.models import Provider
from apps.marketdata.providers import registry
from apps.marketdata.providers.base import ProviderError
from apps.marketdata.providers.dukascopy import DukascopyAdapter, parse_bi5, roll_up
from apps.marketdata.symbols import sync_provider

ROOT = "https://datafeed.example/datafeed"


def bi5(rows) -> bytes:
    """rows: (seconds from file start, open, close, low, high, volume) in points."""
    raw = b"".join(struct.pack(">5if", *r) for r in rows)
    return lzma.compress(raw, format=lzma.FORMAT_ALONE)


def ts(*args) -> int:
    return int(datetime(*args, tzinfo=UTC).timestamp())


def adapter_for(files: dict[str, bytes], seen: list[str] | None = None) -> DukascopyAdapter:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if seen is not None:
            seen.append(url)
        if url in files:
            return httpx.Response(200, content=files[url])
        return httpx.Response(404)

    adapter = DukascopyAdapter(client=httpx.Client(transport=httpx.MockTransport(handler)))
    adapter.root = ROOT
    return adapter


def test_records_are_open_close_low_high_in_points():
    raw = bi5([(0, 110_150, 110_200, 110_100, 110_250, 12.5), (60, 110_200, 110_200, 110_200, 110_200, 0.0)])
    bars = parse_bi5(raw, ts(2024, 3, 4), 100_000, 60)
    assert len(bars) == 1  # the second bar has no volume: market closed
    b = bars[0]
    assert (b.time, b.open, b.high, b.low, b.close) == (
        ts(2024, 3, 4),
        Decimal("1.1015"),
        Decimal("1.1025"),
        Decimal("1.101"),
        Decimal("1.102"),
    )
    assert b.volume == Decimal("12.5")
    assert parse_bi5(b"", 0, 100_000, 60) == []  # an empty file (weekend)


def test_minute_bars_come_from_day_files(monkeypatch):
    monkeypatch.setattr("apps.marketdata.providers.dukascopy.time.time", lambda: ts(2024, 3, 10))
    seen: list[str] = []
    files = {
        # months are 00-11 in the datafeed: March is 02
        f"{ROOT}/EURUSD/2024/02/04/BID_candles_min_1.bi5": bi5([(0, 110_000, 110_010, 109_990, 110_020, 1.0)]),
        f"{ROOT}/EURUSD/2024/02/05/BID_candles_min_1.bi5": bi5([(120, 110_010, 110_030, 110_000, 110_040, 2.0)]),
    }
    adapter = adapter_for(files, seen)
    bars = adapter.get_historical_data("EURUSD", "1m", start=ts(2024, 3, 4), end=ts(2024, 3, 5, 23, 59), limit=100)
    assert [b.time for b in bars] == [ts(2024, 3, 4), ts(2024, 3, 5, 0, 2)]
    assert seen == list(files)


def test_jpy_and_index_scales():
    assert parse_bi5(bi5([(0, 150_123, 150_200, 150_000, 150_300, 1.0)]), 0, 1_000, 60)[0].open == Decimal("150.123")
    assert parse_bi5(bi5([(0, 5_123_450, 5_124_000, 5_120_000, 5_125_000, 1.0)]), 0, 1_000, 60)[0].close == Decimal("5124")


def test_the_current_month_is_built_from_its_days(monkeypatch):
    now = ts(2024, 3, 3, 12)
    monkeypatch.setattr("apps.marketdata.providers.dukascopy.time.time", lambda: now)
    files = {
        f"{ROOT}/USA500IDXUSD/2024/01/BID_candles_hour_1.bi5": bi5([(0, 5_000_000, 5_010_000, 4_990_000, 5_020_000, 3.0)]),  # Feb
        # March has no hour file yet; its finished days do
        f"{ROOT}/USA500IDXUSD/2024/02/01/BID_candles_min_1.bi5": bi5(
            [(0, 5_100_000, 5_101_000, 5_099_000, 5_102_000, 1.0), (60, 5_101_000, 5_105_000, 5_100_000, 5_106_000, 1.0)]
        ),
        f"{ROOT}/USA500IDXUSD/2024/02/02/BID_candles_min_1.bi5": bi5([(3600, 5_200_000, 5_201_000, 5_199_000, 5_202_000, 1.0)]),
    }
    adapter = adapter_for(files)
    bars = adapter.get_historical_data("USA500IDXUSD", "1H", start=ts(2024, 2, 1), end=now, limit=100)
    assert [b.time for b in bars] == [ts(2024, 2, 1), ts(2024, 3, 1), ts(2024, 3, 2, 1)]
    march_first = bars[1]  # two minutes rolled into one hour
    assert (march_first.open, march_first.high, march_first.low, march_first.close) == (5100, 5106, 5099, 5105)
    assert adapter.coverage_until(now) == ts(2024, 3, 3)  # today is published tomorrow


def test_roll_up_keeps_first_open_and_last_close():
    from apps.marketdata.schemas import Candle

    d = Decimal
    minutes = [Candle(0, d(1), d(3), d(1), d(2), d(1), True), Candle(60, d(2), d(5), d(0), d(4), d(2), True)]
    (hour,) = roll_up(minutes, 3600)
    assert (hour.open, hour.high, hour.low, hour.close, hour.volume) == (1, 5, 0, 4, 3)


def test_unknown_symbol_and_timeframe():
    adapter = adapter_for({})
    with pytest.raises(ProviderError):
        adapter.get_historical_data("NOPE", "1m", start=None, end=None, limit=10)
    with pytest.raises(ProviderError):
        adapter.get_historical_data("EURUSD", "5m", start=None, end=None, limit=10)  # built from 1m by the engine


@pytest.mark.django_db
def test_provider_and_catalog():
    provider = Provider.objects.get(code="dukascopy")
    assert provider.supports_historical and not provider.supports_live
    result = sync_provider("dukascopy")
    assert result.created >= 20
    us500 = Instrument.objects.get(id="dukascopy:USA500IDXUSD")
    assert us500.symbol == "US500" and us500.asset_class == "index" and us500.exchange == "Dukascopy"
    assert Instrument.objects.get(id="dukascopy:EURUSD").price_precision == 5
    registry.clear_cache()


@pytest.mark.django_db
def test_today_is_not_recorded_as_fetched(monkeypatch):
    """Today's minutes are published tomorrow: the range up to today is covered, today isn't."""
    from apps.marketdata import ingest, repository
    from apps.marketdata.models import ProviderInstrument

    now = ts(2024, 3, 3, 12)
    monkeypatch.setattr("apps.marketdata.providers.dukascopy.time.time", lambda: now)
    sync_provider("dukascopy")
    listing = ProviderInstrument.objects.select_related("instrument", "provider").get(instrument_id="dukascopy:EURUSD")
    files = {f"{ROOT}/EURUSD/2024/02/02/BID_candles_min_1.bi5": bi5([(0, 110_000, 110_010, 109_990, 110_020, 1.0)])}
    ingest.fetch_range(listing, adapter_for(files), "1m", ts(2024, 3, 2), now, now=now, wait=True)
    coverage = repository.get_coverage("dukascopy:EURUSD", "dukascopy", "1m")
    assert coverage.ranges == [[ts(2024, 3, 2), ts(2024, 3, 3)]]


@pytest.mark.django_db
def test_dukascopy_candles_need_a_signed_in_account(client, monkeypatch):
    sync_provider("dukascopy")
    monkeypatch.setattr("apps.marketdata.providers.dukascopy.time.time", lambda: ts(2024, 3, 10))
    registry.register("dukascopy", lambda *a: adapter_for({}))
    try:
        res = client.get("/api/market-data/dukascopy:EURUSD/candles/?timeframe=1H")
        assert res.status_code == 401 and "backtesting" in res.json()["detail"]

        from django.contrib.auth import get_user_model

        user = get_user_model().objects.create_user(email="t@example.com", password="pw-123456789")
        client.force_authenticate(user)
        assert client.get("/api/market-data/dukascopy:EURUSD/candles/?timeframe=1H").status_code == 200
    finally:
        registry._overrides.pop("dukascopy", None)
        registry.clear_cache()
