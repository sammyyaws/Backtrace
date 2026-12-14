from django.db import migrations


def seed(apps, schema_editor):
    from apps.instruments.catalog import sync_catalog

    sync_catalog(apps.get_model("instruments", "Instrument"))


class Migration(migrations.Migration):
    dependencies = [("instruments", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
