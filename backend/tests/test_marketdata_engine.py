"""Data Engine: background history work, coverage, sessions, quality, credentials."""

from decimal import Decimal

import pytest

from apps.instruments.models import Instrument
from apps.marketdata import jobs, ranges, repository
from apps.marketdata.credentials import decrypt
from apps.marketdata.ingest import fetch_range
from apps.marketdata.models import BackfillJob, Candle, DataCoverage, DataQualityIssue, PreloadTarget, Provider, ProviderInstrument
from apps.marketdata.providers.base import Candle as Bar
from apps.marketdata.providers.registry import get_adapter
from apps.marketdata.sessions import closed_overlap, is_open
from apps.marketdata.timeframes import bucket_start, next_bucket, plan
from apps.marketdata.validation import outliers
from tests.marketdata_fakes import NOW, FakeAdapter, make_bar

pytestmark = pytest.mark.django_db
BTC = "binance:BTCUSDT"


def listing():
    return ProviderInstrument.objects.select_related("instrument", "provider").get(instrument_id=BTC, provider_id="binance")


# ---------------------------------------------------------------- pure helpers


def test_ranges():
    assert ranges.normalize([[5, 10], [0, 3], [3, 4], [9, 12]]) == [[0, 4], [5, 12]]
    assert ranges.missing(0, 20, [[2, 5], [8, 10]]) == [[0, 2], [5, 8], [10, 20]]
    assert ranges.covers([[0, 10]], 2, 8) and not ranges.covers([[0, 5]], 2, 8)
    assert ranges.remove([[0, 10]], 3, 5) == [[0, 3], [5, 10]]
    assert ranges.internal_gaps([[0, 2], [5, 8]]) == [[2, 5]]
    assert ranges.split(0, 10, 4) == [[6, 10], [2, 6], [0, 2]]


def test_timeframe_buckets_and_plans():
    assert bucket_start(NOW, "1W") % 86400 == 0 and (bucket_start(NOW, "1W") // 86400 + 3) % 7 == 0  # a Monday
    month = bucket_start(NOW, "1M")
    assert next_bucket(month, "1M") - month == 31 * 86400  # December
    assert plan("45m", {"1m", "15m"}) == ("15m", 3)
    assert plan("1W", {"1D", "1H"}) == ("1D", 7)
    assert plan("1s", {"1m"}) is None


def test_sessions_know_market_closures():
    saturday = NOW + 3 * 86400  # Wednesday + 3 days
    assert is_open("24x7", saturday)
    assert not is_open("24x5", saturday) and is_open("24x5", NOW)
    assert not is_open("exchange", saturday)
    # The whole forex weekend is closed; a weekday hour isn't.
    friday_late = bucket_start(NOW, "1D") + 2 * 86400 + 21 * 3600
    assert closed_overlap("24x5", friday_late, friday_late + 49 * 3600) == 49 * 3600
    assert closed_overlap("24x5", NOW, NOW + 3600) == 0


def test_outliers_are_flagged():
    bars = [Bar(0, Decimal(100), Decimal(101), Decimal(99), Decimal(100)), Bar(60, Decimal(100), Decimal(160), Decimal(99), Decimal(150))]
    assert [b.time for b in outliers(bars, 0.25)] == [60]


def test_credentials_are_encrypted_at_rest(db):
    p = Provider.objects.get(code="binance")
    p.credentials = {"api_key": "k", "api_secret": "s3cret"}
    p.save()
    raw = Provider.objects.filter(code="binance").values_list("credentials_encrypted", flat=True).get()
    assert "s3cret" not in raw and decrypt(raw)["api_secret"] == "s3cret"
    assert Provider.objects.get(code="binance").credentials == {"api_key": "k", "api_secret": "s3cret"}


def test_instruments_get_a_listing_for_their_provider(db):
    inst = Instrument.objects.create(
        id="binance:BNBUSDT", symbol="BNBUSD", provider_symbol="BNBUSDT", name="BNB", asset_class="crypto",
        exchange="Binance", provider="binance", tick_size="0.01", trading_session="24x7",
    )  # fmt: skip
    assert ProviderInstrument.objects.filter(instrument=inst, provider_id="binance", provider_symbol="BNBUSDT").exists()


# ---------------------------------------------------------------- ingestion


def test_fetch_range_pages_stores_and_marks_coverage(fake_binance):
    end = bucket_start(NOW, "1m")
    start = end - 2500 * 60
    result = fetch_range(listing(), get_adapter("binance"), "1m", start, end)
    assert result.fetched == 2500 and result.requests == 3
    cov = repository.get_coverage(BTC, "binance", "1m")
    assert cov.ranges == [[start, end]] and cov.candle_count == 2500 and cov.backfill_status == "idle"
    assert Candle.objects.filter(timeframe="1m").count() == 2500


def test_fetch_range_learns_where_provider_history_starts(fake_binance, monkeypatch):
    listed = bucket_start(NOW, "1H") - 100 * 3600
    original = FakeAdapter.get_historical_data

    def history_from_listing(self, symbol, timeframe, *, start, end, limit):
        return original(self, symbol, timeframe, start=max(start, listed), end=end, limit=limit)

    monkeypatch.setattr(FakeAdapter, "get_historical_data", history_from_listing)
    end = bucket_start(NOW, "1H")
    fetch_range(listing(), get_adapter("binance"), "1H", end - 400 * 3600, end)
    cov = repository.get_coverage(BTC, "binance", "1H")
    assert cov.earliest_available == listed
    # Preloading never asks for anything older again.
    PreloadTarget.objects.all().delete()
    PreloadTarget.objects.create(instrument_id=BTC, timeframe="1H", lookback_days=365)
    assert jobs.plan_preload() == 0


def test_windowed_provider_with_a_closed_market_is_fetched_window_by_window(fake_binance, monkeypatch):
    # Like Deriv: each request reaches `max_per_request` bars from its start, and a market closed half the
    # time sends back fewer bars than that. The short reply must not mark the rest of the range fetched.
    original = FakeAdapter.get_historical_data
    per = FakeAdapter.max_per_request

    def windowed(self, symbol, timeframe, *, start, end, limit):
        end = min(end, start + (limit - 1) * 60)
        bars = original(self, symbol, timeframe, start=start, end=end, limit=limit)
        return [b for b in bars if (b.time // 3600) % 2 == 0]  # open every other hour

    monkeypatch.setattr(FakeAdapter, "get_historical_data", windowed)
    monkeypatch.setattr(FakeAdapter, "request_span", lambda self, tf: per * 60, raising=False)
    end = bucket_start(NOW, "1H")
    start = end - 3 * per * 60
    result = fetch_range(listing(), get_adapter("binance"), "1m", start, end)
    assert result.requests == 3
    stored = list(Candle.objects.filter(timeframe="1m").values_list("time", flat=True))
    assert stored and max(stored) >= end - 2 * 3600 and min(stored) < start + 2 * 3600
    assert len(stored) == len({t for t in range(start, end, 60) if (t // 3600) % 2 == 0})
    assert repository.get_coverage(BTC, "binance", "1m").earliest_available is None


def test_windowed_provider_learns_where_history_starts_across_empty_windows(fake_binance, monkeypatch):
    original = FakeAdapter.get_historical_data
    per = FakeAdapter.max_per_request
    end = bucket_start(NOW, "1H")
    listed = end - 2 * per * 60

    def windowed(self, symbol, timeframe, *, start, end, limit):
        end = min(end, start + (limit - 1) * 60)
        return [b for b in original(self, symbol, timeframe, start=start, end=end, limit=limit) if b.time >= listed]

    monkeypatch.setattr(FakeAdapter, "get_historical_data", windowed)
    monkeypatch.setattr(FakeAdapter, "request_span", lambda self, tf: per * 60, raising=False)
    # Twelve empty windows (over a week) before the history starts.
    fetch_range(listing(), get_adapter("binance"), "1m", listed - 12 * per * 60, end)
    assert repository.get_coverage(BTC, "binance", "1m").earliest_available == listed


def test_invalid_bars_are_rejected_and_recorded(fake_binance, monkeypatch):
    original = FakeAdapter.get_historical_data

    def broken(self, symbol, timeframe, *, start, end, limit):
        bars = original(self, symbol, timeframe, start=start, end=end, limit=limit)
        bars[0] = Bar(bars[0].time, Decimal(10), Decimal(5), Decimal(1), Decimal(10))  # high below open
        return bars

    monkeypatch.setattr(FakeAdapter, "get_historical_data", broken)
    end = bucket_start(NOW, "1H")
    fetch_range(listing(), get_adapter("binance"), "1H", end - 10 * 3600, end)
    assert Candle.objects.filter(timeframe="1H").count() == 9
    issue = DataQualityIssue.objects.get(kind=DataQualityIssue.Kind.INVALID)
    assert "broken_ohlc" in issue.detail
    assert DataCoverage.objects.get(timeframe="1H").quality_status == "error"


# ---------------------------------------------------------------- preload, jobs


def test_preload_queues_missing_history_and_jobs_fill_it(fake_binance):
    PreloadTarget.objects.all().delete()
    PreloadTarget.objects.create(asset_class="crypto", timeframe="1D", lookback_days=30, priority=1)
    queued = jobs.plan_preload()
    assert queued == 3  # BTC, ETH, SOL
    assert jobs.plan_preload() == 0  # already queued: no duplicates
    assert jobs.run_due() == 3
    for cov in DataCoverage.objects.filter(timeframe="1D"):
        assert cov.first_time == bucket_start(NOW - 30 * 86400, "1D") and cov.last_time == bucket_start(NOW, "1D")
    assert jobs.plan_preload() == 0  # nothing missing


def test_grow_backwards_extends_history(fake_binance):
    PreloadTarget.objects.all().delete()
    PreloadTarget.objects.create(instrument_id=BTC, timeframe="1D", lookback_days=10, grow_backwards=True)
    jobs.plan_preload()
    jobs.run_due()
    first = repository.get_coverage(BTC, "binance", "1D").first_time
    assert jobs.plan_preload() == 1
    job = BackfillJob.objects.filter(reason=BackfillJob.Reason.EXTEND).get()
    assert job.end == first
    jobs.run_due()
    assert repository.get_coverage(BTC, "binance", "1D").first_time < first


def test_failing_jobs_retry_with_backoff_then_fail(fake_binance):
    job = jobs.enqueue(listing(), "1H", NOW - 86400, NOW, reason=BackfillJob.Reason.MANUAL)
    fake_binance.fail = True
    jobs.run_job(job.pk)
    job.refresh_from_db()
    assert job.status == "queued" and job.attempts == 1 and job.next_attempt_at.timestamp() > NOW
    BackfillJob.objects.filter(pk=job.pk).update(attempts=job.max_attempts - 1, next_attempt_at=job.created_at)
    jobs.run_job(job.pk)
    job.refresh_from_db()
    assert job.status == "failed" and "reached" in job.error


def test_a_job_runs_only_once_at_a_time(fake_binance):
    job = jobs.enqueue(listing(), "1H", NOW - 86400, NOW, reason=BackfillJob.Reason.MANUAL)
    assert jobs.claim(job.pk) is not None
    assert jobs.claim(job.pk) is None


# ---------------------------------------------------------------- gaps, roll-ups, retention


def test_gap_scan_queues_unfetched_holes_and_ignores_closures(fake_binance, placeholders):
    end = bucket_start(NOW, "1m")
    repository.update_coverage(BTC, "binance", "1m", add=[[end - 600, end - 300], [end - 120, end]])
    result = jobs.scan_gaps()
    assert result["queued"] == 1
    job = BackfillJob.objects.get(reason=BackfillJob.Reason.GAP)
    assert (job.start, job.end) == (end - 300, end - 120)

    # A forex weekend inside a covered range is not a gap.
    eur = Instrument.objects.get(id="unassigned:EURUSD")
    mock = Provider.objects.get(code="mock")
    mock.is_enabled = True
    mock.save()
    ProviderInstrument.objects.create(instrument=eur, provider=mock, provider_symbol="EURUSD")
    friday = bucket_start(NOW, "1D") + 2 * 86400 + 21 * 3600
    repository.update_coverage(eur.id, "mock", "1H", add=[[friday - 3600, friday], [friday + 49 * 3600, friday + 50 * 3600]])
    assert jobs.scan_gaps(DataCoverage.objects.get(instrument=eur))["queued"] == 0


def test_gap_scan_records_provider_holes_during_trading_hours(fake_binance):
    end = bucket_start(NOW, "1m")
    bars = [make_bar(t) for t in range(end - 600, end, 60) if not end - 400 <= t < end - 200]
    repository.upsert(BTC, "binance", "1m", bars)
    repository.update_coverage(BTC, "binance", "1m", add=[[end - 600, end]])
    assert jobs.scan_gaps()["holes"] == 1
    issue = DataQualityIssue.objects.get(kind=DataQualityIssue.Kind.MISSING)
    assert issue.time == end - 360  # first missing bar (after the one at end - 420)


def test_roll_up_builds_larger_bars_from_stored_minutes(fake_binance):
    hour = bucket_start(NOW, "1H")
    fetch_range(listing(), get_adapter("binance"), "1m", hour - 2 * 3600, hour)
    assert jobs.roll_up(listing()) > 0
    rows = repository.load(BTC, "binance", "1H", hour - 2 * 3600, hour)
    assert [r.time for r in rows] == [hour - 2 * 3600, hour - 3600]
    minutes = repository.load(BTC, "binance", "1m", hour - 3600, hour - 1)
    assert rows[1].open == minutes[0].open and rows[1].close == minutes[-1].close
    assert rows[1].high == max(m.high for m in minutes) and rows[1].volume == 60
    assert Candle.objects.filter(timeframe="1H", source="rollup").count() == 2
    assert jobs.roll_up(listing()) == 0  # already built


def test_retention_only_deletes_what_a_rule_says(fake_binance, settings):
    end = bucket_start(NOW, "1m")
    fetch_range(listing(), get_adapter("binance"), "1m", end - 3 * 86400, end - 2 * 86400)
    fetch_range(listing(), get_adapter("binance"), "1D", NOW - 400 * 86400, NOW)
    assert jobs.apply_retention() == 0  # nothing is old enough to matter without a rule
    settings.MARKET_DATA = {**settings.MARKET_DATA, "RETENTION_DAYS": {"1m": 1}}
    assert jobs.apply_retention() == 1440
    assert repository.get_coverage(BTC, "binance", "1m").ranges == []
    assert Candle.objects.filter(timeframe="1D").count() > 300  # daily history kept
