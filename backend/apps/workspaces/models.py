"""
Workspaces and what they contain (SRS §3.7, §8.4-8.6; Drawing Tools Spec §7.5; Indicator SRS §16).

    Workspace ─┬─ Chart ── Indicator      (one chart per workspace today; multi-chart layouts later)
               └─ Drawing                 (attached to an instrument, shown on every chart of it)

Each row mirrors a frontend type field for field, so a workspace round-trips without translation:
  Chart     -> ChartState + the indicator layout (order, panes, mainSize) from IndicatorsData
  Indicator -> IndicatorInstance
  Drawing   -> Drawing
`key` holds the frontend's id (unique within the parent). `version` goes up on every change to the
workspace or anything in it, so two devices can tell when they are out of date.
"""

from django.conf import settings
from django.db import models
from django.db.models import F

from apps.core.ids import validate_client_id
from apps.core.models import TimestampedModel

MAX_WORKSPACES = 100
MAX_DRAWINGS = 5000  # per workspace; same as DRAWING_LIMIT in src/lib/drawing/sanitize.ts
MAX_INDICATORS = 500  # per chart; same as MAX_INDICATORS in src/lib/indicators/configuration/instances.ts
MAIN_CHART = "main"


class Workspace(TimestampedModel):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="workspaces")
    key = models.CharField(max_length=64, validators=[validate_client_id])
    name = models.CharField(max_length=60)
    position = models.PositiveIntegerField(default=0)
    appearance = models.JSONField(default=dict, blank=True)  # AppearanceState
    price_action = models.JSONField(default=dict, blank=True)  # PriceActionSettings
    active_watchlist = models.ForeignKey("watchlists.Watchlist", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    version = models.PositiveIntegerField(default=1)
    last_opened_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["position", "created_at"]
        constraints = [models.UniqueConstraint(fields=["owner", "key"], name="workspace_owner_key_unique")]

    def __str__(self) -> str:
        return f"{self.name} ({self.owner_id})"

    def bump(self) -> int:
        """Record that something in this workspace changed. Returns the new version."""
        Workspace.objects.filter(pk=self.pk).update(version=F("version") + 1, updated_at=models.functions.Now())
        self.refresh_from_db(fields=["version", "updated_at"])
        return self.version

    def main_chart(self) -> "Chart":
        chart, _ = Chart.objects.get_or_create(workspace=self, key=MAIN_CHART)
        return chart


class Chart(TimestampedModel):
    class PriceScaleMode(models.TextChoices):
        REGULAR = "regular"
        LOG = "log"

    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name="charts")
    key = models.CharField(max_length=64, default=MAIN_CHART, validators=[validate_client_id])
    position = models.PositiveIntegerField(default=0)
    instrument_id = models.CharField(max_length=64, default="binance:BTCUSDT")
    timeframe = models.CharField(max_length=8, default="1H")
    chart_type = models.CharField(max_length=32, default="candlestick")
    price_scale_mode = models.CharField(max_length=12, choices=PriceScaleMode.choices, default=PriceScaleMode.REGULAR)
    # Indicator layout: {"order": [ids], "panes": [IndicatorPane], "mainSize": number}
    indicator_layout = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["position", "id"]
        constraints = [models.UniqueConstraint(fields=["workspace", "key"], name="chart_workspace_key_unique")]


class Indicator(TimestampedModel):
    chart = models.ForeignKey(Chart, on_delete=models.CASCADE, related_name="indicators")
    key = models.CharField(max_length=64, validators=[validate_client_id])
    type = models.CharField(max_length=48)  # registry id, e.g. "ema"
    name = models.CharField(max_length=80, null=True, blank=True)  # noqa: DJ001 - null means "automatic name" in the frontend
    params = models.JSONField(default=dict, blank=True)
    styles = models.JSONField(default=dict, blank=True)
    visible = models.BooleanField(default=True)
    locked = models.BooleanField(default=False)
    pane_id = models.CharField(max_length=64, default="main")
    position = models.PositiveIntegerField(default=0)
    # The frontend's own timestamps (ms since epoch), kept for last-write-wins merging.
    client_created_at = models.BigIntegerField(default=0)
    client_updated_at = models.BigIntegerField(default=0)

    class Meta:
        ordering = ["position", "id"]
        constraints = [models.UniqueConstraint(fields=["chart", "key"], name="indicator_chart_key_unique")]


class Drawing(TimestampedModel):
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name="drawings")
    key = models.CharField(max_length=64, validators=[validate_client_id])
    tool = models.CharField(max_length=48)  # tool id, e.g. "trendline"
    name = models.CharField(max_length=120, blank=True, default="")
    instrument_id = models.CharField(max_length=64)
    anchors = models.JSONField(default=list)  # [{time, price}, ...]
    style = models.JSONField(default=dict)
    props = models.JSONField(default=dict, blank=True)
    visible = models.BooleanField(default=True)
    locked = models.BooleanField(default=False)
    group_id = models.CharField(max_length=64, null=True, blank=True)  # noqa: DJ001 - null means "not grouped"
    position = models.PositiveIntegerField(default=0)  # z-order: higher draws on top
    client_created_at = models.BigIntegerField(default=0)
    client_updated_at = models.BigIntegerField(default=0)

    class Meta:
        ordering = ["position", "id"]
        constraints = [models.UniqueConstraint(fields=["workspace", "key"], name="drawing_workspace_key_unique")]
        indexes = [models.Index(fields=["workspace", "instrument_id"], name="drawing_ws_instrument_idx")]
