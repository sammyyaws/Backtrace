"""
Forget what was recorded as fetched from Deriv, so the missing parts are asked for again.

Deriv cuts every history request to 5000 bars, and a reply covering a closed market (nights and weekends
on stock indices) holds fewer than that. Such a short reply was taken to mean "nothing more up to the end
of the range", so everything after the first window was marked as fetched without being asked for: gaps
in the charts, and older history that was never requested. The stored candles are kept; reads and
backfills fetch the rest again and replace bars that were built from incomplete data.
"""

from django.db import migrations


def reset(apps, schema_editor):
    for model in ("DataCoverage", "BackfillJob", "DataQualityIssue"):
        apps.get_model("marketdata", model).objects.filter(provider_id="deriv").delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0007_seed_dukascopy")]
    operations = [migrations.RunPython(reset, migrations.RunPython.noop)]
