"""
Historical ingestion (spec §5.2): fetch a time range from a provider page by page, normalize and
validate it, store it, and record the range as covered. Used by chart requests (small ranges) and by
background jobs (preload, backfill, gap filling, extending history backwards).
"""

import logging
import time as _time
from dataclasses import dataclass

from django.conf import settings

from . import quality, ratelimit, repository
from .models import DataQualityIssue
from .providers.base import ProviderAdapter
from .timeframes import bucket_start, next_bucket, seconds
from .validation import Report, clean, outliers

logger = logging.getLogger("saysticks.marketdata.ingest")


@dataclass
class IngestResult:
    fetched: int = 0
    stored: int = 0
    requests: int = 0
    candles: list | None = None  # what was fetched (only kept when the provider forbids storage)


def _earliest_gap(step: int) -> int:
    """An empty stretch at least this long before the first bar means the provider's history starts there.
    Long enough not to mistake a weekend or holiday for the start of history."""
    return max(7 * 86400, 20 * step)


def fetch_range(
    listing, adapter: ProviderAdapter, timeframe: str, start: int, end: int, *, now: int | None = None, wait: bool = False, progress=None
) -> IngestResult:
    """
    Fetch bars with open time in [start, end) for one listing. Closed bars are stored (when the
    provider's licence allows) and the range up to the forming bar is marked covered.
    `progress(cursor, result)` is called after each page; returning False stops early.
    """
    provider = listing.provider
    instrument = listing.instrument
    now = int(now if now is not None else _time.time())
    step = seconds(timeframe)
    closed_end = bucket_start(now, timeframe)
    # A provider that publishes with a delay (Dukascopy: a day's files once the day is over) says how
    # recent its data is final, so the not-yet-published part isn't recorded as fetched.
    if (until := getattr(adapter, "coverage_until", None)) is not None:
        closed_end = min(closed_end, bucket_start(until(now), timeframe))
    store = provider.allow_storage
    threshold = settings.MARKET_DATA["OUTLIER_THRESHOLDS"].get(instrument.asset_class, 0.25)
    result = IngestResult(candles=None if store else [])
    cursor = bucket_start(start, timeframe)
    end = min(end, next_bucket(now, timeframe))
    prev_close = repository.last_close_before(instrument.id, provider.code, timeframe, cursor) if store else None
    known_first = None
    if store and (cov := repository.get_coverage(instrument.id, provider.code, timeframe)):
        known_first = cov.first_time

    span = adapter.request_span(timeframe)
    blank_from = None  # where a run of empty windows began

    while cursor < end:
        ratelimit.acquire(provider, wait=wait)
        page = adapter.max_per_request
        raw = adapter.get_historical_data(listing.provider_symbol, timeframe, start=cursor, end=end - 1, limit=page)
        result.requests += 1
        report = Report()
        bars = [b for b in clean(raw, report) if cursor <= b.time < end]
        bars = [b.with_closed(next_bucket(b.time, timeframe) <= now) for b in bars]
        result.fetched += len(bars)

        # A short page: the provider has nothing more up to `end`, or, for an adapter that cuts each request
        # to a window of its own, nothing more in that window.
        reach = end if span is None else min(end, cursor + span)
        covered_to = reach if len(raw) < page or not bars else next_bucket(bars[-1].time, timeframe)
        if covered_to <= cursor:  # never loop on a provider that ignores `start`
            covered_to = reach
        # Empty windows in a row add up to one empty stretch, measured from where it began.
        since = cursor if blank_from is None else blank_from
        earliest = None
        if bars and (known_first is None or since < known_first) and bars[0].time - since >= _earliest_gap(step):
            earliest = bars[0].time
        elif not bars and covered_to >= end and known_first is not None and end <= known_first and end - since >= _earliest_gap(step):
            earliest = end
        blank_from = None if bars else since

        if store:
            written = repository.upsert(instrument.id, provider.code, timeframe, bars) if bars else None
            if written:
                result.stored += written.written
            covered = [[cursor, min(covered_to, closed_end)]] if min(covered_to, closed_end) > cursor else []
            repository.update_coverage(
                instrument.id, provider.code, timeframe, add=covered, count_delta=written.inserted if written else 0,
                earliest_available=earliest, backfill=True,
            )  # fmt: skip
        else:
            result.candles.extend(bars)
        # Recorded after the coverage row exists, so the series' quality status is updated too.
        if report.invalid:
            quality.record(
                instrument.id, provider.code, DataQualityIssue.Kind.INVALID, timeframe=timeframe,
                detail=f"Rejected bars: {report.reasons}", count=report.invalid,
            )  # fmt: skip
        for bad in outliers([b for b in bars if b.is_closed], threshold, prev_close):
            quality.record(
                instrument.id, provider.code, DataQualityIssue.Kind.OUTLIER, timeframe=timeframe, time=bad.time,
                detail=f"Move beyond {threshold:.0%}: O {bad.open} H {bad.high} L {bad.low} C {bad.close}",
            )  # fmt: skip
        if bars:
            prev_close = bars[-1].close
        cursor = covered_to
        if progress is not None and progress(cursor, result) is False:
            break
    return result
