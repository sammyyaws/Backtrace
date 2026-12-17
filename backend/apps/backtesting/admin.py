from django.contrib import admin

from .models import BacktestExecution, BacktestOrder, BacktestPosition, BacktestSession, SessionSymbol


class SessionSymbolInline(admin.TabularInline):
    model = SessionSymbol
    extra = 0


@admin.register(BacktestSession)
class BacktestSessionAdmin(admin.ModelAdmin):
    list_display = ["name", "owner", "status", "start_time", "current_time", "updated_at"]
    list_filter = ["status"]
    search_fields = ["name", "owner__email"]
    inlines = [SessionSymbolInline]


@admin.register(BacktestPosition)
class BacktestPositionAdmin(admin.ModelAdmin):
    list_display = ["number", "session", "instrument", "side", "status", "entry_price", "quantity", "gross_pnl", "opened_at"]
    list_filter = ["status", "side"]
    raw_id_fields = ["session"]


@admin.register(BacktestOrder)
class BacktestOrderAdmin(admin.ModelAdmin):
    list_display = ["key", "session", "instrument", "type", "side", "quantity", "price", "status", "placed_at"]
    list_filter = ["status", "type"]
    raw_id_fields = ["session", "position", "add_to"]


@admin.register(BacktestExecution)
class BacktestExecutionAdmin(admin.ModelAdmin):
    list_display = ["session", "position", "kind", "side", "price", "quantity", "pnl", "executed_at"]
    list_filter = ["kind"]
    raw_id_fields = ["session", "position", "order"]
