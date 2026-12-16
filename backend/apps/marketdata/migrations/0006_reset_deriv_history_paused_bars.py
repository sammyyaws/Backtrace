"""
Clear the stored Deriv history again: candles from Deriv's paused hours that still move a point or two
were kept by the previous rule. Fetched again on demand without them.
"""

from django.db import migrations


def reset(apps, schema_editor):
    for model in ("Candle", "DataCoverage", "BackfillJob", "DataQualityIssue"):
        apps.get_model("marketdata", model).objects.filter(provider_id="deriv").delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0005_reset_deriv_history_again")]
    operations = [migrations.RunPython(reset, migrations.RunPython.noop)]
