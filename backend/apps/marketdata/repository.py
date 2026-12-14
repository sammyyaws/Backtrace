"""
The historical repository (spec §8): writing bars, reading ranges, and keeping the coverage registry
(spec §10) in step with what is stored.
"""

from django.db import IntegrityError, connection, transaction
from django.utils import timezone

from . import ranges
from .models import Candle as CandleRow
from .models import DataCoverage
from .schemas import Candle

# A closed bar is never replaced by a forming one. A closed bar can be corrected by a later closed value
# (late events, provider corrections); identical rewrites are skipped.
_UPSERT = """
INSERT INTO marketdata_candle AS c
    (instrument_id, provider_id, timeframe, time, open, high, low, close, volume, is_closed, source, created_at, updated_at)
SELECT %s, %s, %s, t.time, t.open, t.high, t.low, t.close, t.volume, t.is_closed, %s, now(), now()
FROM unnest(%s::bigint[], %s::numeric[], %s::numeric[], %s::numeric[], %s::numeric[], %s::numeric[], %s::boolean[])
    AS t(time, open, high, low, close, volume, is_closed)
ON CONFLICT (instrument_id, provider_id, timeframe, time) DO UPDATE SET
    open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close,
    volume = EXCLUDED.volume, is_closed = EXCLUDED.is_closed, source = EXCLUDED.source, updated_at = now()
WHERE c.is_closed = false
   OR (EXCLUDED.is_closed = true
       AND (c.open, c.high, c.low, c.close, c.volume) IS DISTINCT FROM
           (EXCLUDED.open, EXCLUDED.high, EXCLUDED.low, EXCLUDED.close, EXCLUDED.volume))
RETURNING (xmax = 0) AS inserted
"""

BATCH = 5000


class UpsertResult:
    __slots__ = ("inserted", "updated")

    def __init__(self):
        self.inserted = self.updated = 0

    @property
    def written(self) -> int:
        return self.inserted + self.updated


def upsert(instrument_id: str, provider: str, timeframe: str, candles: list[Candle], source: str = CandleRow.Source.NATIVE) -> UpsertResult:
    result = UpsertResult()
    if not candles:
        return result
    with connection.cursor() as cursor:
        for i in range(0, len(candles), BATCH):
            chunk = candles[i : i + BATCH]
            cursor.execute(
                _UPSERT,
                [
                    instrument_id,
                    provider,
                    timeframe,
                    source,
                    [c.time for c in chunk],
                    [c.open for c in chunk],
                    [c.high for c in chunk],
                    [c.low for c in chunk],
                    [c.close for c in chunk],
                    [c.volume for c in chunk],
                    [c.is_closed for c in chunk],
                ],
            )
            for (inserted,) in cursor.fetchall():
                if inserted:
                    result.inserted += 1
                else:
                    result.updated += 1
    return result


def load(
    instrument_id: str, provider: str, timeframe: str, start: int, end: int, *, limit: int | None = None, newest: bool = True
) -> list[Candle]:
    """Stored bars with open time in [start, end], oldest first. With `limit`, the newest (or oldest) ones."""
    qs = CandleRow.objects.filter(instrument_id=instrument_id, provider_id=provider, timeframe=timeframe, time__gte=start, time__lte=end)
    qs = qs.order_by("-time" if newest else "time")
    if limit:
        qs = qs[:limit]
    rows = [
        Candle(t, o, h, lo, c, v, closed)
        for t, o, h, lo, c, v, closed in qs.values_list("time", "open", "high", "low", "close", "volume", "is_closed")
    ]
    if newest:
        rows.reverse()
    return rows


def last_close_before(instrument_id: str, provider: str, timeframe: str, t: int):
    row = (
        CandleRow.objects.filter(instrument_id=instrument_id, provider_id=provider, timeframe=timeframe, time__lt=t, is_closed=True)
        .order_by("-time")
        .values_list("close", flat=True)
        .first()
    )
    return row


def get_coverage(instrument_id: str, provider: str, timeframe: str) -> DataCoverage | None:
    return DataCoverage.objects.filter(instrument_id=instrument_id, provider_id=provider, timeframe=timeframe).first()


def covered_ranges(instrument_id: str, provider: str, timeframe: str) -> tuple[list, int | None]:
    cov = get_coverage(instrument_id, provider, timeframe)
    return (cov.ranges, cov.earliest_available) if cov else ([], None)


def update_coverage(
    instrument_id: str,
    provider: str,
    timeframe: str,
    *,
    add: list | tuple = (),
    count_delta: int = 0,
    earliest_available: int | None = None,
    live: bool = False,
    backfill: bool = False,
) -> DataCoverage:
    """Record newly covered ranges (and counts) for one series, safely under concurrency."""
    for _attempt in range(3):
        try:
            with transaction.atomic():
                cov, _ = DataCoverage.objects.select_for_update().get_or_create(
                    instrument_id=instrument_id, provider_id=provider, timeframe=timeframe
                )
                if add:
                    cov.set_ranges([*cov.ranges, *add])
                cov.candle_count = max(0, cov.candle_count + count_delta)
                if earliest_available is not None:
                    cov.earliest_available = max(cov.earliest_available or 0, earliest_available)
                now = timezone.now()
                if count_delta or add:
                    cov.last_ingested_at = now
                if live:
                    cov.last_live_at = now
                if backfill:
                    cov.last_backfill_at = now
                cov.save()
                return cov
        except IntegrityError:
            continue  # another process created the row first; lock it on the next try
    raise RuntimeError("Couldn't update coverage")


def remove_coverage(instrument_id: str, provider: str, timeframe: str, start: int, end: int) -> None:
    with transaction.atomic():
        cov = (
            DataCoverage.objects.select_for_update().filter(instrument_id=instrument_id, provider_id=provider, timeframe=timeframe).first()
        )
        if cov:
            cov.set_ranges(ranges.remove(cov.ranges, start, end))
            cov.save()


def refresh_count(cov: DataCoverage) -> None:
    cov.candle_count = CandleRow.objects.filter(
        instrument_id=cov.instrument_id, provider_id=cov.provider_id, timeframe=cov.timeframe
    ).count()
    DataCoverage.objects.filter(pk=cov.pk).update(candle_count=cov.candle_count)
