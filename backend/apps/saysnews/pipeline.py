"""
The SaysNews pipeline (SRS v1.1 §4, §7, §14.2): fetch -> keep raw -> parse -> normalise -> store.

  collect(source, kind, ...)       run one collection for a source, logged in CollectionLog
  apply_raw(raw, adapter=None)     parse a stored RawPayload and store what it holds (also used to reprocess)
  store_schedule(event, item, ...) create or move a scheduled release
  store_observation(event, ...)    record a published value: first publication, or a revision

Rules:
  - Every fetched document is kept before parsing. The same document twice is stored once and applied
    once (RawPayload is unique on source, external id and fingerprint).
  - `actual_value` is the value as first published and never changes. Later values are ReleaseRevision
    rows and update `latest_value`, so a backtest can show what traders saw at the time.
  - A failing document is marked failed with its error; the rest of the run carries on. A failing source
    is marked on its row; other sources are not affected.
"""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass, field
from datetime import datetime

from django.db import transaction
from django.utils import timezone

from . import normalise
from .adapters import registry
from .adapters.base import Document, Observation, ScheduledRelease, SourceAdapter, SourceError
from .models import CollectionLog, EconomicEvent, RawPayload, Release, ReleaseHistory, ReleaseRevision, Source

log = logging.getLogger(__name__)

_PUBLISHED = (Release.Status.RELEASED, Release.Status.REVISED)


@dataclass
class CollectionResult:
    outcome: str
    documents: int = 0
    changes: int = 0
    failed_documents: int = 0
    warning_count: int = 0
    errors: list[str] = field(default_factory=list)


# --------------------------------------------------------------------------- raw layer


def fingerprint(payload) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


def keep_raw(source: Source, document: Document, now: datetime | None = None) -> tuple[RawPayload, bool]:
    """Store a fetched document unless the same one is already stored. Returns (row, created)."""
    published = normalise.to_utc(document.published_at) if document.published_at else None
    return RawPayload.objects.get_or_create(
        source=source,
        external_id=document.external_id[:200],
        fingerprint=fingerprint(document.payload),
        defaults={"url": document.url[:500], "payload": document.payload, "fetched_at": now or timezone.now(), "published_at": published},
    )


# --------------------------------------------------------------------------- storing


def _history(release: Release, change: str, old, new, when: datetime, by: str = "system") -> None:
    ReleaseHistory.objects.create(release=release, change=change, old=old, new=new, changed_at=when, changed_by=by)


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def store_schedule(event: EconomicEvent, item: ScheduledRelease, now: datetime | None = None) -> bool:
    """Create or move a scheduled release. Returns True when something changed."""
    now = now or timezone.now()
    period = normalise.clean_period(item.reference_period)
    when = normalise.to_utc(item.scheduled_at)
    with transaction.atomic():
        release, created = Release.objects.select_for_update().get_or_create(
            event=event, reference_period=period, defaults={"scheduled_at": when, "original_scheduled_at": when}
        )
        if created:
            _history(release, ReleaseHistory.Change.SCHEDULED, None, {"scheduled_at": _iso(when)}, now)
            if item.cancelled:
                release.status = Release.Status.CANCELLED
                release.save(update_fields=["status", "updated_at"])
            return True
        if release.status in _PUBLISHED:
            return False  # a published release keeps the time it came out
        if item.cancelled:
            if release.status == Release.Status.CANCELLED:
                return False
            _history(release, ReleaseHistory.Change.STATUS, release.status, Release.Status.CANCELLED, now)
            release.status = Release.Status.CANCELLED
            release.save(update_fields=["status", "updated_at"])
            return True
        changed = []
        if release.scheduled_at != when:
            _history(
                release, ReleaseHistory.Change.RESCHEDULED, {"scheduled_at": _iso(release.scheduled_at)}, {"scheduled_at": _iso(when)}, now
            )
            release.scheduled_at = when
            changed.append("scheduled_at")
            if release.original_scheduled_at is None:
                release.original_scheduled_at = when
                changed.append("original_scheduled_at")
        if release.status in (Release.Status.POSTPONED, Release.Status.CANCELLED):
            _history(release, ReleaseHistory.Change.STATUS, release.status, Release.Status.SCHEDULED, now)
            release.status = Release.Status.SCHEDULED
            changed.append("status")
        if changed:
            release.save(update_fields=[*changed, "updated_at"])
        return bool(changed)


def store_observation(event: EconomicEvent, obs: Observation, raw: RawPayload | None = None, now: datetime | None = None) -> bool:
    """Record a published value. The first value for a period is its actual; a different later value is a
    revision. Returns True when something changed."""
    now = now or timezone.now()
    period = normalise.clean_period(obs.reference_period)
    value = normalise.to_decimal(obs.value, event)
    text = (obs.text or "").strip()[:120]
    if value is None and not text:
        return False
    when = normalise.to_utc(obs.vintage_at) if obs.vintage_at else (raw.published_at if raw and raw.published_at else now)

    with transaction.atomic():
        release, _ = Release.objects.select_for_update().get_or_create(event=event, reference_period=period)

        if release.actual_value is None and not release.actual_text:
            old_status = release.status
            release.actual_value = value
            release.latest_value = value
            release.actual_text = text
            release.released_at = when
            release.status = Release.Status.RELEASED
            release.raw_payload = raw
            prior = (
                Release.objects.filter(event=event, reference_period__lt=period, actual_value__isnull=False)
                .order_by("-reference_period")
                .first()
            )
            if prior is not None:
                release.previous_value = prior.actual_value
                known = _value_known_at(prior, when)
                release.revised_previous_value = known if known != prior.actual_value else None
            release.save()
            if old_status != release.status:
                _history(release, ReleaseHistory.Change.STATUS, old_status, release.status, now)
            return True

        if value is None or value == release.latest_value:
            return False

        ReleaseRevision.objects.create(release=release, old_value=release.latest_value, new_value=value, revised_at=when, raw_payload=raw)
        release.latest_value = value
        if release.status != Release.Status.REVISED:
            _history(release, ReleaseHistory.Change.STATUS, release.status, Release.Status.REVISED, now)
            release.status = Release.Status.REVISED
        release.save(update_fields=["latest_value", "status", "updated_at"])

        # A revision published by the time the next release came out is what traders saw as its "revised previous".
        following = (
            Release.objects.select_for_update()
            .filter(event=event, reference_period__gt=period, released_at__isnull=False)
            .order_by("reference_period")
            .first()
        )
        if following is not None and when <= following.released_at:
            known = _value_known_at(release, following.released_at)
            following.revised_previous_value = known if known != release.actual_value else None
            following.save(update_fields=["revised_previous_value", "updated_at"])
        return True


def _value_known_at(release: Release, moment: datetime):
    """The release's value as it stood at `moment`: its first value, or the last revision published by then."""
    revision = release.revisions.filter(revised_at__lte=moment).order_by("-revised_at", "-id").first()
    return revision.new_value if revision is not None else release.actual_value


# --------------------------------------------------------------------------- applying documents


def apply_raw(raw: RawPayload, adapter: SourceAdapter | None = None, now: datetime | None = None) -> int:
    """Parse one stored document and store its records. Returns the number of changes. A failure marks
    the document failed (with its error) and raises."""
    adapter = adapter or registry.build(raw.source)
    events = {e.code: e for e in EconomicEvent.objects.filter(source=raw.source).select_related("category")}
    document = Document(external_id=raw.external_id, payload=raw.payload, url=raw.url, published_at=raw.published_at)
    try:
        items = adapter.parse(document, events.values())
        changes = 0
        with transaction.atomic():
            for item in items:
                event = events.get(item.event_code)
                if event is None or not event.is_active:
                    continue  # the source publishes more than SaysNews is set up to show
                if isinstance(item, ScheduledRelease):
                    changes += store_schedule(event, item, now)
                elif isinstance(item, Observation):
                    changes += store_observation(event, item, raw, now)
    except Exception as exc:
        RawPayload.objects.filter(pk=raw.pk).update(status=RawPayload.Status.FAILED, error=f"{type(exc).__name__}: {exc}"[:2000])
        raise
    RawPayload.objects.filter(pk=raw.pk).update(status=RawPayload.Status.PROCESSED, error="")
    return changes


# --------------------------------------------------------------------------- collection runs


def collect(source: Source, kind: str, *, start: datetime | None = None, end: datetime | None = None, event=None) -> CollectionResult:
    """One collection run for one source. Never raises for source or document problems: they are logged
    on the run, the document and the source row."""
    now = timezone.now()
    entry = CollectionLog.objects.create(source=source, kind=kind, started_at=now)
    result = CollectionResult(outcome=CollectionLog.Outcome.OK)
    try:
        adapter = registry.build(source)
        events = list(source.events.filter(is_active=True)) if event is None else [event]
        if kind == CollectionLog.Kind.SCHEDULE:
            documents = adapter.fetch_schedule(events, start, end)
        elif kind == CollectionLog.Kind.LATEST:
            documents = adapter.fetch_latest(events)
        elif kind == CollectionLog.Kind.HISTORY:
            if event is None:
                raise SourceError("A history run needs an event.")
            documents = adapter.fetch_history(event, start, end)
        else:
            raise SourceError(f"Unknown collection kind {kind!r}.")
    except Exception as exc:  # the source is unreachable, misconfigured or broken
        log.warning("SaysNews: %s %s failed: %s", source.code, kind, exc)
        result.outcome = CollectionLog.Outcome.FAILED
        result.errors.append(str(exc))
        _finish(source, entry, result, now)
        return result

    result.errors.extend(adapter.warnings)
    result.warning_count = len(adapter.warnings)
    for document in documents:
        result.documents += 1
        try:
            raw, created = keep_raw(source, document, now)
            if not created and raw.status == RawPayload.Status.PROCESSED:
                continue  # already applied: the same document again changes nothing
            result.changes += apply_raw(raw, adapter, now)
        except Exception as exc:
            log.warning("SaysNews: %s document %s failed: %s", source.code, document.external_id, exc)
            result.failed_documents += 1
            result.errors.append(f"{document.external_id}: {exc}")

    if result.failed_documents and result.failed_documents == result.documents:
        result.outcome = CollectionLog.Outcome.FAILED
    elif not result.changes and not result.failed_documents and not result.warning_count:
        result.outcome = CollectionLog.Outcome.EMPTY
    _finish(source, entry, result, now)
    return result


def _finish(source: Source, entry: CollectionLog, result: CollectionResult, started: datetime) -> None:
    finished = timezone.now()
    entry.finished_at = finished
    entry.outcome = result.outcome
    entry.records = result.changes
    entry.error = "\n".join(result.errors)[:5000]
    entry.save(update_fields=["finished_at", "outcome", "records", "error"])

    fields = {"last_attempt_at": started}
    if result.outcome == CollectionLog.Outcome.FAILED:
        fields.update(
            status=Source.Status.FAILING, status_detail=(result.errors[0] if result.errors else "")[:300], last_failure_at=finished
        )
    elif result.failed_documents or result.warning_count:
        problems = result.failed_documents + result.warning_count
        detail = f"{problems} problem(s): {result.errors[0]}" if result.errors else f"{problems} problem(s)"
        fields.update(status=Source.Status.DEGRADED, status_detail=detail[:300], last_success_at=finished)
    else:
        fields.update(status=Source.Status.OK, status_detail="", last_success_at=finished)
    Source.objects.filter(pk=source.pk).update(**fields)


# --------------------------------------------------------------------------- scheduling


def due_sources(kind: str, now: datetime | None = None) -> list[Source]:
    """Active sources whose normal interval has passed (latest values), or every active source that
    publishes a calendar (schedules: the beat schedule sets that pace)."""
    now = now or timezone.now()
    out = []
    for source in Source.objects.filter(is_active=True):
        try:
            cls = registry.ADAPTERS[source.adapter]
        except KeyError:
            continue
        if kind == CollectionLog.Kind.SCHEDULE:
            if cls.supports_schedule:
                out.append(source)
        elif cls.supports_latest:
            last = source.last_attempt_at
            if last is None or (now - last).total_seconds() >= source.collection_interval_seconds:
                out.append(source)
    return out


def backfill(source: Source, events=None, start: datetime | None = None, end: datetime | None = None) -> dict[str, CollectionResult]:
    """History for each event of a source, one run per event. Safe to repeat: stored values are not duplicated."""
    events = (
        list(events)
        if events is not None
        else list(source.events.filter(is_active=True).exclude(frequency=EconomicEvent.Frequency.MEETING))
    )
    return {event.code: collect(source, CollectionLog.Kind.HISTORY, event=event, start=start, end=end) for event in events}
