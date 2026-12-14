"""Data quality records (spec §17). Repeats of the same issue increment one row."""

import logging

from django.db.models import F
from django.utils import timezone

from .models import DataCoverage, DataQualityIssue

logger = logging.getLogger("backtrace.marketdata.quality")

_SEVERE = {DataQualityIssue.Kind.INVALID, DataQualityIssue.Kind.CONFLICT, DataQualityIssue.Kind.STALE}


def record(instrument_id: str, provider: str, kind: str, *, timeframe: str = "", time: int | None = None, detail: str = "", count: int = 1):
    if count <= 0:
        return
    now = timezone.now()
    detail = detail[:500]
    updated = DataQualityIssue.objects.filter(
        instrument_id=instrument_id, provider_id=provider, timeframe=timeframe, kind=kind, time=time, resolved=False
    ).update(count=F("count") + count, last_seen=now, detail=detail)
    if not updated:
        DataQualityIssue.objects.create(
            instrument_id=instrument_id, provider_id=provider, timeframe=timeframe, kind=kind, time=time, detail=detail, count=count
        )
    if timeframe:
        level = DataCoverage.Quality.ERROR if kind in _SEVERE else DataCoverage.Quality.WARNING
        qs = DataCoverage.objects.filter(instrument_id=instrument_id, provider_id=provider, timeframe=timeframe)
        if level == DataCoverage.Quality.ERROR:
            qs.update(quality_status=level)
        else:
            qs.filter(quality_status=DataCoverage.Quality.OK).update(quality_status=level)
    logger.info("Quality issue %s on %s %s @ %s: %s (x%d)", kind, instrument_id, timeframe, provider, detail, count)
