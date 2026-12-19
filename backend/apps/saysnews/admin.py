"""
SaysNews administration (SRS v1.1 §14.1): every registry, source health, releases with their
revisions and history, and the raw documents behind them. Manual changes to a release are recorded
in its history with the admin's name (Django's admin log keeps the rest).
"""

from datetime import timedelta

from django import forms
from django.conf import settings
from django.contrib import admin, messages
from django.utils import timezone

from . import pipeline
from .adapters.registry import adapter_choices
from .models import (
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


@admin.register(Currency)
class CurrencyAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "is_quick_filter", "is_active", "display_order")
    list_editable = ("is_quick_filter", "is_active", "display_order")


@admin.register(Country)
class CountryAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "currency", "is_active", "display_order")
    list_editable = ("is_active", "display_order")
    list_filter = ("currency", "is_active")


@admin.register(Institution)
class InstitutionAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "kind", "country", "currency", "is_active")
    list_filter = ("kind", "country", "is_active")
    search_fields = ("code", "name", "abbreviation")


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "kind", "slug", "parent", "default_importance", "is_active", "display_order")
    list_editable = ("default_importance", "is_active", "display_order")
    list_filter = ("kind", "default_importance")


@admin.register(InstrumentLink)
class InstrumentLinkAdmin(admin.ModelAdmin):
    list_display = ("symbol", "currency", "category", "display_order")
    list_filter = ("currency", "category")
    search_fields = ("symbol",)


class SourceForm(forms.ModelForm):
    adapter = forms.ChoiceField(choices=adapter_choices, help_text="Adapters installed in apps/saysnews/adapters.")

    class Meta:
        model = Source
        fields = (
            "code",
            "name",
            "adapter",
            "kind",
            "institution",
            "base_url",
            "options",
            "auth_env",
            "requests_per_minute",
            "collection_interval_seconds",
            "content",
            "redistribution_allowed",
            "retention_days",
            "terms_url",
            "license_verified",
            "is_active",
        )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        current = self.instance.adapter if self.instance and self.instance.pk else ""
        choices = adapter_choices()
        if current and current not in dict(choices):
            choices.append((current, f"{current} (not installed yet)"))
        self.fields["adapter"].choices = choices


class PollingWindowInline(admin.StackedInline):
    model = PollingWindow
    fk_name = "source"
    extra = 0
    max_num = 1


@admin.register(Source)
class SourceAdmin(admin.ModelAdmin):
    form = SourceForm
    list_display = ("code", "name", "adapter", "kind", "content", "is_active", "status", "last_success_at", "last_failure_at")
    list_filter = ("is_active", "status", "kind", "content", "license_verified")
    search_fields = ("code", "name")
    readonly_fields = ("status", "status_detail", "last_attempt_at", "last_success_at", "last_failure_at", "created_at", "updated_at")
    inlines = [PollingWindowInline]
    actions = ["collect_latest", "collect_schedule"]

    def _run(self, request, queryset, kind):
        for source in queryset:
            result = pipeline.collect(
                source, kind, start=timezone.now(), end=timezone.now() + timedelta(days=settings.SAYSNEWS["SCHEDULE_DAYS_AHEAD"])
            )
            level = messages.SUCCESS if result.outcome != CollectionLog.Outcome.FAILED else messages.ERROR
            detail = f" ({result.errors[0]})" if result.errors else ""
            self.message_user(request, f"{source}: {result.outcome}, {result.changes} change(s){detail}", level)

    @admin.action(description="Fetch latest values now")
    def collect_latest(self, request, queryset):
        self._run(request, queryset, CollectionLog.Kind.LATEST)

    @admin.action(description="Fetch the release calendar now")
    def collect_schedule(self, request, queryset):
        self._run(request, queryset, CollectionLog.Kind.SCHEDULE)


class EventPollingWindowInline(PollingWindowInline):
    fk_name = "event"


@admin.register(EconomicEvent)
class EconomicEventAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "country", "currency", "category", "importance", "source", "is_active")
    list_filter = ("country", "currency", "category", "importance", "source", "is_active")
    search_fields = ("code", "name", "short_name")
    readonly_fields = ("created_at", "updated_at")
    inlines = [EventPollingWindowInline]


class ReleaseRevisionInline(admin.TabularInline):
    model = ReleaseRevision
    extra = 0
    can_delete = False
    readonly_fields = ("old_value", "new_value", "revised_at", "raw_payload")

    def has_add_permission(self, request, obj=None):
        return False


class ReleaseHistoryInline(admin.TabularInline):
    model = ReleaseHistory
    extra = 0
    can_delete = False
    readonly_fields = ("change", "old", "new", "changed_at", "changed_by")

    def has_add_permission(self, request, obj=None):
        return False


_TRACKED = (
    "scheduled_at",
    "status",
    "actual_value",
    "actual_text",
    "latest_value",
    "previous_value",
    "revised_previous_value",
    "forecast_value",
)


@admin.register(Release)
class ReleaseAdmin(admin.ModelAdmin):
    list_display = ("event", "reference_period", "scheduled_at", "status", "actual_value", "latest_value", "previous_value")
    list_filter = ("status", "event__country", "event__currency", "event__category")
    search_fields = ("event__code", "event__name", "reference_period")
    date_hierarchy = "scheduled_at"
    readonly_fields = ("original_scheduled_at", "raw_payload", "created_at", "updated_at")
    inlines = [ReleaseRevisionInline, ReleaseHistoryInline]

    def save_model(self, request, obj, form, change):
        before = Release.objects.filter(pk=obj.pk).values(*_TRACKED).first() if change else None
        super().save_model(request, obj, form, change)
        if before:
            changed = {k: v for k, v in before.items() if getattr(obj, k) != v}
            if changed:
                ReleaseHistory.objects.create(
                    release=obj,
                    change=ReleaseHistory.Change.CORRECTED,
                    old={k: str(v) if v is not None else None for k, v in changed.items()},
                    new={k: str(getattr(obj, k)) if getattr(obj, k) is not None else None for k in changed},
                    changed_at=timezone.now(),
                    changed_by=request.user.get_username(),
                )


@admin.register(RawPayload)
class RawPayloadAdmin(admin.ModelAdmin):
    list_display = ("source", "external_id", "status", "fetched_at", "published_at")
    list_filter = ("source", "status")
    search_fields = ("external_id",)
    readonly_fields = [f.name for f in RawPayload._meta.fields]
    actions = ["reprocess"]

    def has_add_permission(self, request):
        return False

    @admin.action(description="Parse again (after an adapter fix)")
    def reprocess(self, request, queryset):
        changes = failed = 0
        for raw in queryset.select_related("source"):
            try:
                changes += pipeline.apply_raw(raw)
            except Exception as exc:
                failed += 1
                self.message_user(request, f"{raw}: {exc}", messages.ERROR)
        self.message_user(request, f"{changes} change(s), {failed} failed.")


@admin.register(CollectionLog)
class CollectionLogAdmin(admin.ModelAdmin):
    list_display = ("source", "kind", "outcome", "records", "started_at", "finished_at")
    list_filter = ("source", "kind", "outcome")
    readonly_fields = [f.name for f in CollectionLog._meta.fields]

    def has_add_permission(self, request):
        return False
