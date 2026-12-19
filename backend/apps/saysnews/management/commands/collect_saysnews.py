"""
Run SaysNews collections by hand, or keep them running without Celery.

  manage.py collect_saysnews --source fred                    latest values (new releases and revisions)
  manage.py collect_saysnews --source fred --kind schedule    release calendar, next SAYSNEWS_SCHEDULE_DAYS_AHEAD days
  manage.py collect_saysnews --loop                           every due source, forever (what Celery beat does)
"""

import time
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.saysnews import pipeline
from apps.saysnews.models import CollectionLog, Source


class Command(BaseCommand):
    help = "Collect SaysNews latest values or release calendars."

    def add_arguments(self, parser):
        parser.add_argument("--source", help="Source code, e.g. fred. Default: every due active source.")
        parser.add_argument("--kind", choices=["latest", "schedule"], default="latest")
        parser.add_argument("--loop", action="store_true", help="Keep running: latest values when due, calendars every few hours.")

    def handle(self, *args, source=None, kind="latest", loop=False, **options):
        if loop:
            return self._loop()
        if source:
            row = Source.objects.filter(code=source).first()
            if row is None:
                raise CommandError(f"No source called {source!r}.")
            sources = [row]
        else:
            sources = pipeline.due_sources(kind)
        if not sources:
            self.stdout.write("Nothing is due.")
        for row in sources:
            self._run(row, kind)

    def _run(self, source, kind):
        now = timezone.now()
        result = pipeline.collect(source, kind, start=now, end=now + timedelta(days=settings.SAYSNEWS["SCHEDULE_DAYS_AHEAD"]))
        line = f"{source.code} {kind}: {result.outcome}, {result.documents} document(s), {result.changes} change(s)"
        self.stdout.write(line)
        for error in result.errors[:5]:
            self.stderr.write(f"  {error}")

    def _loop(self):
        every = settings.SAYSNEWS["SCHEDULE_REFRESH_SECONDS"]
        last_schedule = 0.0
        self.stdout.write("Collecting SaysNews sources; Ctrl+C to stop.")
        while True:
            if time.monotonic() - last_schedule >= every:
                for source in pipeline.due_sources(CollectionLog.Kind.SCHEDULE):
                    self._run(source, CollectionLog.Kind.SCHEDULE)
                last_schedule = time.monotonic()
            for source in pipeline.due_sources(CollectionLog.Kind.LATEST):
                self._run(source, CollectionLog.Kind.LATEST)
            time.sleep(60)
