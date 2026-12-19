"""SaysNews Phase 1: registries, seed command, normalisation, the pipeline and the admin."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from django.core.exceptions import ValidationError
from django.core.management import call_command

from apps.saysnews import normalise, pipeline
from apps.saysnews.adapters import registry
from apps.saysnews.adapters.base import Document, Observation, ScheduledRelease, SourceAdapter, SourceError
from apps.saysnews.models import (
    Category,
    CollectionLog,
    Country,
    Currency,
    EconomicEvent,
    Institution,
    InstrumentLink,
    PollingWindow,
    RawPayload,
    Release,
    ReleaseHistory,
    ReleaseRevision,
    Source,
)

T0 = datetime(2026, 12, 5, 13, 30, tzinfo=UTC)


class FakeAdapter(SourceAdapter):
    """Serves whatever the test puts in `documents`. Payloads: {"obs": [[event, period, value, vintage], ...],
    "sched": [[event, period, iso time, cancelled], ...]}."""

    adapter = "fake"
    supports_schedule = True
    supports_history = True
    documents: list[Document] = []
    fail_with: Exception | None = None

    def _serve(self):
        if FakeAdapter.fail_with:
            raise FakeAdapter.fail_with
        return list(FakeAdapter.documents)

    def fetch_latest(self, events):
        return self._serve()

    def fetch_schedule(self, events, start, end):
        return self._serve()

    def fetch_history(self, event, start, end):
        return self._serve()

    def parse(self, document, events):
        if document.payload.get("broken"):
            raise ValueError("unreadable document")
        out = []
        for code, period, value, vintage in document.payload.get("obs", []):
            out.append(Observation(code, period, value, vintage_at=datetime.fromisoformat(vintage) if vintage else None))
        for code, period, when, cancelled in document.payload.get("sched", []):
            out.append(ScheduledRelease(code, period, datetime.fromisoformat(when), cancelled=cancelled))
        return out


@pytest.fixture
def fake_adapter():
    registry.register_adapter("fake", FakeAdapter)
    FakeAdapter.documents = []
    FakeAdapter.fail_with = None
    yield FakeAdapter
    registry.unregister_adapter("fake")
    FakeAdapter.documents = []
    FakeAdapter.fail_with = None


@pytest.fixture
def setup(db, fake_adapter):
    usd = Currency.objects.create(code="USD", name="US dollar")
    us = Country.objects.create(code="US", name="United States", currency=usd)
    bls = Institution.objects.create(code="bls", name="BLS", kind=Institution.Kind.STATISTICS, country=us)
    inflation = Category.objects.create(kind=Category.Kind.EVENT, slug="inflation", name="Inflation", default_importance="high")
    source = Source.objects.create(code="fake", name="Fake", adapter="fake", kind=Source.Kind.REST, is_active=True)
    cpi = EconomicEvent.objects.create(
        code="us-cpi-mom",
        name="CPI m/m",
        country=us,
        currency=usd,
        category=inflation,
        institution=bls,
        source=source,
        unit=EconomicEvent.Unit.PERCENT,
        frequency=EconomicEvent.Frequency.MONTHLY,
    )
    return {"source": source, "cpi": cpi, "usd": usd, "us": us, "bls": bls, "inflation": inflation}


def obs_doc(external_id, *rows):
    return Document(external_id=external_id, payload={"obs": [list(r) for r in rows]})


def sched_doc(external_id, *rows):
    return Document(external_id=external_id, payload={"sched": [list(r) for r in rows]})


# --------------------------------------------------------------------------- seed


@pytest.mark.django_db
def test_seed_creates_registries_and_is_repeatable():
    call_command("seed_saysnews")
    assert Currency.objects.filter(code="GHS", is_quick_filter=True).exists()
    assert Country.objects.get(code="EU").currency_id == "EUR"
    assert Institution.objects.get(code="bog").kind == Institution.Kind.CENTRAL_BANK
    nfp = EconomicEvent.objects.get(code="us-nfp")
    assert nfp.source_id == "fred" and nfp.source_options["series_id"] == "PAYEMS" and nfp.scale == "K"
    assert nfp.effective_importance == "high"  # from the employment category
    assert set(InstrumentLink.objects.filter(currency="USD").values_list("symbol", flat=True)) >= {"EURUSD", "XAUUSD"}
    assert Source.objects.get(code="fred").is_active is False  # no adapter until Phase 2
    counts = (Currency.objects.count(), EconomicEvent.objects.count(), InstrumentLink.objects.count())
    call_command("seed_saysnews")
    assert counts == (Currency.objects.count(), EconomicEvent.objects.count(), InstrumentLink.objects.count())


@pytest.mark.django_db
def test_seed_keeps_admin_edits_unless_update():
    call_command("seed_saysnews")
    EconomicEvent.objects.filter(code="us-nfp").update(name="Payrolls (edited)")
    call_command("seed_saysnews")
    assert EconomicEvent.objects.get(code="us-nfp").name == "Payrolls (edited)"
    call_command("seed_saysnews", update=True)
    assert EconomicEvent.objects.get(code="us-nfp").name == "Non-farm payrolls"


# --------------------------------------------------------------------------- normalisation


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1,234.5", Decimal("1234.5")),
        (" 0.3% ", Decimal("0.3")),
        ("\u22120.2", Decimal("-0.2")),
        (0.1, Decimal("0.1")),
        (".", None),
        ("n/a", None),
    ],
)
def test_to_decimal(raw, expected):
    assert normalise.to_decimal(raw) == expected


def test_to_decimal_refuses_bad_values():
    for bad in ("abc", float("nan"), True, float("inf")):
        with pytest.raises(normalise.NormalisationError):
            normalise.to_decimal(bad)


@pytest.mark.django_db
def test_to_decimal_checks_units_against_the_event(setup):
    nfp = EconomicEvent(code="us-nfp", unit=EconomicEvent.Unit.NUMBER, scale="K")
    assert normalise.to_decimal("227K", nfp) == Decimal("227")
    with pytest.raises(normalise.NormalisationError):
        normalise.to_decimal("0.2M", nfp)
    with pytest.raises(normalise.NormalisationError):
        normalise.to_decimal("3%", nfp)


def test_periods_and_times():
    assert normalise.clean_period("2026-q3") == "2026-Q3"
    assert normalise.clean_period("2026-11-28") == "2026-11-28"
    for bad in ("2026-13", "Nov 2026", "2026-Q5"):
        with pytest.raises(normalise.NormalisationError):
            normalise.clean_period(bad)
    with pytest.raises(normalise.NormalisationError):
        normalise.to_utc(datetime(2026, 1, 1))  # noqa: DTZ001 - the point of the test


# --------------------------------------------------------------------------- observations and revisions


@pytest.mark.django_db
def test_first_publication_sets_actual_and_previous(setup, fake_adapter):
    fake_adapter.documents = [obs_doc("oct", ("us-cpi-mom", "2026-10", "0.2", "2026-11-12T13:30:00+00:00"))]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    fake_adapter.documents = [obs_doc("nov", ("us-cpi-mom", "2026-11", "0.3", "2026-12-10T13:30:00+00:00"))]
    result = pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)

    assert result.outcome == CollectionLog.Outcome.OK and result.changes == 1
    nov = Release.objects.get(reference_period="2026-11")
    assert (nov.actual_value, nov.latest_value, nov.previous_value, nov.revised_previous_value) == (
        Decimal("0.3"),
        Decimal("0.3"),
        Decimal("0.2"),
        None,
    )
    assert nov.status == Release.Status.RELEASED
    assert nov.released_at == datetime(2026, 12, 10, 13, 30, tzinfo=UTC)
    assert nov.raw_payload.external_id == "nov"
    source = Source.objects.get(pk="fake")
    assert source.status == Source.Status.OK and source.last_success_at is not None


@pytest.mark.django_db
def test_same_document_twice_changes_nothing(setup, fake_adapter):
    fake_adapter.documents = [obs_doc("nov", ("us-cpi-mom", "2026-11", "0.3", None))]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    again = pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    assert again.outcome == CollectionLog.Outcome.EMPTY and again.changes == 0
    assert RawPayload.objects.count() == 1 and Release.objects.count() == 1


@pytest.mark.django_db
def test_revision_is_appended_and_actual_kept(setup, fake_adapter):
    fake_adapter.documents = [obs_doc("oct-1", ("us-cpi-mom", "2026-10", "0.2", "2026-11-12T13:30:00+00:00"))]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    # The October figure is revised in the same document that publishes November.
    fake_adapter.documents = [
        obs_doc(
            "nov-1",
            ("us-cpi-mom", "2026-10", "0.1", "2026-12-10T13:30:00+00:00"),
            ("us-cpi-mom", "2026-11", "0.3", "2026-12-10T13:30:00+00:00"),
        )
    ]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)

    oct_ = Release.objects.get(reference_period="2026-10")
    assert (oct_.actual_value, oct_.latest_value, oct_.status) == (Decimal("0.2"), Decimal("0.1"), Release.Status.REVISED)
    assert list(ReleaseRevision.objects.values_list("old_value", "new_value")) == [(Decimal("0.2"), Decimal("0.1"))]
    nov = Release.objects.get(reference_period="2026-11")
    assert (nov.previous_value, nov.revised_previous_value) == (Decimal("0.2"), Decimal("0.1"))


@pytest.mark.django_db
def test_late_revision_does_not_rewrite_what_traders_saw(setup, fake_adapter):
    fake_adapter.documents = [
        obs_doc("oct", ("us-cpi-mom", "2026-10", "0.2", "2026-11-12T13:30:00+00:00")),
        obs_doc("nov", ("us-cpi-mom", "2026-11", "0.3", "2026-12-10T13:30:00+00:00")),
    ]
    pipeline.collect(setup["source"], CollectionLog.Kind.HISTORY, event=setup["cpi"])
    # A benchmark revision to October months later: October changes, November's "previous" as shown does not.
    fake_adapter.documents = [obs_doc("annual", ("us-cpi-mom", "2026-10", "0.25", "2027-02-11T13:30:00+00:00"))]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    assert Release.objects.get(reference_period="2026-10").latest_value == Decimal("0.25")
    nov = Release.objects.get(reference_period="2026-11")
    assert (nov.previous_value, nov.revised_previous_value) == (Decimal("0.2"), None)


@pytest.mark.django_db
def test_inactive_and_unknown_events_are_ignored(setup, fake_adapter):
    EconomicEvent.objects.filter(pk=setup["cpi"].pk).update(is_active=False)
    fake_adapter.documents = [obs_doc("x", ("us-cpi-mom", "2026-11", "0.3", None), ("not-configured", "2026-11", "9", None))]
    result = pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    assert result.changes == 0 and not Release.objects.exists()


# --------------------------------------------------------------------------- schedules


@pytest.mark.django_db
def test_schedule_create_move_and_cancel(setup, fake_adapter):
    fake_adapter.documents = [sched_doc("cal-1", ("us-cpi-mom", "2026-12", "2027-01-13T13:30:00+00:00", False))]
    pipeline.collect(setup["source"], CollectionLog.Kind.SCHEDULE)
    dec = Release.objects.get(reference_period="2026-12")
    assert dec.status == Release.Status.SCHEDULED and dec.original_scheduled_at == dec.scheduled_at

    fake_adapter.documents = [sched_doc("cal-2", ("us-cpi-mom", "2026-12", "2027-01-14T13:30:00+00:00", False))]
    pipeline.collect(setup["source"], CollectionLog.Kind.SCHEDULE)
    dec.refresh_from_db()
    assert dec.scheduled_at == datetime(2027, 1, 14, 13, 30, tzinfo=UTC)
    assert dec.original_scheduled_at == datetime(2027, 1, 13, 13, 30, tzinfo=UTC)
    assert dec.history.filter(change=ReleaseHistory.Change.RESCHEDULED).count() == 1

    fake_adapter.documents = [sched_doc("cal-3", ("us-cpi-mom", "2026-12", "2027-01-14T13:30:00+00:00", True))]
    pipeline.collect(setup["source"], CollectionLog.Kind.SCHEDULE)
    dec.refresh_from_db()
    assert dec.status == Release.Status.CANCELLED


@pytest.mark.django_db
def test_published_release_keeps_its_time(setup, fake_adapter):
    fake_adapter.documents = [sched_doc("cal", ("us-cpi-mom", "2026-11", T0.isoformat(), False))]
    pipeline.collect(setup["source"], CollectionLog.Kind.SCHEDULE)
    fake_adapter.documents = [obs_doc("nov", ("us-cpi-mom", "2026-11", "0.3", T0.isoformat()))]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    fake_adapter.documents = [sched_doc("cal-late", ("us-cpi-mom", "2026-11", (T0 + timedelta(days=1)).isoformat(), False))]
    result = pipeline.collect(setup["source"], CollectionLog.Kind.SCHEDULE)
    assert result.changes == 0
    assert Release.objects.get(reference_period="2026-11").scheduled_at == T0


# --------------------------------------------------------------------------- failures and reprocessing


@pytest.mark.django_db
def test_failing_source_is_marked_and_logged(setup, fake_adapter):
    fake_adapter.fail_with = SourceError("503 from the agency")
    result = pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    assert result.outcome == CollectionLog.Outcome.FAILED
    source = Source.objects.get(pk="fake")
    assert source.status == Source.Status.FAILING and "503" in source.status_detail
    assert CollectionLog.objects.get().outcome == CollectionLog.Outcome.FAILED


@pytest.mark.django_db
def test_unknown_adapter_fails_cleanly(setup):
    source = Source.objects.create(code="later", name="Later", adapter="not-installed", kind=Source.Kind.REST)
    result = pipeline.collect(source, CollectionLog.Kind.LATEST)
    assert result.outcome == CollectionLog.Outcome.FAILED and "not-installed" in result.errors[0]


@pytest.mark.django_db
def test_bad_document_does_not_stop_the_rest_and_can_be_reprocessed(setup, fake_adapter):
    fake_adapter.documents = [
        Document(external_id="bad", payload={"broken": True, "obs": [["us-cpi-mom", "2026-10", "0.2", None]]}),
        obs_doc("good", ("us-cpi-mom", "2026-11", "0.3", None)),
    ]
    result = pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    assert result.failed_documents == 1 and result.changes == 1
    assert Source.objects.get(pk="fake").status == Source.Status.DEGRADED
    bad = RawPayload.objects.get(external_id="bad")
    assert bad.status == RawPayload.Status.FAILED and "unreadable" in bad.error

    # The parser is fixed: rebuild from the stored document without fetching again.
    original = FakeAdapter.parse

    def fixed(self, document, events):
        return original(self, Document(document.external_id, {"obs": document.payload["obs"]}), events)

    FakeAdapter.parse = fixed
    try:
        call_command("reprocess_saysnews", source="fake")
    finally:
        FakeAdapter.parse = original
    assert RawPayload.objects.get(external_id="bad").status == RawPayload.Status.PROCESSED
    assert Release.objects.get(reference_period="2026-10").actual_value == Decimal("0.2")


# --------------------------------------------------------------------------- registries


@pytest.mark.django_db
def test_polling_window_precedence(setup, settings):
    cpi, source = setup["cpi"], setup["source"]
    assert PollingWindow.for_event(cpi) == settings.SAYSNEWS["DEFAULT_WINDOW"]
    PollingWindow.objects.create(source=source, lead_seconds=30, interval_seconds=5, timeout_seconds=600)
    assert PollingWindow.for_event(cpi)["interval_seconds"] == 5
    PollingWindow.objects.create(event=cpi, lead_seconds=90, interval_seconds=2, timeout_seconds=900)
    assert PollingWindow.for_event(cpi) == {"lead_seconds": 90, "interval_seconds": 2, "timeout_seconds": 900}


@pytest.mark.django_db
def test_forecast_needs_a_named_source(setup):
    release = Release(event=setup["cpi"], reference_period="2026-11", forecast_value=Decimal("0.3"))
    with pytest.raises(ValidationError):
        release.clean()
    release.forecast_source = "Licensed consensus provider"
    release.clean()


@pytest.mark.django_db
def test_api_key_is_read_from_the_named_environment_variable(setup, monkeypatch):
    from apps.saysnews.adapters.base import config_for

    source = setup["source"]
    source.auth_env = "SAYSNEWS_TEST_KEY"
    monkeypatch.setenv("SAYSNEWS_TEST_KEY", "abc123")
    assert config_for(source, 5).api_key == "abc123"


# --------------------------------------------------------------------------- admin


@pytest.fixture
def admin_client(client, db):
    from apps.accounts.models import User

    user = User.objects.create_superuser(email="admin@example.com", password="admin12345", name="Admin")
    client.force_login(user)
    return client


@pytest.mark.django_db
def test_admin_pages_load(admin_client, setup):
    call_command("seed_saysnews")
    for model in (
        "currency",
        "country",
        "institution",
        "category",
        "instrumentlink",
        "source",
        "economicevent",
        "release",
        "rawpayload",
        "collectionlog",
    ):
        assert admin_client.get(f"/admin/saysnews/{model}/").status_code == 200, model
    assert admin_client.get("/admin/saysnews/source/fred/change/").status_code == 200  # adapter not installed yet
    assert admin_client.get(f"/admin/saysnews/economicevent/{setup['cpi'].pk}/change/").status_code == 200


@pytest.mark.django_db
def test_admin_correction_is_recorded_in_history(admin_client, setup, fake_adapter):
    fake_adapter.documents = [obs_doc("nov", ("us-cpi-mom", "2026-11", "0.3", None))]
    pipeline.collect(setup["source"], CollectionLog.Kind.LATEST)
    release = Release.objects.get()
    from django.contrib.admin.sites import site

    from apps.saysnews.admin import ReleaseAdmin

    release.actual_value = Decimal("0.4")
    request = type("R", (), {"user": type("U", (), {"get_username": lambda self: "admin@example.com"})()})()
    ReleaseAdmin(Release, site).save_model(request, release, form=None, change=True)
    entry = release.history.get(change=ReleaseHistory.Change.CORRECTED)
    assert entry.changed_by == "admin@example.com" and entry.old["actual_value"].startswith("0.3")
