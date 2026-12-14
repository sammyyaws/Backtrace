"""
Data Engine storage (spec §4, §7-§11, §17, §19).

  Provider            a configured data source (credentials encrypted, licensing flags, health)
  ProviderInstrument  "provider X calls instrument Y by symbol Z" (one instrument, many providers)
  Candle              the historical OHLC repository, one row per instrument/provider/timeframe/bar
  DataCoverage        which time ranges the repository holds, per instrument/provider/timeframe
  PreloadTarget       what to fetch before anyone asks (the preload universe)
  BackfillJob         queued/running/finished history fetches, with progress
  FeedEvent           connection changes, failovers and errors of the live feeds
  DataQualityIssue    rejected bars, outliers, holes, stale feeds

Instruments stay in apps.instruments. Their `provider`/`provider_symbol` fields remain the primary
listing the frontend shows; ProviderInstrument adds further providers for the same instrument.
"""

from django.contrib.postgres.indexes import BrinIndex
from django.db import models
from django.utils import timezone

from apps.core.models import TimestampedModel

from . import ranges
from .credentials import decrypt, encrypt
from .timeframes import TIMEFRAMES

TIMEFRAME_CHOICES = [(tf, tf) for tf in TIMEFRAMES]


class Provider(TimestampedModel):
    class Status(models.TextChoices):
        UNKNOWN = "unknown"
        CONNECTED = "connected"
        DEGRADED = "degraded"  # errors or a stale feed; still tried, after healthier providers
        DOWN = "down"  # skipped until it recovers
        DISABLED = "disabled"

    code = models.SlugField(primary_key=True, max_length=32, help_text="Unique id, e.g. binance. Instruments refer to it.")
    name = models.CharField(max_length=80)
    adapter = models.CharField(max_length=32, help_text="Which adapter implements it (see providers/registry.py).")
    rest_url = models.URLField(blank=True, help_text="Blank: the adapter's default.")
    ws_url = models.CharField(max_length=300, blank=True, help_text="Blank: the adapter's default.")
    asset_classes = models.JSONField(default=list, blank=True, help_text='e.g. ["crypto"]')
    supports_historical = models.BooleanField(default=True)
    supports_live = models.BooleanField(default=True)
    supports_ticks = models.BooleanField(default=False)
    supports_ohlc = models.BooleanField(default=True)
    timeframes = models.JSONField(default=list, blank=True, help_text="Blank: everything the adapter serves natively.")
    credentials_encrypted = models.TextField(blank=True, editable=False)
    requests_per_minute = models.PositiveIntegerField(default=600, help_text="Our own cap on REST requests.")
    max_subscriptions = models.PositiveIntegerField(default=200, help_text="Most instruments streamed at once.")
    priority = models.PositiveSmallIntegerField(default=100, help_text="Lower is preferred.")
    is_enabled = models.BooleanField(default=True)

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.UNKNOWN)
    status_detail = models.CharField(max_length=300, blank=True)
    status_changed_at = models.DateTimeField(null=True, blank=True)

    # Licensing (spec §22). Nothing here is assumed: an admin records what the contract allows.
    license_verified = models.BooleanField(default=False, help_text="Terms checked for storage, display and redistribution.")
    allow_storage = models.BooleanField(default=True, help_text="Off: data is passed through and cached briefly, never stored.")
    allow_public_display = models.BooleanField(default=True, help_text="Off: only staff can read it through the API.")
    allow_redistribution = models.BooleanField(default=False, help_text="Required for exports and external supply.")
    retention_days = models.PositiveIntegerField(null=True, blank=True, help_text="Delete stored bars older than this. Blank: keep.")
    attribution = models.CharField(max_length=200, blank=True)
    license_notes = models.TextField(blank=True)

    class Meta:
        ordering = ["priority", "code"]

    def __str__(self) -> str:
        return self.code

    @property
    def credentials(self) -> dict:
        return decrypt(self.credentials_encrypted)

    @credentials.setter
    def credentials(self, value: dict) -> None:
        self.credentials_encrypted = encrypt(value) if value else ""

    @property
    def has_credentials(self) -> bool:
        return bool(self.credentials_encrypted)

    @property
    def usable(self) -> bool:
        return self.is_enabled and self.status not in (self.Status.DOWN, self.Status.DISABLED)

    def set_status(self, status: str, detail: str = "") -> bool:
        """Persist a health change. Returns True when it actually changed."""
        if self.status == status and self.status_detail == detail[:300]:
            return False
        changed = self.status != status
        self.status, self.status_detail = status, detail[:300]
        if changed:
            self.status_changed_at = timezone.now()
        Provider.objects.filter(pk=self.pk).update(
            status=self.status, status_detail=self.status_detail, status_changed_at=self.status_changed_at
        )
        return changed


class ProviderInstrument(TimestampedModel):
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="listings")
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="listings")
    provider_symbol = models.CharField(max_length=64)
    is_active = models.BooleanField(default=True)
    priority = models.PositiveSmallIntegerField(default=100, help_text="Lower is preferred for this instrument.")
    timeframes = models.JSONField(default=list, blank=True, help_text="Blank: everything the provider serves.")
    stream_always = models.BooleanField(
        default=False, help_text="Stream and store live data even when nobody is watching (continuous collection)."
    )
    last_verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["instrument_id", "priority"]
        constraints = [
            models.UniqueConstraint(fields=["instrument", "provider"], name="listing_instrument_provider_unique"),
            models.UniqueConstraint(fields=["provider", "provider_symbol"], name="listing_provider_symbol_unique"),
        ]

    def __str__(self) -> str:
        return f"{self.instrument_id} @ {self.provider_id} as {self.provider_symbol}"


class Candle(models.Model):
    """
    One bar. The primary key (instrument, provider, timeframe, time) is the uniqueness rule from spec §8.2
    and serves the main query (a time range of one series). `time` leads no index, so a BRIN index covers
    retention scans cheaply. Having `time` in the key keeps time partitioning (or TimescaleDB) possible.
    """

    class Source(models.TextChoices):
        NATIVE = "native"  # the provider's own bar for this timeframe (REST history)
        LIVE = "live"  # built from the provider's stream
        ROLLUP = "rollup"  # built from our stored smaller bars

    pk = models.CompositePrimaryKey("instrument", "provider", "timeframe", "time")
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="+", db_constraint=True)
    provider = models.ForeignKey(Provider, on_delete=models.PROTECT, related_name="+")
    timeframe = models.CharField(max_length=4, choices=TIMEFRAME_CHOICES)
    time = models.BigIntegerField(help_text="Bar open time, Unix seconds UTC")
    open = models.DecimalField(max_digits=30, decimal_places=12)
    high = models.DecimalField(max_digits=30, decimal_places=12)
    low = models.DecimalField(max_digits=30, decimal_places=12)
    close = models.DecimalField(max_digits=30, decimal_places=12)
    volume = models.DecimalField(max_digits=38, decimal_places=12, null=True)
    is_closed = models.BooleanField(default=True)
    source = models.CharField(max_length=8, choices=Source.choices, default=Source.NATIVE)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        indexes = [BrinIndex(fields=["time"], name="candle_time_brin")]

    def __str__(self) -> str:
        return f"{self.instrument_id} {self.timeframe} {self.time} @ {self.provider_id}"


class DataCoverage(models.Model):
    """The data availability registry (spec §10): one row per instrument, provider and timeframe."""

    class Backfill(models.TextChoices):
        IDLE = "idle"
        QUEUED = "queued"
        RUNNING = "running"
        FAILED = "failed"

    class Quality(models.TextChoices):
        OK = "ok"
        WARNING = "warning"
        ERROR = "error"

    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="coverage")
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="coverage")
    timeframe = models.CharField(max_length=4, choices=TIMEFRAME_CHOICES)
    ranges = models.JSONField(default=list, help_text="Covered [start, end) ranges, Unix seconds")
    first_time = models.BigIntegerField(null=True, blank=True)
    last_time = models.BigIntegerField(null=True, blank=True, help_text="End of the newest covered range")
    candle_count = models.BigIntegerField(default=0)
    earliest_available = models.BigIntegerField(null=True, blank=True, help_text="The provider has nothing older than this")
    gaps = models.JSONField(default=list, blank=True, help_text="Missing [start, end) ranges inside the covered span")
    last_ingested_at = models.DateTimeField(null=True, blank=True)
    last_live_at = models.DateTimeField(null=True, blank=True)
    last_backfill_at = models.DateTimeField(null=True, blank=True)
    backfill_status = models.CharField(max_length=8, choices=Backfill.choices, default=Backfill.IDLE)
    quality_status = models.CharField(max_length=8, choices=Quality.choices, default=Quality.OK)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "data coverage"
        ordering = ["instrument_id", "provider_id", "timeframe"]
        constraints = [models.UniqueConstraint(fields=["instrument", "provider", "timeframe"], name="coverage_series_unique")]

    def __str__(self) -> str:
        return f"{self.instrument_id} {self.timeframe} @ {self.provider_id}"

    def set_ranges(self, value) -> None:
        self.ranges = ranges.normalize(value)
        self.first_time, self.last_time = ranges.bounds(self.ranges)
        self.gaps = ranges.internal_gaps(self.ranges)


class PreloadTarget(TimestampedModel):
    """
    A slice of the preload universe (spec §9.2). Either one instrument or a whole asset class.
    `lookback_days` is the window to keep filled; `grow_backwards` keeps extending older history until
    the provider has no more.
    """

    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, null=True, blank=True, related_name="+")
    asset_class = models.CharField(max_length=16, blank=True, help_text="Used when no instrument is chosen")
    timeframe = models.CharField(max_length=4, choices=TIMEFRAME_CHOICES)
    lookback_days = models.PositiveIntegerField(default=30)
    grow_backwards = models.BooleanField(default=False)
    priority = models.PositiveSmallIntegerField(default=100, help_text="Lower runs first")
    is_enabled = models.BooleanField(default=True)

    class Meta:
        ordering = ["priority", "id"]

    def __str__(self) -> str:
        who = self.instrument_id or self.asset_class or "all"
        return f"{who} {self.timeframe} {self.lookback_days}d"


class BackfillJob(models.Model):
    class Status(models.TextChoices):
        QUEUED = "queued"
        RUNNING = "running"
        DONE = "done"
        FAILED = "failed"
        CANCELLED = "cancelled"

    class Reason(models.TextChoices):
        PRELOAD = "preload"
        GAP = "gap"
        EXTEND = "extend"  # older history than we hold
        READ_THROUGH = "read"  # a chart asked for a range we didn't hold
        RECONCILE = "reconcile"  # after a live feed interruption
        MANUAL = "manual"

    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="+")
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="jobs")
    timeframe = models.CharField(max_length=4, choices=TIMEFRAME_CHOICES)
    start = models.BigIntegerField()
    end = models.BigIntegerField()
    cursor = models.BigIntegerField(null=True, blank=True, help_text="Progress: fetched up to here")
    reason = models.CharField(max_length=10, choices=Reason.choices, default=Reason.MANUAL)
    priority = models.PositiveSmallIntegerField(default=100, help_text="Lower runs first")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.QUEUED)
    attempts = models.PositiveSmallIntegerField(default=0)
    max_attempts = models.PositiveSmallIntegerField(default=5)
    fetched_count = models.PositiveIntegerField(default=0)
    stored_count = models.PositiveIntegerField(default=0)
    error = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    started_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "priority", "next_attempt_at"], name="job_queue_idx")]

    def __str__(self) -> str:
        return f"#{self.pk} {self.reason} {self.instrument_id} {self.timeframe} [{self.status}]"

    @property
    def progress(self) -> float:
        if self.status == self.Status.DONE:
            return 1.0
        if self.cursor is None or self.end <= self.start:
            return 0.0
        return max(0.0, min(1.0, (self.cursor - self.start) / (self.end - self.start)))


class FeedEvent(models.Model):
    class Kind(models.TextChoices):
        CONNECTED = "connected"
        DISCONNECTED = "disconnected"
        DEGRADED = "degraded"
        STALE = "stale"
        FAILOVER = "failover"
        RECOVERED = "recovered"
        ERROR = "error"
        RATE_LIMITED = "rate_limited"

    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="events")
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, null=True, blank=True, related_name="+")
    kind = models.CharField(max_length=14, choices=Kind.choices)
    detail = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.provider_id} {self.kind}"


class DataQualityIssue(models.Model):
    """Repeated issues of the same kind on the same series are counted on one row instead of piling up."""

    class Kind(models.TextChoices):
        INVALID = "invalid"  # bars rejected by validation
        OUTLIER = "outlier"
        MISSING = "missing"  # holes the provider confirmed it has no data for, during trading hours
        STALE = "stale"
        CONFLICT = "conflict"  # a closed bar was corrected with different values
        QUOTE = "quote"

    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="+")
    provider = models.ForeignKey(Provider, on_delete=models.CASCADE, related_name="+")
    timeframe = models.CharField(max_length=4, blank=True)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    time = models.BigIntegerField(null=True, blank=True, help_text="Bar time, when it's about one bar")
    detail = models.CharField(max_length=500, blank=True)
    count = models.PositiveIntegerField(default=1)
    first_seen = models.DateTimeField(auto_now_add=True)
    last_seen = models.DateTimeField(default=timezone.now)
    resolved = models.BooleanField(default=False)

    class Meta:
        ordering = ["-last_seen"]
        indexes = [models.Index(fields=["instrument", "provider", "kind", "resolved"], name="quality_lookup_idx")]

    def __str__(self) -> str:
        return f"{self.kind} {self.instrument_id} {self.timeframe}"
