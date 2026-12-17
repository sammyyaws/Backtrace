from django.contrib import admin

from . import models

for m in (models.TradingAccount, models.Strategy, models.Setup, models.DailyJournal, models.MarketSession, models.Note, models.Screenshot):
    admin.site.register(m)


@admin.register(models.JournalTrade)
class JournalTradeAdmin(admin.ModelAdmin):
    list_display = ["key", "owner", "source", "symbol", "direction", "status", "entry_time", "net_pnl"]
    list_filter = ["source", "status", "direction"]
    search_fields = ["key", "symbol", "owner__email"]
    raw_id_fields = ["backtest_session", "backtest_position", "owner"]


@admin.register(models.MistakeCategory, models.EmotionCategory)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ["name", "owner"]
