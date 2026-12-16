"""Celery tasks (spec §18). Thin wrappers around jobs.py; the beat schedule is in settings."""

from celery import shared_task

from . import jobs


@shared_task(name="marketdata.run_backfill")
def run_backfill(job_id: int) -> str | None:
    job = jobs.run_job(job_id)
    return job.status if job else None


@shared_task(name="marketdata.dispatch_jobs")
def dispatch_jobs() -> int:
    """Send due jobs (new, or waiting to retry) to workers, and put back jobs a dead worker left running."""
    jobs.requeue_stuck()
    due = jobs.due_jobs(limit=50)
    for pk in due:
        run_backfill.delay(pk)
    return len(due)


@shared_task(name="marketdata.plan_preload")
def plan_preload() -> int:
    return jobs.plan_preload()


@shared_task(name="marketdata.scan_gaps")
def scan_gaps() -> dict:
    return jobs.scan_gaps()


@shared_task(name="marketdata.roll_up")
def roll_up() -> int:
    return jobs.roll_up_all()


@shared_task(name="marketdata.apply_retention")
def apply_retention() -> int:
    return jobs.apply_retention()


@shared_task(name="marketdata.refresh_coverage")
def refresh_coverage() -> int:
    return jobs.refresh_coverage()


@shared_task(name="marketdata.sync_symbols")
def sync_symbols() -> list[str]:
    """Refresh every provider's symbol catalog (new symbols appear in search, delisted ones go unavailable)."""
    from .symbols import sync_all

    return [str(r) for r in sync_all()]
