from django.contrib import admin

from .models import Instrument


@admin.register(Instrument)
class InstrumentAdmin(admin.ModelAdmin):
    list_display = ["id", "symbol", "name", "asset_class", "provider", "status", "sort_order"]
    list_filter = ["asset_class", "provider", "status"]
    search_fields = ["id", "symbol", "name"]
