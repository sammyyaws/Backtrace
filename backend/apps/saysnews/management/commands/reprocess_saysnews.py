"""
Parse stored raw payloads again, e.g. after an adapter or normalisation fix. Nothing is fetched.

  manage.py reprocess_saysnews --source fred            failed documents of one source
  manage.py reprocess_saysnews --source fred --all      every stored document of that source
"""

from django.core.management.base import BaseCommand, CommandError

from apps.saysnews import pipeline
from apps.saysnews.adapters import registry
from apps.saysnews.adapters.base import SourceError
from apps.saysnews.models import RawPayload, Source


class Command(BaseCommand):
    help = "Rebuild SaysNews records from stored raw payloads."

    def add_arguments(self, parser):
        parser.add_argument("--source", required=True, help="Source code, e.g. fred.")
        parser.add_argument("--all", action="store_true", help="Every stored document, not only failed ones.")

    def handle(self, *args, source: str, all: bool = False, **options):  # noqa: A002 - the option is called --all
        row = Source.objects.filter(code=source).first()
        if row is None:
            raise CommandError(f"No source called {source!r}.")
        try:
            adapter = registry.build(row)
        except SourceError as exc:
            raise CommandError(str(exc)) from exc
        raws = RawPayload.objects.filter(source=row).order_by("fetched_at", "id")
        if not all:
            raws = raws.filter(status=RawPayload.Status.FAILED)
        ids = list(raws.values_list("id", flat=True))
        changes = failed = 0
        for raw in RawPayload.objects.filter(id__in=ids).select_related("source").order_by("fetched_at", "id").iterator():
            try:
                changes += pipeline.apply_raw(raw, adapter)
            except Exception as exc:
                failed += 1
                self.stderr.write(f"{raw.external_id}: {exc}")
        self.stdout.write(f"Reprocessed {len(ids)} document(s): {changes} change(s), {failed} failed.")
