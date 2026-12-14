from django.contrib import admin

from .models import Chart, Drawing, Indicator, Workspace


class ChartInline(admin.TabularInline):
    model = Chart
    extra = 0
    fields = ["key", "instrument_id", "timeframe", "chart_type", "price_scale_mode"]


@admin.register(Workspace)
class WorkspaceAdmin(admin.ModelAdmin):
    list_display = ["name", "key", "owner", "version", "updated_at"]
    search_fields = ["name", "key", "owner__email"]
    raw_id_fields = ["owner", "active_watchlist"]
    inlines = [ChartInline]


@admin.register(Drawing)
class DrawingAdmin(admin.ModelAdmin):
    list_display = ["key", "tool", "instrument_id", "workspace", "updated_at"]
    list_filter = ["tool"]
    search_fields = ["key", "workspace__name", "workspace__owner__email"]
    raw_id_fields = ["workspace"]


@admin.register(Indicator)
class IndicatorAdmin(admin.ModelAdmin):
    list_display = ["key", "type", "chart", "updated_at"]
    list_filter = ["type"]
    raw_id_fields = ["chart"]
