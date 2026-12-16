"""
Add Deriv to the provider registry (synthetic indices, plus forex, stock indices and commodities).
Its symbols are brought into the catalog by `manage.py sync_symbols --provider deriv` (needs network,
so it isn't done here) and refreshed daily by Celery beat.
"""

from django.db import migrations

DERIV = {
    "code": "deriv",
    "name": "Deriv",
    "adapter": "deriv",
    "asset_classes": ["synthetic", "forex", "index", "commodity"],
    "supports_historical": True,
    "supports_live": True,
    "supports_ticks": True,
    "supports_ohlc": True,
    "requests_per_minute": 200,  # Deriv allows about 220 a minute per IP for market data
    "max_subscriptions": 100,
    "priority": 20,
    "is_enabled": True,
    "attribution": "Market data: Deriv",
    "license_notes": "Public market data API. Check storage, display and redistribution terms before public launch.",
}


def seed(apps, schema_editor):
    apps.get_model("marketdata", "Provider").objects.update_or_create(code=DERIV["code"], defaults=DERIV)


def unseed(apps, schema_editor):
    apps.get_model("marketdata", "Provider").objects.filter(code=DERIV["code"]).delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0002_seed_providers"), ("instruments", "0003_synthetic_asset_class")]
    operations = [migrations.RunPython(seed, unseed)]
