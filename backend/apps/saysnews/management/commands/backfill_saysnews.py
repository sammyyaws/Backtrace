"""
Load history for a source's events (SRS v1.1 §4.4). Safe to run again: stored values are not duplicated,
so an interrupted backfill is resumed by running it again.

  manage.py backfill_saysnews --source fred                      every active event, from its history_start
  manage.py backfill_saysnews --source fred --event us-nfp --start 2015-01-01
"""

from datetime import UTC, datetime

from django.core.management.base import BaseCommand, CommandError

from apps.saysnews import pipeline
from apps.saysnews.models import EconomicEvent, Source


def _day(text: str | None):
    if not text:
        return None
    try:
        return datetime.fromisoformat(text).replace(tzinfo=UTC)
    except ValueError as exc:
        raise CommandError(f"{text!r} is not a date (use YYYY-MM-DD).") from exc


class Command(BaseCommand):
    help = "Backfill SaysNews release history from a source."

    def add_arguments(self, parser):
        parser.add_argument("--source", required=True)
        parser.add_argument("--event", action="append", help="Event code; repeat for several. Default: all of the source's events.")
        parser.add_argument("--start", help="First observation date, YYYY-MM-DD. Default: the source's history_start.")
        parser.add_argument("--end", help="Last observation date, YYYY-MM-DD.")

    def handle(self, *args, source, event=None, start=None, end=None, **options):
        row = Source.objects.filter(code=source).first()
        if row is None:
            raise CommandError(f"No source called {source!r}.")
        events = None
        if event:
            events = list(EconomicEvent.objects.filter(source=row, code__in=event))
            missing = set(event) - {e.code for e in events}
            if missing:
                raise CommandError(f"Not events of {source}: {', '.join(sorted(missing))}.")
        results = pipeline.backfill(row, events, start=_day(start), end=_day(end))
        for code, result in results.items():
            self.stdout.write(f"{code}: {result.outcome}, {result.changes} change(s)")
            for error in result.errors[:3]:
                self.stderr.write(f"  {error}")
