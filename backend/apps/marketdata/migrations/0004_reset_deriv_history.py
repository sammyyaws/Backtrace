"""
Forget the Deriv history stored so far. Some of it was fetched with windows larger than one Deriv reply
(their start was missing but recorded as covered) and some holds Deriv's flat "no trading" bars.
Nothing is lost: it is fetched again, correctly, the next time a chart asks for it.
"""

from django.db import migrations


def reset(apps, schema_editor):
    for model in ("Candle", "DataCoverage", "BackfillJob", "DataQualityIssue"):
        apps.get_model("marketdata", model).objects.filter(provider_id="deriv").delete()


class Migration(migrations.Migration):
    dependencies = [("marketdata", "0003_seed_deriv")]
    operations = [migrations.RunPython(reset, migrations.RunPython.noop)]
