"""Celery tasks. Thin wrappers around pipeline.py; the beat schedule is in settings (CELERY_BEAT_SCHEDULE)."""

from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.utils import timezone

from . import pipeline
from .models import CollectionLog, Source


@shared_task(name="saysnews.collect_source")
def collect_source(code: str, kind: str) -> str | None:
    source = Source.objects.filter(code=code, is_active=True).first()
    if source is None:
        return None
    now = timezone.now()
    days = settings.SAYSNEWS["SCHEDULE_DAYS_AHEAD"]
    return pipeline.collect(source, kind, start=now, end=now + timedelta(days=days)).outcome


@shared_task(name="saysnews.dispatch_latest")
def dispatch_latest() -> int:
    """Queue a latest-values run for every source whose interval has passed."""
    sources = pipeline.due_sources(CollectionLog.Kind.LATEST)
    for source in sources:
        collect_source.delay(source.code, CollectionLog.Kind.LATEST)
    return len(sources)


@shared_task(name="saysnews.refresh_schedules")
def refresh_schedules() -> int:
    sources = pipeline.due_sources(CollectionLog.Kind.SCHEDULE)
    for source in sources:
        collect_source.delay(source.code, CollectionLog.Kind.SCHEDULE)
    return len(sources)
