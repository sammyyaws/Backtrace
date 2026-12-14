from django.core.management.base import BaseCommand

from apps.marketdata import jobs


class Command(BaseCommand):
    help = "Find missing history: queue backfills for unfetched holes, record provider gaps as quality issues."

    def handle(self, *args, **options):
        result = jobs.scan_gaps()
        self.stdout.write(f"Queued {result['queued']} backfill(s); {result['holes']} provider hole(s) recorded.")
