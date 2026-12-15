"""
Background history work (spec §9, §11, §8.4): the job queue, preloading, gap detection, roll-ups and
retention. Plain functions; tasks.py runs them on Celery, `manage.py run_jobs` runs them without it.
"""

import logging
import time as _time
from datetime import timedelta

from django.conf import settings
from django.db import connection, transaction
from django.db.models import Q
from django.utils import timezone

from apps.instruments.models import Instrument

from . import quality, ranges, repository
from .ingest import fetch_range
from .models import BackfillJob, Candle, DataCoverage, DataQualityIssue, PreloadTarget, Provider
from .providers.base import ProviderError, RateLimited
from .providers.registry import get_adapter, listings_for, native_timeframes
from .service import aggregate
from .sessions import closed_overlap
from .timeframes import bucket_start, next_bucket, rollup_timeframes, seconds, stored_timeframes

logger = logging.getLogger("saysticks.marketdata.jobs")

ACTIVE = (BackfillJob.Status.QUEUED, BackfillJob.Status.RUNNING)


# ---------------------------------------------------------------- queue


def enqueue(listing, timeframe: str, start: int, end: int, *, reason: str, priority: int = 100) -> BackfillJob | None:
    """
    Queue fetching [start, end) for a listing. Ranges already queued or running for the same series are
    not queued twice; long ranges are split into jobs of at most JOB_MAX_BARS bars, newest first.
    """
    if end <= start:
        return None
    instrument_id, provider = listing.instrument_id, listing.provider_id
    busy = BackfillJob.objects.filter(
        instrument_id=instrument_id, provider_id=provider, timeframe=timeframe, status__in=ACTIVE, start__lt=end, end__gt=start
    ).values_list("start", "end")
    todo = ranges.missing(start, end, list(busy))
    size = settings.MARKET_DATA["JOB_MAX_BARS"] * seconds(timeframe)
    created = []
    for a, b in todo:
        for p_a, p_b in ranges.split(a, b, size):
            created.append(
                BackfillJob(
                    instrument_id=instrument_id,
                    provider_id=provider,
                    timeframe=timeframe,
                    start=p_a,
                    end=p_b,
                    reason=reason,
                    priority=priority,
                )  # fmt: skip
            )
    if not created:
        return None
    jobs = BackfillJob.objects.bulk_create(created)
    DataCoverage.objects.filter(instrument_id=instrument_id, provider_id=provider, timeframe=timeframe).update(
        backfill_status=DataCoverage.Backfill.QUEUED
    )
    if settings.MARKET_DATA["USE_CELERY"]:
        from .tasks import run_backfill

        ids = [j.pk for j in jobs]
        transaction.on_commit(lambda: [run_backfill.apply_async((pk,), priority=_celery_priority(priority)) for pk in ids])
    return jobs[0]


def _celery_priority(priority: int) -> int:
    return max(0, min(9, priority // 20))


def claim(job_id: int) -> BackfillJob | None:
    """Atomically move a queued job to running. None if another worker has it, or it's not due."""
    updated = BackfillJob.objects.filter(pk=job_id, status=BackfillJob.Status.QUEUED, next_attempt_at__lte=timezone.now()).update(
        status=BackfillJob.Status.RUNNING, started_at=timezone.now()
    )
    return BackfillJob.objects.select_related("provider", "instrument").get(pk=job_id) if updated else None


def due_jobs(limit: int = 20) -> list[int]:
    return list(
        BackfillJob.objects.filter(status=BackfillJob.Status.QUEUED, next_attempt_at__lte=timezone.now(), provider__is_enabled=True)
        .order_by("priority", "created_at")
        .values_list("pk", flat=True)[:limit]
    )


def requeue_stuck(older_than: timedelta = timedelta(minutes=30)) -> int:
    """Jobs left 'running' by a worker that died go back to the queue."""
    return BackfillJob.objects.filter(status=BackfillJob.Status.RUNNING, started_at__lt=timezone.now() - older_than).update(
        status=BackfillJob.Status.QUEUED, next_attempt_at=timezone.now()
    )


def run_job(job_id: int) -> BackfillJob | None:
    job = claim(job_id)
    if job is None:
        return None
    listing = job.provider.listings.select_related("instrument", "provider").filter(instrument_id=job.instrument_id).first()
    if listing is None or not listing.is_active or not job.provider.is_enabled:
        return _finish(job, BackfillJob.Status.CANCELLED, "The provider listing is inactive or the provider is disabled.")
    _set_series_status(job, DataCoverage.Backfill.RUNNING)
    adapter = get_adapter(job.provider)

    def progress(cursor, result):
        BackfillJob.objects.filter(pk=job.pk).update(
            cursor=cursor, fetched_count=job.fetched_count + result.fetched, stored_count=job.stored_count + result.stored
        )
        return BackfillJob.objects.filter(pk=job.pk, status=BackfillJob.Status.RUNNING).exists()  # stop if cancelled

    try:
        start = job.cursor if job.cursor is not None and job.cursor > job.start else job.start
        result = fetch_range(listing, adapter, job.timeframe, start, job.end, wait=True, progress=progress)
    except RateLimited as exc:
        return _retry(job, exc, delay=exc.retry_after, count_attempt=False)
    except ProviderError as exc:
        return _retry(job, exc)
    except Exception as exc:  # noqa: BLE001 - a job must never take the worker down
        logger.exception("Backfill job %s failed", job.pk)
        return _retry(job, exc)
    job.refresh_from_db()
    if job.status != BackfillJob.Status.RUNNING:
        return job  # cancelled meanwhile
    logger.info("Backfill %s done: %s fetched, %s stored in %s requests", job, result.fetched, result.stored, result.requests)
    return _finish(job, BackfillJob.Status.DONE)


def _retry(job: BackfillJob, exc: Exception, delay: float | None = None, count_attempt: bool = True) -> BackfillJob:
    job.refresh_from_db()
    attempts = job.attempts + (1 if count_attempt else 0)
    if attempts >= job.max_attempts:
        return _finish(job, BackfillJob.Status.FAILED, str(exc), attempts=attempts)
    wait = delay if delay is not None else min(3600, 30 * 2**attempts)
    BackfillJob.objects.filter(pk=job.pk).update(
        status=BackfillJob.Status.QUEUED, attempts=attempts, error=str(exc)[:2000], next_attempt_at=timezone.now() + timedelta(seconds=wait)
    )
    _set_series_status(job, DataCoverage.Backfill.QUEUED)
    job.refresh_from_db()
    return job


def _finish(job: BackfillJob, status: str, error: str = "", attempts: int | None = None) -> BackfillJob:
    fields = {"status": status, "finished_at": timezone.now(), "error": error[:2000]}
    if attempts is not None:
        fields["attempts"] = attempts
    BackfillJob.objects.filter(pk=job.pk).update(**fields)
    still_active = BackfillJob.objects.filter(
        instrument_id=job.instrument_id, provider_id=job.provider_id, timeframe=job.timeframe, status__in=ACTIVE
    ).exists()
    if not still_active:
        _set_series_status(job, DataCoverage.Backfill.FAILED if status == BackfillJob.Status.FAILED else DataCoverage.Backfill.IDLE)
    job.refresh_from_db()
    return job


def _set_series_status(job: BackfillJob, status: str) -> None:
    DataCoverage.objects.filter(instrument_id=job.instrument_id, provider_id=job.provider_id, timeframe=job.timeframe).update(
        backfill_status=status
    )


def run_due(limit: int = 20) -> int:
    """Run due jobs here, one after another (the no-Celery path)."""
    count = 0
    for pk in due_jobs(limit):
        if run_job(pk) is not None:
            count += 1
    return count


# ---------------------------------------------------------------- preload (spec §9.1-§9.3)


def _preloadable_listing(instrument: Instrument, timeframe: str):
    for listing in listings_for(instrument, need="historical"):
        if not listing.provider.allow_storage:
            continue
        adapter = get_adapter(listing.provider)
        if timeframe in native_timeframes(listing, adapter):
            return listing
    return None


def plan_preload(now: int | None = None) -> int:
    """Queue whatever the preload universe is missing. Returns how many jobs were queued."""
    now = int(now if now is not None else _time.time())
    queued = 0
    for target in PreloadTarget.objects.filter(is_enabled=True).select_related("instrument"):
        if target.timeframe not in stored_timeframes():
            continue
        if target.instrument_id:
            instruments = [target.instrument]
        else:
            qs = Instrument.objects.filter(status=Instrument.Status.ACTIVE)
            instruments = list(qs.filter(asset_class=target.asset_class) if target.asset_class else qs)
        for inst in instruments:
            if inst.status != Instrument.Status.ACTIVE:
                continue
            listing = _preloadable_listing(inst, target.timeframe)
            if listing is None:
                continue
            queued += _preload_series(listing, target, now)
    return queued


def _preload_series(listing, target: PreloadTarget, now: int) -> int:
    tf = target.timeframe
    end = bucket_start(now, tf)
    start = bucket_start(now - target.lookback_days * 86400, tf)
    covered, earliest = repository.covered_ranges(listing.instrument_id, listing.provider_id, tf)
    if earliest:
        start = max(start, earliest)
    jobs = 0
    for a, b in ranges.missing(start, end, covered):
        if enqueue(listing, tf, a, b, reason=BackfillJob.Reason.PRELOAD, priority=target.priority):
            jobs += 1
    if target.grow_backwards and not jobs:
        first, _ = ranges.bounds(covered)
        if first is not None and (earliest is None or first > earliest):
            chunk = settings.MARKET_DATA["JOB_MAX_BARS"] * seconds(tf)
            if enqueue(
                listing, tf, max(earliest or 0, first - chunk), first, reason=BackfillJob.Reason.EXTEND, priority=target.priority + 50
            ):
                jobs += 1
    return jobs


def extend_backwards(listing, timeframe: str, days: int, priority: int = 150) -> BackfillJob | None:
    """Queue older history than the repository holds (spec §9.3)."""
    covered, earliest = repository.covered_ranges(listing.instrument_id, listing.provider_id, timeframe)
    first, _ = ranges.bounds(covered)
    end = first if first is not None else bucket_start(int(_time.time()), timeframe)
    start = end - days * 86400
    if earliest:
        start = max(start, earliest)
    return enqueue(listing, timeframe, start, end, reason=BackfillJob.Reason.EXTEND, priority=priority)


# ---------------------------------------------------------------- gaps (spec §11)

_HOLES_SQL = """
SELECT time, next_time FROM (
    SELECT time, lead(time) OVER (ORDER BY time) AS next_time
    FROM marketdata_candle
    WHERE instrument_id = %s AND provider_id = %s AND timeframe = %s AND time >= %s AND time < %s
) s WHERE next_time - time > %s
"""


def scan_gaps(coverage: DataCoverage | None = None, now: int | None = None) -> dict:
    """
    Two kinds of hole:
    - ranges inside the covered span that were never fetched (e.g. the live feed was down): queued for backfill;
    - missing bars inside fetched ranges during trading hours: the provider had nothing; recorded as a
      quality issue, not fetched again. Market closures (weekends, the forex weekly close) are not holes.
    """
    now = int(now if now is not None else _time.time())
    rows = [coverage] if coverage else DataCoverage.objects.select_related("instrument", "provider").exclude(first_time=None)
    queued = recorded = 0
    for cov in rows:
        listing = (
            cov.provider.listings.select_related("instrument", "provider").filter(instrument_id=cov.instrument_id, is_active=True).first()
        )
        if listing is None or not cov.provider.is_enabled:
            continue
        session = cov.instrument.trading_session
        step = seconds(cov.timeframe)
        for a, b in cov.gaps:
            if closed_overlap(session, a, b) >= b - a:
                continue  # entirely market closure
            if enqueue(listing, cov.timeframe, a, b, reason=BackfillJob.Reason.GAP, priority=50):
                queued += 1
        if cov.timeframe in ("1W", "1M"):
            continue
        holes = 0
        for r_a, r_b in cov.ranges:
            with connection.cursor() as cursor:
                cursor.execute(_HOLES_SQL, [cov.instrument_id, cov.provider_id, cov.timeframe, r_a, r_b, step])
                for t, nxt in cursor.fetchall():
                    a, b = next_bucket(t, cov.timeframe), nxt
                    open_seconds = (b - a) - closed_overlap(session, a, b)
                    if open_seconds >= step * 2:  # tolerate a single quiet bar
                        holes += 1
                        recorded += 1
                        if holes <= 50:
                            quality.record(
                                cov.instrument_id, cov.provider_id, DataQualityIssue.Kind.MISSING, timeframe=cov.timeframe, time=a,
                                detail=f"No bars from {a} to {b} during trading hours; the provider has none.",
                            )  # fmt: skip
    return {"queued": queued, "holes": recorded}


# ---------------------------------------------------------------- roll-ups (spec §8.3, §13)


def roll_up(listing, now: int | None = None) -> int:
    """Build closed larger bars from stored 1m bars wherever 1m covers the whole period and the larger
    timeframe doesn't yet. Native bars already stored are never replaced."""
    now = int(now if now is not None else _time.time())
    base_covered, _ = repository.covered_ranges(listing.instrument_id, listing.provider_id, "1m")
    if not base_covered:
        return 0
    written = 0
    for tf in rollup_timeframes():
        if tf == "1m" or tf not in stored_timeframes():
            continue
        target_covered, _ = repository.covered_ranges(listing.instrument_id, listing.provider_id, tf)
        closed_end = bucket_start(now, tf)
        for a, b in base_covered:
            a_tf = a if bucket_start(a, tf) == a else next_bucket(a, tf)  # first whole period
            b_tf = min(bucket_start(b, tf), closed_end)
            for m_a, m_b in ranges.missing(a_tf, b_tf, target_covered) if b_tf > a_tf else []:
                bars = repository.load(listing.instrument_id, listing.provider_id, "1m", m_a, m_b - 1)
                built = [c.with_closed(True) for c in aggregate([c for c in bars if c.is_closed], tf)]
                result = repository.upsert(listing.instrument_id, listing.provider_id, tf, built, source=Candle.Source.ROLLUP)
                repository.update_coverage(listing.instrument_id, listing.provider_id, tf, add=[[m_a, m_b]], count_delta=result.inserted)
                written += result.written
    return written


def roll_up_all(now: int | None = None) -> int:
    total = 0
    for cov in DataCoverage.objects.filter(timeframe="1m").exclude(first_time=None).select_related("provider"):
        listing = cov.provider.listings.select_related("instrument", "provider").filter(instrument_id=cov.instrument_id).first()
        if listing:
            total += roll_up(listing, now)
    return total


# ---------------------------------------------------------------- retention (spec §8.4)


def apply_retention(now: int | None = None) -> int:
    """
    Delete only what a rule says to delete: RETENTION_DAYS per timeframe, or a provider's licence
    retention. OHLC history is never removed just for being old.
    """
    now = int(now if now is not None else _time.time())
    deleted = 0
    for tf, days in settings.MARKET_DATA["RETENTION_DAYS"].items():
        if days > 0:
            cutoff = now - days * 86400
            deleted += _delete_before(Q(timeframe=tf), cutoff)
    for provider in Provider.objects.exclude(retention_days=None):
        cutoff = now - provider.retention_days * 86400
        deleted += _delete_before(Q(provider=provider), cutoff)
    return deleted


def _delete_before(where: Q, cutoff: int) -> int:
    count, _ = Candle.objects.filter(where, time__lt=cutoff).delete()
    for cov in DataCoverage.objects.filter(**dict(where.children)):
        if cov.first_time is not None and cov.first_time < cutoff:
            repository.remove_coverage(cov.instrument_id, cov.provider_id, cov.timeframe, cov.first_time, cutoff)
            repository.refresh_count(cov)
    return count


def refresh_coverage() -> int:
    n = 0
    for cov in DataCoverage.objects.all():
        repository.refresh_count(cov)
        n += 1
    return n
