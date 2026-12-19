"""SaysNews Phase 2: the FRED adapter (against recorded-shape responses), schedules, backfill and tasks."""

from datetime import UTC, date, datetime
from decimal import Decimal

import httpx
import pytest
from django.core.management import call_command

from apps.saysnews import pipeline, tasks
from apps.saysnews.adapters import fred, registry
from apps.saysnews.models import CollectionLog, EconomicEvent, RawPayload, Release, ReleaseRevision, Source

# Observations by real-time period (output_type=1), shaped like FRED's JSON: values are strings, "." is missing.
CPI_OBS = [
    {"realtime_start": "2026-11-12", "realtime_end": "2026-12-09", "date": "2026-10-01", "value": "0.2"},
    {"realtime_start": "2026-12-10", "realtime_end": "9999-12-31", "date": "2026-10-01", "value": "0.1"},
    {"realtime_start": "2026-12-10", "realtime_end": "9999-12-31", "date": "2026-11-01", "value": "0.3"},
]
NFP_OBS = [
    {"realtime_start": "2026-12-04", "realtime_end": "9999-12-31", "date": "2026-11-01", "value": "227"},
    {"realtime_start": "2026-12-04", "realtime_end": "9999-12-31", "date": "2026-12-01", "value": "."},
]
CLAIMS_OBS = [{"realtime_start": "2026-12-10", "realtime_end": "9999-12-31", "date": "2026-12-05", "value": "224000"}]
SERIES_RELEASE = {"CPIAUCSL": 10, "CPILFESL": 10, "PAYEMS": 50, "UNRATE": 50, "ICSA": 180, "A191RL1Q225SBEA": 53}
RELEASE_DATES = {
    10: ["2026-12-10", "2027-01-13", "2027-02-11"],
    50: ["2026-12-04", "2027-01-08"],
    180: ["2026-12-17", "2026-12-24"],
    53: ["2027-01-29", "2027-02-26", "2027-03-26", "2027-04-29"],
}


class FakeFred:
    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/fred/")
        params = dict(request.url.params)
        self.calls.append((path, params))
        if self.status != 200:
            return httpx.Response(
                self.status, json={"error_code": self.status, "error_message": "Bad Request.  The series does not exist."}
            )
        if path == "series/observations":
            data = {"CPIAUCSL": CPI_OBS, "PAYEMS": NFP_OBS, "ICSA": CLAIMS_OBS}.get(params["series_id"])
            if data is None:
                return httpx.Response(400, json={"error_code": 400, "error_message": "Bad Request.  The series does not exist."})
            return httpx.Response(200, json={"units": params["units"], "output_type": 1, "observations": data})
        if path == "series/release":
            if params["series_id"] not in SERIES_RELEASE:
                return httpx.Response(400, json={"error_code": 400, "error_message": "Bad Request.  The series does not exist."})
            return httpx.Response(200, json={"releases": [{"id": SERIES_RELEASE[params["series_id"]], "name": "x"}]})
        if path == "release/dates":
            rid = int(params["release_id"])
            return httpx.Response(200, json={"release_dates": [{"release_id": rid, "date": d} for d in RELEASE_DATES.get(rid, [])]})
        return httpx.Response(404, json={"error_message": "unknown"})


@pytest.fixture
def fake_fred(monkeypatch):
    server = FakeFred()
    original = fred.FredAdapter.__init__

    def init(self, config, client=None):
        original(self, config, client=httpx.Client(transport=httpx.MockTransport(server)))
        self.min_interval = 0  # no pacing in tests

    monkeypatch.setattr(fred.FredAdapter, "__init__", init)
    monkeypatch.setenv("FRED_API_KEY", "k" * 32)
    return server


@pytest.fixture
def seeded(db):
    call_command("seed_saysnews")
    Source.objects.filter(code="fred").update(is_active=True)
    return Source.objects.get(code="fred")


# --------------------------------------------------------------------------- pure helpers


def test_periods():
    assert fred.period_for(date(2026, 11, 1), "monthly") == "2026-11"
    assert fred.period_for(date(2026, 7, 1), "quarterly") == "2026-Q3"
    assert fred.period_for(date(2026, 12, 5), "weekly") == "2026-12-05"
    assert fred.period_released_on(date(2026, 12, 10), "monthly", 1, 0) == "2026-11"
    assert fred.period_released_on(date(2027, 1, 8), "monthly", 1, 0) == "2026-12"
    assert fred.period_released_on(date(2027, 1, 29), "quarterly", 1, 0) == "2026-Q4"
    assert fred.period_released_on(date(2026, 12, 17), "weekly", 0, 5) == "2026-12-12"


# --------------------------------------------------------------------------- latest values


@pytest.mark.django_db
def test_latest_run_stores_releases_revisions_and_times(seeded, fake_fred):
    result = pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    assert result.changes > 0

    oct_ = Release.objects.get(event__code="us-cpi-mom", reference_period="2026-10")
    assert (oct_.actual_value, oct_.latest_value, oct_.status) == (Decimal("0.2"), Decimal("0.1"), Release.Status.REVISED)
    # 08:30 New York on the publication date, stored in UTC.
    assert oct_.released_at == datetime(2026, 11, 12, 13, 30, tzinfo=UTC)
    nov = Release.objects.get(event__code="us-cpi-mom", reference_period="2026-11")
    assert (nov.actual_value, nov.previous_value, nov.revised_previous_value) == (Decimal("0.3"), Decimal("0.2"), Decimal("0.1"))
    assert ReleaseRevision.objects.filter(release=oct_).count() == 1

    nfp = Release.objects.get(event__code="us-nfp", reference_period="2026-11")
    assert nfp.actual_value == Decimal("227")
    assert not Release.objects.filter(event__code="us-nfp", reference_period="2026-12").exists()  # "." is no value
    claims = Release.objects.get(event__code="us-initial-claims")
    assert claims.reference_period == "2026-12-05" and claims.actual_value == Decimal("224000")

    # The key never ends up in stored URLs; the transformation and series are recorded.
    raw = RawPayload.objects.filter(external_id__startswith="observations:CPIAUCSL:pch").get()
    assert "api_key" not in raw.url and raw.payload["units"] == "pch"
    sent = [p for path, p in fake_fred.calls if path == "series/observations" and p["series_id"] == "CPIAUCSL"]
    assert {p["units"] for p in sent} == {"pch", "pc1"} and all(p["output_type"] == "1" and p["api_key"] for p in sent)


@pytest.mark.django_db
def test_events_fred_cannot_serve_degrade_but_do_not_fail_the_run(seeded, fake_fred):
    # The fake knows only CPIAUCSL, PAYEMS and ICSA: the other seeded series are answered 400.
    result = pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    assert result.outcome == CollectionLog.Outcome.OK and result.warning_count > 0
    source = Source.objects.get(code="fred")
    assert source.status == Source.Status.DEGRADED and "series does not exist" in source.status_detail


@pytest.mark.django_db
def test_running_twice_changes_nothing(seeded, fake_fred):
    pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    releases, revisions = Release.objects.count(), ReleaseRevision.objects.count()
    again = pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    assert again.changes == 0 and (Release.objects.count(), ReleaseRevision.objects.count()) == (releases, revisions)


@pytest.mark.django_db
def test_missing_key_fails_with_a_clear_message(seeded, fake_fred, monkeypatch):
    monkeypatch.delenv("FRED_API_KEY")
    result = pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    assert result.outcome == CollectionLog.Outcome.FAILED and "FRED_API_KEY" in result.errors[0]
    assert not fake_fred.calls


@pytest.mark.django_db
def test_fred_down_fails_the_run(seeded, fake_fred):
    fake_fred.status = 500
    result = pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    assert result.outcome == CollectionLog.Outcome.FAILED
    assert Source.objects.get(code="fred").status == Source.Status.FAILING


@pytest.mark.django_db
def test_meeting_events_are_not_fetched_from_fred(seeded, fake_fred):
    pipeline.collect(seeded, CollectionLog.Kind.LATEST)
    assert not any(p.get("series_id") == "DFEDTARU" for _, p in fake_fred.calls)


# --------------------------------------------------------------------------- schedules


@pytest.mark.django_db
def test_schedule_creates_upcoming_releases_with_local_release_time(seeded, fake_fred):
    start, end = datetime(2026, 12, 15, tzinfo=UTC), datetime(2027, 3, 31, tzinfo=UTC)
    pipeline.collect(seeded, CollectionLog.Kind.SCHEDULE, start=start, end=end)

    dec_cpi = Release.objects.get(event__code="us-cpi-mom", reference_period="2026-12")
    assert dec_cpi.scheduled_at == datetime(2027, 1, 13, 13, 30, tzinfo=UTC) and dec_cpi.status == Release.Status.SCHEDULED
    assert Release.objects.filter(event__code="us-cpi-yoy", reference_period="2026-12").exists()  # same release, second event
    assert Release.objects.get(event__code="us-nfp", reference_period="2026-12").scheduled_at == datetime(2027, 1, 8, 13, 30, tzinfo=UTC)
    assert set(Release.objects.filter(event__code="us-initial-claims").values_list("reference_period", flat=True)) == {
        "2026-12-12",
        "2026-12-19",
    }
    # GDP: the advance estimate is the release; the second and third estimates of Q4 are not new releases.
    gdp = Release.objects.filter(event__code="us-gdp-qoq").order_by("reference_period")
    assert [(r.reference_period, r.scheduled_at.date()) for r in gdp] == [("2026-Q4", date(2027, 1, 29))]
    # The release id was looked up once per series and requested once per release.
    assert [p["release_id"] for path, p in fake_fred.calls if path == "release/dates"].count("10") == 1


@pytest.mark.django_db
def test_configured_release_id_skips_the_lookup(seeded, fake_fred):
    EconomicEvent.objects.filter(source=seeded).exclude(code="us-cpi-mom").update(is_active=False)
    event = EconomicEvent.objects.get(code="us-cpi-mom")
    event.source_options = {**event.source_options, "release_id": 10}
    event.save()
    pipeline.collect(seeded, CollectionLog.Kind.SCHEDULE, start=datetime(2026, 12, 15, tzinfo=UTC), end=datetime(2027, 3, 1, tzinfo=UTC))
    assert not any(path == "series/release" for path, _ in fake_fred.calls)


# --------------------------------------------------------------------------- backfill, commands and tasks


@pytest.mark.django_db
def test_backfill_command_runs_per_event(seeded, fake_fred):
    call_command("backfill_saysnews", source="fred", event=["us-cpi-mom"], start="2020-01-01")
    sent = [p for path, p in fake_fred.calls if path == "series/observations"]
    assert len(sent) == 1 and sent[0]["observation_start"] == "2020-01-01" and sent[0]["realtime_start"] == "2020-01-01"
    assert Release.objects.filter(event__code="us-cpi-mom").count() == 2


@pytest.mark.django_db
def test_collect_command(seeded, fake_fred, capsys):
    call_command("collect_saysnews", source="fred")
    assert "fred latest" in capsys.readouterr().out
    assert Release.objects.filter(event__code="us-nfp").exists()


@pytest.mark.django_db
def test_due_sources_follow_each_sources_interval(seeded):
    assert pipeline.due_sources(CollectionLog.Kind.LATEST) == [seeded]
    Source.objects.filter(pk="fred").update(last_attempt_at=datetime.now(UTC))
    assert pipeline.due_sources(CollectionLog.Kind.LATEST) == []
    assert pipeline.due_sources(CollectionLog.Kind.SCHEDULE) == [Source.objects.get(pk="fred")]
    Source.objects.filter(pk="fred").update(is_active=False)
    assert pipeline.due_sources(CollectionLog.Kind.SCHEDULE) == []


@pytest.mark.django_db
def test_dispatch_task_queues_due_sources(seeded, monkeypatch):
    queued = []
    monkeypatch.setattr(tasks.collect_source, "delay", lambda code, kind: queued.append((code, kind)))
    assert tasks.dispatch_latest() == 1 and queued == [("fred", "latest")]
    assert tasks.refresh_schedules() == 1


def test_api_keys_are_masked_in_logs(caplog):
    import logging

    from apps.core.logfilters import RedactSecrets

    record = logging.LogRecord(
        "httpx", logging.INFO, "", 0, "GET %s", ("https://x/fred/a?series_id=CPI&api_key=secret123&file_type=json",), None
    )
    RedactSecrets().filter(record)
    assert "secret123" not in record.getMessage() and "api_key=***" in record.getMessage()


def test_fred_is_registered():
    assert registry.ADAPTERS["fred"] is fred.FredAdapter
