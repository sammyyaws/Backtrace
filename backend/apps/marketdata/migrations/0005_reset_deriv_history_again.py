"""
Clear the stored Deriv history once more: the flat bars Deriv sends while a market is paused were only
dropped when they repeated the previous close, but they also come at other prices. It is fetched again
on demand without them.
"""

from django.db import migrations


def reset(apps, schema_editor):
    for model in ("Candle", "DataCoverage", "BackfillJob", "DataQualityIssue"):
        apps.get_model("marketdata", model).objects.filter(provider_id="deriv").delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0004_reset_deriv_history")]
    operations = [migrations.RunPython(reset, migrations.RunPython.noop)]
