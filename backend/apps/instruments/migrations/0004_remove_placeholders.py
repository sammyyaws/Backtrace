"""
Remove the placeholder instruments ("unassigned:EURUSD", "unassigned:US30", ...). They were listed
before any forex or index provider existed and never had data; Deriv lists the real symbols now
(`manage.py sync_symbols`). Watchlist entries holding them go with them.
"""

from django.db import migrations


def remove(apps, schema_editor):
    apps.get_model("instruments", "Instrument").objects.filter(provider="unassigned").delete()


class Migration(migrations.Migration):
    dependencies = [("instruments", "0003_synthetic_asset_class"), ("watchlists", "0001_initial"), ("marketdata", "0003_seed_deriv")]
    operations = [migrations.RunPython(remove, migrations.RunPython.noop)]
