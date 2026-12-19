"""
SaysNews storage (SaysNews SRS v1.1 §2, §7).

Registries (edited in the admin, seeded from fixtures/):
  Currency, Country, Institution     who and where
  Source                             a configured data source, pointing at an adapter (adapters/registry.py)
  Category                           event and news categories, each with a default importance
  InstrumentLink                     currency or category -> instrument symbols (USD -> EURUSD, ...)
  PollingWindow                      how fast to poll around a release (Phase 4 uses it)

Calendar:
  EconomicEvent                      an indicator defined once (US CPI m/m), with its source settings
  Release                            one publication of an event for one reference period
  ReleaseRevision                    a later change to a published value (appended, never overwritten)
  ReleaseHistory                     schedule, status and manual changes

Pipeline:
  RawPayload                         the untouched document an adapter fetched, so records can be rebuilt
  CollectionLog                      one row per collection run, for source health

All times are UTC. Values are Decimals, with their unit and scale on the event.
"""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from apps.core.models import TimestampedModel


class Importance(models.TextChoices):
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


# --------------------------------------------------------------------------- registries


class Currency(models.Model):
    code = models.CharField(primary_key=True, max_length=3, help_text="ISO 4217, e.g. USD.")
    name = models.CharField(max_length=60)
    is_quick_filter = models.BooleanField(default=True, help_text="Shown as a quick filter in the calendar and feed.")
    is_active = models.BooleanField(default=True)
    display_order = models.PositiveSmallIntegerField(default=100)

    class Meta:
        ordering = ["display_order", "code"]
        verbose_name_plural = "currencies"

    def __str__(self) -> str:
        return self.code


class Country(models.Model):
    code = models.CharField(primary_key=True, max_length=3, help_text="ISO 3166 alpha-2, or EU for the Eurozone.")
    name = models.CharField(max_length=80)
    currency = models.ForeignKey(Currency, on_delete=models.PROTECT, related_name="countries")
    is_active = models.BooleanField(default=True)
    display_order = models.PositiveSmallIntegerField(default=100)

    class Meta:
        ordering = ["display_order", "name"]
        verbose_name_plural = "countries"

    def __str__(self) -> str:
        return self.name


class Institution(models.Model):
    class Kind(models.TextChoices):
        CENTRAL_BANK = "central_bank"
        STATISTICS = "statistics", "Statistics agency"
        GOVERNMENT = "government"
        PRIVATE = "private", "Private publisher"

    code = models.SlugField(primary_key=True, max_length=32, help_text="Unique id, e.g. fed, bls.")
    name = models.CharField(max_length=120)
    abbreviation = models.CharField(max_length=20, blank=True)
    kind = models.CharField(max_length=16, choices=Kind.choices)
    country = models.ForeignKey(Country, on_delete=models.PROTECT, related_name="institutions")
    currency = models.ForeignKey(Currency, on_delete=models.PROTECT, null=True, blank=True, related_name="institutions")
    website = models.URLField(blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["kind", "name"]

    def __str__(self) -> str:
        return self.abbreviation or self.name


class Source(TimestampedModel):
    class Kind(models.TextChoices):
        REST = "rest", "REST API"
        SDMX = "sdmx", "SDMX API"
        RSS = "rss", "RSS feed"
        ATOM = "atom", "Atom feed"
        PAGE = "page", "Official web page"
        STREAM = "stream", "Streaming feed or webhook"

    class Content(models.TextChoices):
        OFFICIAL = "official", "Official publication"
        LICENSED = "licensed", "Licensed third-party content"
        DISPLAY_ONLY = "display_only", "May be displayed, not redistributed"
        STORE_ONLY = "store_only", "May be stored, not republished"

    class Status(models.TextChoices):
        UNKNOWN = "unknown"
        OK = "ok"
        DEGRADED = "degraded"
        FAILING = "failing"

    code = models.SlugField(primary_key=True, max_length=32, help_text="Unique id, e.g. fred.")
    name = models.CharField(max_length=120)
    adapter = models.CharField(max_length=32, help_text="Which adapter reads it (see adapters/registry.py).")
    kind = models.CharField(max_length=8, choices=Kind.choices)
    institution = models.ForeignKey(Institution, on_delete=models.SET_NULL, null=True, blank=True, related_name="sources")
    base_url = models.URLField(blank=True, help_text="Blank: the adapter's default.")
    options = models.JSONField(default=dict, blank=True, help_text="Adapter settings (JSON).")
    auth_env = models.CharField(
        max_length=64,
        blank=True,
        help_text="Name of the environment variable holding the API key, e.g. FRED_API_KEY. Never the key itself.",
    )
    requests_per_minute = models.PositiveIntegerField(default=60, help_text="Our own cap on requests to this source.")
    collection_interval_seconds = models.PositiveIntegerField(default=3600, help_text="Normal check interval outside release windows.")

    # Licensing (SRS §14.5). Nothing is assumed: an admin records what the terms allow.
    content = models.CharField(max_length=16, choices=Content.choices, default=Content.OFFICIAL)
    redistribution_allowed = models.BooleanField(default=False)
    retention_days = models.PositiveIntegerField(null=True, blank=True, help_text="Blank: keep forever.")
    terms_url = models.URLField(blank=True)
    license_verified = models.BooleanField(default=False, help_text="Terms checked for storage and display.")

    is_active = models.BooleanField(default=False, help_text="Collected only when active.")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.UNKNOWN)
    status_detail = models.CharField(max_length=300, blank=True)
    last_attempt_at = models.DateTimeField(null=True, blank=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_failure_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Category(models.Model):
    class Kind(models.TextChoices):
        EVENT = "event", "Economic event"
        NEWS = "news"

    kind = models.CharField(max_length=8, choices=Kind.choices)
    slug = models.SlugField(max_length=48)
    name = models.CharField(max_length=80)
    parent = models.ForeignKey("self", on_delete=models.PROTECT, null=True, blank=True, related_name="children")
    default_importance = models.CharField(max_length=8, choices=Importance.choices, default=Importance.LOW)
    is_active = models.BooleanField(default=True)
    display_order = models.PositiveSmallIntegerField(default=100)

    class Meta:
        ordering = ["kind", "display_order", "name"]
        verbose_name_plural = "categories"
        constraints = [models.UniqueConstraint(fields=["kind", "slug"], name="saysnews_category_kind_slug")]

    def __str__(self) -> str:
        return self.name


class InstrumentLink(models.Model):
    """Which instruments a currency or a category concerns. Symbols, not instrument ids, so a link
    holds whichever provider lists the symbol (and before any provider does)."""

    currency = models.ForeignKey(Currency, on_delete=models.CASCADE, null=True, blank=True, related_name="instrument_links")
    category = models.ForeignKey(Category, on_delete=models.CASCADE, null=True, blank=True, related_name="instrument_links")
    symbol = models.CharField(max_length=32, help_text="As SaysTicks shows it, e.g. EURUSD.")
    display_order = models.PositiveSmallIntegerField(default=100)

    class Meta:
        ordering = ["display_order", "symbol"]
        constraints = [
            models.CheckConstraint(
                condition=Q(currency__isnull=False, category__isnull=True) | Q(currency__isnull=True, category__isnull=False),
                name="saysnews_instrumentlink_one_target",
            ),
            models.UniqueConstraint(fields=["currency", "symbol"], name="saysnews_instrumentlink_currency_symbol"),
            models.UniqueConstraint(fields=["category", "symbol"], name="saysnews_instrumentlink_category_symbol"),
        ]

    def __str__(self) -> str:
        return f"{self.currency_id or self.category} -> {self.symbol}"


# --------------------------------------------------------------------------- calendar


class EconomicEvent(TimestampedModel):
    class Unit(models.TextChoices):
        PERCENT = "percent", "%"
        NUMBER = "number"
        CURRENCY = "currency", "Money"
        INDEX = "index", "Index points"
        RATIO = "ratio"
        TEXT = "text"

    class Scale(models.TextChoices):
        NONE = "", "None"
        THOUSANDS = "K"
        MILLIONS = "M"
        BILLIONS = "B"
        TRILLIONS = "T"

    class Frequency(models.TextChoices):
        WEEKLY = "weekly"
        MONTHLY = "monthly"
        QUARTERLY = "quarterly"
        MEETING = "meeting", "Per meeting"
        IRREGULAR = "irregular"

    code = models.SlugField(unique=True, max_length=64, help_text="Unique id, e.g. us-cpi-mom.")
    name = models.CharField(max_length=120)
    short_name = models.CharField(max_length=40, blank=True)
    description = models.TextField(blank=True)
    country = models.ForeignKey(Country, on_delete=models.PROTECT, related_name="events")
    currency = models.ForeignKey(Currency, on_delete=models.PROTECT, related_name="events")
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="events", limit_choices_to={"kind": "event"})
    institution = models.ForeignKey(Institution, on_delete=models.PROTECT, related_name="events", help_text="Who publishes it.")
    source = models.ForeignKey(
        Source, on_delete=models.PROTECT, null=True, blank=True, related_name="events", help_text="Where SaysNews reads it."
    )
    source_options = models.JSONField(
        default=dict, blank=True, help_text='What the adapter needs, e.g. {"series_id": "CPIAUCSL", "units": "pch"}.'
    )

    unit = models.CharField(max_length=10, choices=Unit.choices)
    scale = models.CharField(max_length=1, choices=Scale.choices, blank=True, default=Scale.NONE)
    currency_unit = models.CharField(max_length=3, blank=True, help_text="For money values, the currency they are in.")
    decimals = models.PositiveSmallIntegerField(default=1, help_text="Decimal places shown.")
    frequency = models.CharField(max_length=10, choices=Frequency.choices)

    importance = models.CharField(max_length=8, choices=Importance.choices, blank=True, help_text="Blank: the category's default.")
    source_importance = models.CharField(max_length=20, blank=True, help_text="The source's own rating, kept apart from ours.")
    is_active = models.BooleanField(default=True)
    display_order = models.PositiveSmallIntegerField(default=100)

    class Meta:
        ordering = ["country__display_order", "display_order", "name"]
        indexes = [models.Index(fields=["currency", "importance"], name="saysnews_event_ccy_imp")]

    def __str__(self) -> str:
        return f"{self.country_id} {self.name}"

    @property
    def effective_importance(self) -> str:
        return self.importance or self.category.default_importance


class Release(TimestampedModel):
    class Status(models.TextChoices):
        SCHEDULED = "scheduled"
        DUE = "due", "Due (in its release window)"
        RELEASED = "released"
        REVISED = "revised"
        POSTPONED = "postponed"
        CANCELLED = "cancelled"

    event = models.ForeignKey(EconomicEvent, on_delete=models.CASCADE, related_name="releases")
    reference_period = models.CharField(
        max_length=16, help_text="The period the figure is for: 2026-11, 2026-Q3, 2026-11-28 or a meeting date."
    )
    scheduled_at = models.DateTimeField(null=True, blank=True)
    original_scheduled_at = models.DateTimeField(null=True, blank=True, help_text="The first time announced.")
    released_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.SCHEDULED)

    actual_value = models.DecimalField(max_digits=24, decimal_places=8, null=True, blank=True, help_text="As first published.")
    actual_text = models.CharField(max_length=120, blank=True, help_text="For results that are words, e.g. unchanged.")
    latest_value = models.DecimalField(max_digits=24, decimal_places=8, null=True, blank=True, help_text="After revisions.")
    previous_value = models.DecimalField(
        max_digits=24, decimal_places=8, null=True, blank=True, help_text="The prior release as first published."
    )
    revised_previous_value = models.DecimalField(
        max_digits=24, decimal_places=8, null=True, blank=True, help_text="The prior release as revised, when it changed."
    )
    forecast_value = models.DecimalField(max_digits=24, decimal_places=8, null=True, blank=True, help_text="Only from a licensed source.")
    forecast_source = models.CharField(max_length=80, blank=True)
    raw_payload = models.ForeignKey("RawPayload", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["scheduled_at", "event__display_order"]
        constraints = [models.UniqueConstraint(fields=["event", "reference_period"], name="saysnews_release_event_period")]
        indexes = [
            models.Index(fields=["scheduled_at"], name="saysnews_release_sched"),
            models.Index(fields=["event", "scheduled_at"], name="saysnews_release_event_sched"),
            models.Index(fields=["status", "scheduled_at"], name="saysnews_release_status_sched"),
        ]

    def __str__(self) -> str:
        return f"{self.event} {self.reference_period}"

    def clean(self):
        if self.forecast_value is not None and not self.forecast_source:
            raise ValidationError({"forecast_source": "Name the source of the forecast; SaysNews never makes its own."})


class ReleaseRevision(models.Model):
    release = models.ForeignKey(Release, on_delete=models.CASCADE, related_name="revisions")
    old_value = models.DecimalField(max_digits=24, decimal_places=8, null=True)
    new_value = models.DecimalField(max_digits=24, decimal_places=8, null=True)
    revised_at = models.DateTimeField()
    raw_payload = models.ForeignKey("RawPayload", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")

    class Meta:
        ordering = ["revised_at", "id"]

    def __str__(self) -> str:
        return f"{self.release}: {self.old_value} -> {self.new_value}"


class ReleaseHistory(models.Model):
    class Change(models.TextChoices):
        SCHEDULED = "scheduled"
        RESCHEDULED = "rescheduled"
        STATUS = "status"
        CORRECTED = "corrected", "Manual correction"

    release = models.ForeignKey(Release, on_delete=models.CASCADE, related_name="history")
    change = models.CharField(max_length=12, choices=Change.choices)
    old = models.JSONField(null=True, blank=True)
    new = models.JSONField(null=True, blank=True)
    changed_at = models.DateTimeField()
    changed_by = models.CharField(max_length=150, default="system", help_text="system, or the admin user.")

    class Meta:
        ordering = ["changed_at", "id"]
        verbose_name_plural = "release history"

    def __str__(self) -> str:
        return f"{self.release}: {self.change}"


class PollingWindow(models.Model):
    """How to poll around a release. An event's window wins over its source's; with neither,
    settings.SAYSNEWS["DEFAULT_WINDOW"] applies."""

    source = models.OneToOneField(Source, on_delete=models.CASCADE, null=True, blank=True, related_name="polling_window")
    event = models.OneToOneField(EconomicEvent, on_delete=models.CASCADE, null=True, blank=True, related_name="polling_window")
    lead_seconds = models.PositiveIntegerField(help_text="Start polling this long before the release time.")
    interval_seconds = models.PositiveIntegerField(help_text="Time between checks inside the window.")
    timeout_seconds = models.PositiveIntegerField(help_text="Give up and flag the release after this long.")

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(source__isnull=False, event__isnull=True) | Q(source__isnull=True, event__isnull=False),
                name="saysnews_pollingwindow_one_target",
            )
        ]

    def __str__(self) -> str:
        return f"Window for {self.event or self.source}"

    @staticmethod
    def for_event(event: EconomicEvent) -> dict:
        row = PollingWindow.objects.filter(event=event).first() or (
            PollingWindow.objects.filter(source_id=event.source_id).first() if event.source_id else None
        )
        if row is None:
            return dict(settings.SAYSNEWS["DEFAULT_WINDOW"])
        return {"lead_seconds": row.lead_seconds, "interval_seconds": row.interval_seconds, "timeout_seconds": row.timeout_seconds}


# --------------------------------------------------------------------------- pipeline


class RawPayload(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending"
        PROCESSED = "processed"
        FAILED = "failed"
        IGNORED = "ignored"

    source = models.ForeignKey(Source, on_delete=models.PROTECT, related_name="raw_payloads")
    external_id = models.CharField(max_length=200, help_text="The source's own id for the document, or the request it answered.")
    fingerprint = models.CharField(max_length=64, help_text="SHA-256 of the payload.")
    url = models.URLField(max_length=500, blank=True)
    payload = models.JSONField()
    fetched_at = models.DateTimeField()
    published_at = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    error = models.TextField(blank=True)

    class Meta:
        ordering = ["-fetched_at"]
        constraints = [models.UniqueConstraint(fields=["source", "external_id", "fingerprint"], name="saysnews_raw_unique")]
        indexes = [models.Index(fields=["source", "status"], name="saysnews_raw_source_status")]

    def __str__(self) -> str:
        return f"{self.source_id}:{self.external_id}"


class CollectionLog(models.Model):
    class Kind(models.TextChoices):
        SCHEDULE = "schedule"
        LATEST = "latest"
        HISTORY = "history"
        REPROCESS = "reprocess"

    class Outcome(models.TextChoices):
        RUNNING = "running"
        OK = "ok"
        EMPTY = "empty", "Nothing new"
        FAILED = "failed"

    source = models.ForeignKey(Source, on_delete=models.CASCADE, related_name="collection_logs")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)
    outcome = models.CharField(max_length=8, choices=Outcome.choices, default=Outcome.RUNNING)
    records = models.PositiveIntegerField(default=0, help_text="Records created or changed.")
    error = models.TextField(blank=True)

    class Meta:
        ordering = ["-started_at"]
        indexes = [models.Index(fields=["source", "-started_at"], name="saysnews_log_source_started")]

    def __str__(self) -> str:
        return f"{self.source_id} {self.kind} {self.outcome}"
