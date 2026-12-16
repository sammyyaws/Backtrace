"""
Add Dukascopy to the provider registry: deep historical candles (forex since 2003, stock indices,
metals, oil) for replay and backtesting. History only. Its instruments ("dukascopy:EURUSD", ...) are
added by `manage.py sync_symbols`.
"""

from django.db import migrations

DUKASCOPY = {
    "code": "dukascopy",
    "name": "Dukascopy",
    "adapter": "dukascopy",
    "asset_classes": ["forex", "index", "commodity"],
    "supports_historical": True,
    "supports_live": False,
    "supports_ticks": False,
    "supports_ohlc": True,
    "requests_per_minute": 120,
    "max_subscriptions": 0,
    "priority": 30,
    "is_enabled": True,
    "attribution": "Historical data: Dukascopy Bank SA",
    "license_notes": "Public historical datafeed. Check storage and redistribution terms before public launch.",
}


def seed(apps, schema_editor):
    apps.get_model("marketdata", "Provider").objects.update_or_create(code=DUKASCOPY["code"], defaults=DUKASCOPY)


def unseed(apps, schema_editor):
    apps.get_model("marketdata", "Provider").objects.filter(code=DUKASCOPY["code"]).delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0006_reset_deriv_history_paused_bars")]
    operations = [migrations.RunPython(seed, unseed)]
