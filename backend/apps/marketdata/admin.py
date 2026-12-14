"""
Data Engine administration (spec §19): providers and credentials, instrument mappings, coverage,
backfills (including manual ones), the preload universe, feed events and data quality.
"""

import json
import time
from datetime import UTC, datetime

from django import forms
from django.contrib import admin, messages
from django.utils import timezone
from django.utils.html import format_html

from apps.instruments.admin import InstrumentAdmin
from apps.instruments.models import Instrument

from . import jobs
from .live import state
from .models import BackfillJob, DataCoverage, DataQualityIssue, FeedEvent, PreloadTarget, Provider, ProviderInstrument
from .providers.registry import adapter_choices
from .timeframes import bucket_start


def _ts(value: int | None) -> str:
    return "—" if value is None else datetime.fromtimestamp(value, UTC).strftime("%Y-%m-%d %H:%M")


_NOT_IN_FORM = ("credentials_encrypted", "created_at", "updated_at")


class ProviderForm(forms.ModelForm):
    adapter = forms.ChoiceField(choices=adapter_choices)
    new_credentials = forms.CharField(
        required=False,
        widget=forms.Textarea(attrs={"rows": 3, "autocomplete": "off"}),
        help_text='JSON, e.g. {"api_key": "...", "api_secret": "..."}. Stored encrypted and never shown again. '
        "Leave blank to keep the current credentials; enter {} to remove them.",
    )

    class Meta:
        model = Provider
        fields = [f.name for f in Provider._meta.fields if f.editable and f.name not in _NOT_IN_FORM]

    def clean_new_credentials(self):
        raw = self.cleaned_data["new_credentials"].strip()
        if not raw:
            return None
        try:
            value = json.loads(raw)
        except ValueError as exc:
            raise forms.ValidationError("Enter valid JSON.") from exc
        if not isinstance(value, dict):
            raise forms.ValidationError("Enter a JSON object.")
        return value

    def save(self, commit=True):
        provider = super().save(commit=False)
        creds = self.cleaned_data.get("new_credentials")
        if creds is not None:
            provider.credentials = creds
        if commit:
            provider.save()
        return provider


class ListingInline(admin.TabularInline):
    model = ProviderInstrument
    extra = 0
    fields = ["instrument", "provider", "provider_symbol", "is_active", "priority", "stream_always", "timeframes", "last_verified_at"]
    autocomplete_fields = ["instrument"]


@admin.register(Provider)
class ProviderAdmin(admin.ModelAdmin):
    form = ProviderForm
    list_display = [
        "code",
        "name",
        "adapter",
        "is_enabled",
        "status_badge",
        "priority",
        "license_verified",
        "allow_storage",
        "credentials_set",
        "live_feed",
    ]
    list_filter = ["is_enabled", "status", "license_verified"]
    search_fields = ["code", "name"]
    readonly_fields = ["status", "status_detail", "status_changed_at", "credentials_set", "created_at", "updated_at"]
    inlines = [ListingInline]
    actions = ["enable", "disable", "reset_status"]
    fieldsets = [
        (None, {"fields": ["code", "name", "adapter", "is_enabled", "priority"]}),
        (
            "Connection",
            {"fields": ["rest_url", "ws_url", "new_credentials", "credentials_set", "requests_per_minute", "max_subscriptions"]},
        ),
        (
            "Capabilities",
            {"fields": ["asset_classes", "timeframes", "supports_historical", "supports_live", "supports_ticks", "supports_ohlc"]},
        ),
        (
            "Licensing",
            {
                "fields": [
                    "license_verified",
                    "allow_storage",
                    "allow_public_display",
                    "allow_redistribution",
                    "retention_days",
                    "attribution",
                    "license_notes",
                ]
            },
        ),
        ("Health", {"fields": ["status", "status_detail", "status_changed_at", "created_at", "updated_at"]}),
    ]

    @admin.display(boolean=True, description="Credentials")
    def credentials_set(self, obj):
        return obj.has_credentials

    @admin.display(description="Status")
    def status_badge(self, obj):
        colour = {"connected": "#1a7f37", "degraded": "#b35900", "down": "#cf222e"}.get(obj.status, "#666")
        return format_html('<b style="color:{}">{}</b>', colour, obj.status)

    @admin.display(description="Live feed")
    def live_feed(self, obj):
        feed = state.feed_status(obj.code)
        if not feed or time.time() - feed.get("at", 0) > 30:
            return "—"
        return f"{len(feed.get('symbols', []))} symbols, last message {feed.get('lastMessageAgo')}s ago"

    @admin.action(description="Enable selected providers")
    def enable(self, request, queryset):
        for p in queryset:
            p.is_enabled = True
            p.save()

    @admin.action(description="Disable selected providers")
    def disable(self, request, queryset):
        for p in queryset:
            p.is_enabled = False
            p.save()

    @admin.action(description="Reset health to unknown")
    def reset_status(self, request, queryset):
        for p in queryset:
            p.set_status(Provider.Status.UNKNOWN, "Reset by an admin")


@admin.register(ProviderInstrument)
class ProviderInstrumentAdmin(admin.ModelAdmin):
    list_display = ["instrument", "provider", "provider_symbol", "is_active", "priority", "stream_always", "last_verified_at"]
    list_filter = ["provider", "is_active", "stream_always"]
    search_fields = ["instrument__id", "instrument__symbol", "provider_symbol"]
    autocomplete_fields = ["instrument"]
    list_editable = ["is_active", "priority", "stream_always"]


# Show an instrument's provider mappings on the instrument page.
admin.site.unregister(Instrument)


@admin.register(Instrument)
class InstrumentWithListingsAdmin(InstrumentAdmin):
    inlines = [ListingInline]


@admin.register(DataCoverage)
class DataCoverageAdmin(admin.ModelAdmin):
    list_display = [
        "instrument",
        "timeframe",
        "provider",
        "start",
        "end",
        "candle_count",
        "gap_count",
        "backfill_status",
        "quality_status",
        "last_ingested_at",
    ]
    list_filter = ["provider", "timeframe", "backfill_status", "quality_status"]
    search_fields = ["instrument__id", "instrument__symbol"]
    readonly_fields = [f.name for f in DataCoverage._meta.fields]
    actions = ["fill_gaps", "extend_one_year", "extend_five_years", "recount"]

    def has_add_permission(self, request):
        return False

    @admin.display(description="From")
    def start(self, obj):
        return _ts(obj.first_time)

    @admin.display(description="To")
    def end(self, obj):
        return _ts(obj.last_time)

    @admin.display(description="Gaps")
    def gap_count(self, obj):
        return len(obj.gaps)

    def _listing(self, cov):
        return cov.provider.listings.select_related("instrument", "provider").filter(instrument_id=cov.instrument_id).first()

    @admin.action(description="Backfill gaps")
    def fill_gaps(self, request, queryset):
        queued = sum(jobs.scan_gaps(cov)["queued"] for cov in queryset)
        self.message_user(request, f"Queued {queued} backfill(s).", messages.SUCCESS)

    def _extend(self, request, queryset, days):
        n = sum(
            1 for cov in queryset if (listing := self._listing(cov)) and jobs.extend_backwards(listing, cov.timeframe, days, priority=40)
        )
        self.message_user(request, f"Queued {n} job(s) to extend history by {days} days.", messages.SUCCESS)

    @admin.action(description="Extend history 1 year back")
    def extend_one_year(self, request, queryset):
        self._extend(request, queryset, 365)

    @admin.action(description="Extend history 5 years back")
    def extend_five_years(self, request, queryset):
        self._extend(request, queryset, 5 * 365)

    @admin.action(description="Recount stored candles")
    def recount(self, request, queryset):
        from .repository import refresh_count

        for cov in queryset:
            refresh_count(cov)


class BackfillForm(forms.ModelForm):
    """Manual backfills are entered as UTC dates rather than Unix seconds."""

    start_at = forms.DateTimeField(help_text="UTC", label="From")
    end_at = forms.DateTimeField(help_text="UTC", label="To", required=False)

    class Meta:
        model = BackfillJob
        fields = ["instrument", "provider", "timeframe", "priority"]

    def clean(self):
        data = super().clean()
        start, end = data.get("start_at"), data.get("end_at") or timezone.now()
        if start and start >= end:
            raise forms.ValidationError("'From' must be before 'To'.")
        inst, provider = data.get("instrument"), data.get("provider")
        if inst and provider and not ProviderInstrument.objects.filter(instrument=inst, provider=provider, is_active=True).exists():
            raise forms.ValidationError("That provider has no active mapping for this instrument.")
        return data


@admin.register(BackfillJob)
class BackfillJobAdmin(admin.ModelAdmin):
    list_display = [
        "id",
        "instrument",
        "timeframe",
        "provider",
        "reason",
        "range",
        "status",
        "progress_pct",
        "attempts",
        "stored_count",
        "created_at",
    ]
    list_filter = ["status", "reason", "provider", "timeframe"]
    search_fields = ["instrument__id"]
    actions = ["retry", "cancel"]

    def get_form(self, request, obj=None, **kwargs):
        if obj is None:
            kwargs["form"] = BackfillForm
        return super().get_form(request, obj, **kwargs)

    def get_readonly_fields(self, request, obj=None):
        return [f.name for f in BackfillJob._meta.fields] if obj else []

    def save_model(self, request, obj, form, change):
        if change:
            return
        listing = ProviderInstrument.objects.select_related("instrument", "provider").get(instrument=obj.instrument, provider=obj.provider)
        start = int(form.cleaned_data["start_at"].timestamp())
        end = int((form.cleaned_data.get("end_at") or timezone.now()).timestamp())
        job = jobs.enqueue(
            listing, obj.timeframe, bucket_start(start, obj.timeframe), end, reason=BackfillJob.Reason.MANUAL, priority=obj.priority
        )
        if job is None:
            messages.warning(request, "That range is already covered or queued.")
        obj.pk = job.pk if job else None

    def response_add(self, request, obj, post_url_continue=None):
        from django.http import HttpResponseRedirect
        from django.urls import reverse

        return HttpResponseRedirect(reverse("admin:marketdata_backfilljob_changelist"))

    @admin.display(description="Range")
    def range(self, obj):
        return f"{_ts(obj.start)} → {_ts(obj.end)}"

    @admin.display(description="Progress")
    def progress_pct(self, obj):
        return f"{obj.progress:.0%}"

    @admin.action(description="Retry now")
    def retry(self, request, queryset):
        n = queryset.filter(status__in=[BackfillJob.Status.FAILED, BackfillJob.Status.QUEUED, BackfillJob.Status.CANCELLED]).update(
            status=BackfillJob.Status.QUEUED, next_attempt_at=timezone.now(), attempts=0, error=""
        )
        self.message_user(request, f"{n} job(s) queued.")

    @admin.action(description="Cancel")
    def cancel(self, request, queryset):
        n = queryset.filter(status__in=[BackfillJob.Status.QUEUED, BackfillJob.Status.RUNNING]).update(status=BackfillJob.Status.CANCELLED)
        self.message_user(request, f"{n} job(s) cancelled.")


@admin.register(PreloadTarget)
class PreloadTargetAdmin(admin.ModelAdmin):
    list_display = ["__str__", "instrument", "asset_class", "timeframe", "lookback_days", "grow_backwards", "priority", "is_enabled"]
    list_filter = ["is_enabled", "timeframe", "asset_class"]
    list_editable = ["lookback_days", "grow_backwards", "priority", "is_enabled"]
    autocomplete_fields = ["instrument"]
    actions = ["plan_now"]

    @admin.action(description="Queue missing history now (all enabled targets)")
    def plan_now(self, request, queryset):
        self.message_user(request, f"Queued {jobs.plan_preload()} job(s).")


@admin.register(FeedEvent)
class FeedEventAdmin(admin.ModelAdmin):
    list_display = ["created_at", "provider", "kind", "instrument", "detail"]
    list_filter = ["provider", "kind"]
    readonly_fields = [f.name for f in FeedEvent._meta.fields]

    def has_add_permission(self, request):
        return False


@admin.register(DataQualityIssue)
class DataQualityIssueAdmin(admin.ModelAdmin):
    list_display = ["last_seen", "instrument", "timeframe", "provider", "kind", "bar_time", "count", "detail", "resolved"]
    list_filter = ["kind", "resolved", "provider", "timeframe"]
    search_fields = ["instrument__id", "detail"]
    actions = ["mark_resolved"]
    readonly_fields = ["instrument", "provider", "timeframe", "kind", "time", "detail", "count", "first_seen", "last_seen"]

    def has_add_permission(self, request):
        return False

    @admin.display(description="Bar")
    def bar_time(self, obj):
        return _ts(obj.time)

    @admin.action(description="Mark resolved")
    def mark_resolved(self, request, queryset):
        queryset.update(resolved=True)
