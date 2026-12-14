"""
Seed the provider registry from what the project already used: Binance (enabled) and the Mock provider
(disabled, development only). Every instrument with a provider gets a ProviderInstrument mapping, and a
starting preload universe is created for crypto. All of it is editable in the admin afterwards.
"""

from django.db import migrations

PROVIDERS = [
    {
        "code": "binance",
        "name": "Binance",
        "adapter": "binance",
        "asset_classes": ["crypto"],
        "supports_historical": True,
        "supports_live": True,
        "supports_ticks": False,
        "supports_ohlc": True,
        "requests_per_minute": 600,
        "max_subscriptions": 300,
        "priority": 10,
        "is_enabled": True,
        "attribution": "Market data: Binance",
        "license_notes": "Public market data endpoints. Check storage, display and redistribution terms before public launch.",
    },
    {
        "code": "mock",
        "name": "Mock (simulated)",
        "adapter": "mock",
        "asset_classes": ["crypto", "forex", "commodity", "index", "stock"],
        "supports_historical": True,
        "supports_live": True,
        "supports_ticks": False,
        "supports_ohlc": True,
        "requests_per_minute": 0,
        "max_subscriptions": 1000,
        "priority": 1000,
        "is_enabled": False,
        "license_verified": True,
        "allow_redistribution": True,
        "license_notes": "Generated data for development and tests. Never shown as a real market.",
    },
]

# (timeframe, days): the spec's example universe, applied to all active crypto instruments.
CRYPTO_PRELOAD = [("1m", 30), ("5m", 90), ("15m", 180), ("1H", 730), ("4H", 1095), ("1D", 1825), ("1W", 3650), ("1M", 3650)]


def seed(apps, schema_editor):
    Provider = apps.get_model("marketdata", "Provider")
    Listing = apps.get_model("marketdata", "ProviderInstrument")
    PreloadTarget = apps.get_model("marketdata", "PreloadTarget")
    Instrument = apps.get_model("instruments", "Instrument")
    for row in PROVIDERS:
        Provider.objects.update_or_create(code=row["code"], defaults=row)
    codes = set(Provider.objects.values_list("code", flat=True))
    for inst in Instrument.objects.all():
        if inst.provider in codes:
            Listing.objects.get_or_create(
                instrument=inst,
                provider_id=inst.provider,
                defaults={"provider_symbol": inst.provider_symbol, "priority": 10, "stream_always": inst.asset_class == "crypto"},
            )
    for priority, (tf, days) in enumerate(CRYPTO_PRELOAD):
        PreloadTarget.objects.get_or_create(asset_class="crypto", timeframe=tf, defaults={"lookback_days": days, "priority": 10 + priority})


def unseed(apps, schema_editor):
    apps.get_model("marketdata", "PreloadTarget").objects.all().delete()
    apps.get_model("marketdata", "ProviderInstrument").objects.all().delete()
    apps.get_model("marketdata", "Provider").objects.filter(code__in=[p["code"] for p in PROVIDERS]).delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0001_initial"), ("instruments", "0002_seed_catalog")]
    operations = [migrations.RunPython(seed, unseed)]
