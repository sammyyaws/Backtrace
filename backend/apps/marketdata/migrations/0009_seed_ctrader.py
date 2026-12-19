"""
Add cTrader (Spotware Open API) to the provider registry: a cTrader broker's forex, metals, energy,
indices and crypto, with years of history and live prices. It works once CTRADER_* is set in
backend/.env; its instruments ("ctrader:EURUSD", ...) are added by `manage.py sync_symbols`.
"""

from django.db import migrations

CTRADER = {
    "code": "ctrader",
    "name": "cTrader",
    "adapter": "ctrader",
    "asset_classes": ["forex", "index", "commodity", "crypto"],
    "supports_historical": True,
    "supports_live": True,
    "supports_ticks": False,
    "supports_ohlc": True,
    "requests_per_minute": 240,
    "max_subscriptions": 200,
    "priority": 15,
    "is_enabled": True,
    "attribution": "Prices: cTrader (Spotware) via the connected broker account",
    "license_notes": "cTrader Open API with the operator's own account for now. Per-user connections before public launch.",
}


def seed(apps, schema_editor):
    apps.get_model("marketdata", "Provider").objects.update_or_create(code=CTRADER["code"], defaults=CTRADER)


def unseed(apps, schema_editor):
    apps.get_model("marketdata", "Provider").objects.filter(code=CTRADER["code"]).delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0008_refetch_deriv_coverage")]
    operations = [migrations.RunPython(seed, unseed)]
