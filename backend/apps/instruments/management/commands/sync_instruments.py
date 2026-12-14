from django.core.management.base import BaseCommand

from apps.instruments.catalog import sync_catalog
from apps.instruments.models import Instrument


class Command(BaseCommand):
    help = "Add or update the seed instrument catalog (apps/instruments/catalog.py)."

    def handle(self, *args, **options):
        count = sync_catalog(Instrument)
        self.stdout.write(self.style.SUCCESS(f"{count} instruments in sync."))
