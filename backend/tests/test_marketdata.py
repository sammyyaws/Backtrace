"""Data Engine: REST API and the repository-first read path."""

import time
from decimal import Decimal

import pytest
from django.core.cache import cache

from apps.marketdata import jobs
from apps.marketdata.models import BackfillJob, Candle, DataCoverage, Provider, ProviderInstrument
from apps.marketdata.providers.base import Candle as Bar
from apps.marketdata.repository import load, upsert
from apps.marketdata.service import aggregate
from apps.marketdata.timeframes import bucket_start
from apps.marketdata.validation import clean
from tests.marketdata_fakes import NOW, make_bar, quote, value

pytestmark = pytest.mark.django_db

URL = "/api/market-data/binance:BTCUSDT/candles/"


def history_calls(fake):
    """Provider requests other than the one-bar 'forming bar' lookups."""
    return [c for c in fake.calls if c[4] != 1]


def test_first_request_stores_history_then_serves_it_from_the_repository(client, fake_binance):
    data = client.get(URL + "?timeframe=1H&limit=3").json()
    assert data["instrument"] == "binance:BTCUSDT" and data["provider"] == "binance"
    assert data["simulated"] is False and data["partial"] is False and data["source"] == "repository"
    times = [c["time"] for c in data["candles"]]
    assert times == [bucket_start(NOW, "1H") - 7200, bucket_start(NOW, "1H") - 3600, bucket_start(NOW, "1H")]
    first = data["candles"][0]
    v = float(value(first["time"]))
    assert first == {"time": first["time"], "open": v, "high": v + 2, "low": v - 1, "close": v + 1, "volume": 1.0}

    # Closed bars were stored and their range recorded; the forming bar is stored as not closed.
    assert Candle.objects.filter(instrument_id="binance:BTCUSDT", timeframe="1H", is_closed=True).count() >= 2
    cov = DataCoverage.objects.get(instrument_id="binance:BTCUSDT", timeframe="1H", provider_id="binance")
    assert cov.last_time == bucket_start(NOW, "1H")

    cache.clear()
    fake_binance.calls = []
    again = client.get(URL + "?timeframe=1H&limit=3").json()
    assert again["candles"] == data["candles"]
    assert history_calls(fake_binance) == []  # history came from the repository


def test_spec_style_candles_endpoint_and_latest(client, fake_binance):
    a = client.get("/api/market-data/candles/?instrument=binance:BTCUSDT&timeframe=15m&limit=5").json()
    b = client.get("/api/market-data/BTCUSD/candles/?timeframe=15m&limit=5").json()
    assert a["candles"] == b["candles"] and len(a["candles"]) == 5
    latest = client.get("/api/market-data/candles/latest/?instrument=binance:BTCUSDT&timeframe=15m").json()
    assert latest["candle"]["time"] == bucket_start(NOW, "15m")
    assert client.get("/api/market-data/candles/?timeframe=1H").status_code == 400


def test_before_and_after_page_through_history(client, fake_binance):
    hour = bucket_start(NOW, "1H")
    older = client.get(URL + f"?timeframe=1H&limit=2&before={hour - 3600}").json()["candles"]
    assert [c["time"] for c in older] == [hour - 3 * 3600, hour - 2 * 3600]
    newer = client.get(URL + f"?timeframe=1H&limit=2&after={hour - 3 * 3600}").json()["candles"]
    assert [c["time"] for c in newer] == [hour - 2 * 3600, hour - 3600]


def test_derived_timeframe_is_built_from_a_stored_smaller_one(client, fake_binance):
    data = client.get(URL + "?timeframe=45m&limit=2").json()
    assert all(call[1] == "15m" for call in fake_binance.calls)
    bar = data["candles"][0]
    assert bar["time"] % 2700 == 0
    parts = [make_bar(bar["time"] + i * 900, "15m") for i in range(3)]
    assert bar["open"] == float(parts[0].open) and bar["close"] == float(parts[-1].close)
    assert bar["high"] == float(max(p.high for p in parts)) and bar["volume"] == 3.0


def test_second_timeframes_are_read_through_not_stored(client, fake_binance):
    data = client.get(URL + "?timeframe=5s&limit=4").json()
    assert data["source"] == "provider" and len(data["candles"]) == 4
    assert fake_binance.calls[0][1] == "1s"
    assert not Candle.objects.filter(timeframe__in=["1s", "5s"]).exists()


def test_second_charts_fetch_enough_1s_bars_across_several_requests(client, fake_binance):
    data = client.get(URL + "?timeframe=30s&limit=500").json()
    windows = sorted((c[2], c[3]) for c in fake_binance.calls if c[1] == "1s")
    assert len(windows) == 16  # 500 × 30 + 30 = 15,030 one-second bars, 1000 per request
    assert all(b - a <= 999 for a, b in windows)
    assert all(nxt[0] == prev[1] + 1 for prev, nxt in zip(windows, windows[1:], strict=False))  # no gaps, no overlap
    candles = data["candles"]
    assert len(candles) == 500 and candles[-1]["time"] == bucket_start(NOW, "30s")
    assert [b["time"] - a["time"] for a, b in zip(candles, candles[1:], strict=False)] == [30] * 499


def test_second_charts_stop_at_the_page_cap(client, fake_binance, settings):
    settings.MARKET_DATA = {**settings.MARKET_DATA, "PASSTHROUGH_MAX_PAGES": 3}
    data = client.get(URL + "?timeframe=30s&limit=1000").json()
    assert len([c for c in fake_binance.calls if c[1] == "1s"]) == 3
    assert len(data["candles"]) == 100  # the newest 3000 seconds


def test_responses_are_cached(client, fake_binance):
    for _ in range(3):
        client.get(URL + "?timeframe=1H&limit=5")
    calls = len(fake_binance.calls)
    client.get(URL + "?timeframe=1H&limit=5")
    assert len(fake_binance.calls) == calls


def test_errors(client, fake_binance, placeholders):
    assert client.get("/api/market-data/nope:X/candles/?timeframe=1H").status_code == 404
    unavailable = client.get("/api/market-data/unassigned:EURUSD/candles/?timeframe=1H")
    assert unavailable.status_code == 404 and "isn't available" in unavailable.json()["detail"]
    bad = client.get(URL + "?timeframe=7m&start=10&end=5")
    assert bad.status_code == 400 and "timeframe" in bad.json()


def test_limit_is_capped(client, fake_binance):
    data = client.get(URL + "?timeframe=1m&limit=99999").json()
    assert len(data["candles"]) == 5000  # MARKET_DATA_MAX_CANDLES


def test_provider_failure_becomes_a_clear_error(client, fake_binance):
    fake_binance.fail = True
    response = client.get(URL + "?timeframe=1H")
    assert response.status_code == 502 and response.json() == {"detail": "Binance can't be reached right now."}


def test_stored_bars_survive_a_provider_outage(client, fake_binance):
    client.get(URL + "?timeframe=1H&limit=10")
    cache.clear()
    fake_binance.fail = True
    data = client.get(URL + "?timeframe=1H&limit=10").json()
    assert len(data["candles"]) >= 9  # stored history still served; only the forming bar is missing


def test_large_missing_range_returns_partially_and_queues_a_backfill(client, fake_binance, settings):
    settings.MARKET_DATA = {**settings.MARKET_DATA, "SYNC_FETCH_MAX_BARS": 100}
    data = client.get(URL + "?timeframe=1m&limit=1000").json()
    assert data["partial"] is True and data["backfill"] is not None
    assert len(data["candles"]) == 101  # the newest part, fetched now (100 closed + forming)
    job = BackfillJob.objects.get(pk=data["backfill"])
    assert job.reason == BackfillJob.Reason.READ_THROUGH and job.status == BackfillJob.Status.QUEUED

    assert jobs.run_due() >= 1
    job.refresh_from_db()
    assert job.status == BackfillJob.Status.DONE and job.stored_count > 0
    cache.clear()
    full = client.get(URL + "?timeframe=1m&limit=1000").json()
    assert full["partial"] is False and len(full["candles"]) == 1000


def test_large_read_from_a_start_date_fetches_the_oldest_part_first(client, fake_binance, settings):
    # Replay and backtesting read forward from a date: the bars at that date must come first.
    settings.MARKET_DATA = {**settings.MARKET_DATA, "SYNC_FETCH_MAX_BARS": 100}
    start = (int(time.time()) // 60 - 5000) * 60
    data = client.get(URL + f"?timeframe=1m&limit=1000&start={start}").json()
    assert data["partial"] is True
    assert data["candles"][0]["time"] == start and len(data["candles"]) == 100


def test_provider_without_storage_rights_is_read_through(client, fake_binance):
    Provider.objects.filter(code="binance").update(allow_storage=False)
    data = client.get(URL + "?timeframe=1H&limit=5").json()
    assert data["source"] == "provider" and len(data["candles"]) == 5
    assert not Candle.objects.exists() and not DataCoverage.objects.exists()


def test_hidden_provider_is_only_visible_to_staff(client, staff_client, fake_binance):
    Provider.objects.filter(code="binance").update(allow_public_display=False)
    assert client.get(URL + "?timeframe=1H").status_code == 404
    assert staff_client.get(URL + "?timeframe=1H").status_code == 200


def test_failover_to_the_next_provider_for_history(client, fake_binance):
    from apps.marketdata.providers import registry
    from tests.marketdata_fakes import FakeAdapter

    backup = Provider.objects.create(code="backup", name="Backup", adapter="mock", priority=50)
    registry.register("backup", FakeAdapter)
    ProviderInstrument.objects.create(instrument_id="binance:BTCUSDT", provider=backup, provider_symbol="BTC-USD", priority=50)
    Provider.objects.filter(code="binance").update(status=Provider.Status.DOWN)
    data = client.get(URL + "?timeframe=1H&limit=3").json()
    assert data["provider"] == "backup"
    assert {c[0] for c in fake_binance.calls} == {"BTC-USD"}
    # Explicitly asking for a provider still works while it's marked down.
    assert client.get(URL + "?timeframe=1H&limit=3&provider=binance").json()["provider"] == "binance"


# ---------------------------------------------------------------- repository rules


def test_closed_bars_are_never_overwritten_by_forming_ones(fake_binance):
    t = bucket_start(NOW, "1m") - 60
    upsert("binance:BTCUSDT", "binance", "1m", [make_bar(t)])
    forming = Bar(t, Decimal(1), Decimal(1), Decimal(1), Decimal(1), Decimal(1), False)
    result = upsert("binance:BTCUSDT", "binance", "1m", [forming])
    assert result.written == 0
    assert load("binance:BTCUSDT", "binance", "1m", t, t)[0].close == make_bar(t).close
    corrected = Bar(t, Decimal(5), Decimal(9), Decimal(4), Decimal(8), Decimal(2), True)
    assert upsert("binance:BTCUSDT", "binance", "1m", [corrected]).updated == 1
    assert load("binance:BTCUSDT", "binance", "1m", t, t)[0].close == Decimal(8)
    assert upsert("binance:BTCUSDT", "binance", "1m", [corrected]).written == 0  # identical: skipped


def test_clean_drops_bad_bars_and_duplicates():
    bars = [
        Bar(120, 1, 2, 0.5, 1.5),
        Bar(60, 1, 2, 0.5, 1.5),
        Bar(60, 1, 3, 0.5, 2),  # duplicate time: the later one wins
        Bar(180, 1, 0.9, 0.5, 1),  # high below open
        Bar(240, float("nan"), 1, 1, 1),
        Bar(300, 0, 1, 0, 1),  # zero price
    ]
    out = clean(bars)
    assert [(c.time, c.high) for c in out] == [(60, Decimal(3)), (120, Decimal(2))]
    assert isinstance(out[0].open, Decimal)


def test_aggregate_aligns_to_utc_boundaries():
    bars = [make_bar(t) for t in (3600, 5400, 7200)]
    assert [c.time for c in aggregate(bars, 7200)] == [0, 7200]
    monday = 4 * 86400 + 7 * 86400 * 2900  # a Monday
    days = [make_bar(monday - 86400), make_bar(monday), make_bar(monday + 6 * 86400)]
    assert [c.time for c in aggregate(days, "1W")] == [monday - 7 * 86400, monday]


# ---------------------------------------------------------------- quotes, reference, availability


def test_quotes_from_provider_and_from_the_live_feed(client, fake_binance, placeholders):
    from asgiref.sync import async_to_sync

    from apps.marketdata.live import state

    fake_binance.quotes = {"BTCUSDT": quote("BTCUSDT", "65000"), "ETHUSDT": quote("ETHUSDT", "3000")}
    data = client.get("/api/market-data/quotes/?instruments=binance:BTCUSDT,binance:ETHUSDT,unassigned:EURUSD").json()["quotes"]
    assert set(data) == {"binance:BTCUSDT", "binance:ETHUSDT"}
    btc = data["binance:BTCUSDT"]
    assert btc["last"] == 65000 and btc["bid"] == 64999 and btc["ask"] == 65001 and btc["mid"] == 65000 and btc["spread"] == 2
    assert btc["marketType"] == "crypto" and btc["provider"] == "binance"

    live = quote("BTCUSDT", "70000")
    from dataclasses import replace

    async_to_sync(state.store_quote)(replace(live, instrument_id="binance:BTCUSDT", ingested_at=NOW))
    one = client.get("/api/market-data/quotes/binance:BTCUSDT/").json()
    assert one["last"] == 70000
    assert client.get("/api/market-data/quotes/unassigned:EURUSD/").status_code == 404


def test_timeframes_and_providers(client, fake_binance):
    tfs = {t["id"]: t for t in client.get("/api/market-data/timeframes/").json()["timeframes"]}
    assert tfs["1H"]["stored"] and tfs["45m"]["builtFrom"] == "15m" and not tfs["1s"]["stored"]
    providers = client.get("/api/market-data/providers/").json()["providers"]
    assert [p["code"] for p in providers] == ["binance", "ctrader", "deriv", "dukascopy"]  # mock is disabled
    assert "credentials" not in str(providers).lower()
    status = client.get("/api/market-data/providers/status/").json()
    assert status["workerRunning"] is False and status["providers"][0]["code"] == "binance"


def test_availability(client, fake_binance, placeholders):
    before = client.get("/api/market-data/availability/binance:BTCUSDT/").json()
    assert before["historical"] == "on_demand" and before["live"] is True and "45m" in before["timeframes"]
    client.get(URL + "?timeframe=1H&limit=10")
    after = client.get("/api/market-data/availability/binance:BTCUSDT/").json()
    assert after["historical"] == "stored" and after["coverage"]["1H"][0]["candles"] >= 9
    pending = client.get("/api/market-data/availability/unassigned:EURUSD/").json()
    assert pending["historical"] == "none" and pending["live"] is False
    everything = client.get("/api/market-data/availability/?asset_class=crypto").json()["instruments"]
    assert len(everything) == 3


# ---------------------------------------------------------------- staff endpoints


@pytest.mark.parametrize("path", ["feeds/status/", "coverage/", "backfills/", "quality/", "storage/"])
def test_staff_endpoints_are_protected(client, auth_client, staff_client, fake_binance, path):
    assert client.get(f"/api/market-data/{path}").status_code in (401, 403)
    assert auth_client.get(f"/api/market-data/{path}").status_code == 403
    assert staff_client.get(f"/api/market-data/{path}").status_code == 200


def test_staff_can_queue_and_inspect_backfills(staff_client, fake_binance):
    from apps.core.csrf import enforce_csrf  # noqa: F401 - the client below sends the token

    staff_client.get("/api/auth/csrf/")
    token = staff_client.cookies["csrftoken"].value
    response = staff_client.post(
        "/api/market-data/backfills/",
        {"instrument": "binance:BTCUSDT", "timeframe": "1H", "days": 3},
        format="json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert response.status_code == 201, response.content
    assert response.json()["job"]["reason"] == "manual"
    jobs.run_due()
    listing = staff_client.get("/api/market-data/backfills/").json()
    assert listing["counts"] == {"done": 1}
    coverage = staff_client.get("/api/market-data/coverage/?instrument=binance:BTCUSDT").json()["coverage"]
    assert coverage[0]["timeframe"] == "1H" and coverage[0]["candles"] == 73  # 72 closed + the forming hour
