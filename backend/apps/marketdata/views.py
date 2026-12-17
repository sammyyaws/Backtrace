"""
Market data REST API (SRS §8.7, Data Engine spec §14). Everything under /api/market-data/.

Public (the chart works without an account):
  GET {symbol}/candles/?timeframe=1H&start=&end=&limit=500&provider=&before=&after=
  GET candles/?instrument=binance:BTCUSDT&timeframe=1H&...      same, instrument as a parameter
  GET candles/latest/?instrument=&timeframe=
  GET quotes/?instruments=binance:BTCUSDT,binance:ETHUSDT
  GET quotes/{symbol}/
  GET timeframes/
  GET providers/                 GET providers/status/
  GET availability/              GET availability/{symbol}/
Staff only:
  GET feeds/status/   GET coverage/   GET quality/   GET storage/
  GET backfills/      POST backfills/  {instrument, timeframe, start?, end?, days?, extend?, provider?}

Times are Unix seconds (UTC). Candles come back oldest first:
  {"instrument", "timeframe", "provider", "simulated", "partial", "backfill", "source",
   "candles": [{time, open, high, low, close, volume}]}
`partial: true` means part of the range is still being fetched in the background (job id in
`backfill`); ask again later for the rest. `simulated: true` marks generated (mock) data.
"""

import time

from django.conf import settings
from django.db import connection
from django.db.models import Count, Q, Sum
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny, IsAdminUser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.instruments.models import Instrument

from . import jobs
from .live import state
from .models import BackfillJob, DataCoverage, DataQualityIssue, Provider
from .providers.base import ProviderError
from .providers.registry import ADAPTERS, get_adapter, listings_for, native_timeframes
from .service import get_candles, get_quotes, max_candles
from .timeframes import TIMEFRAMES, bucket_start, plan, rollup_timeframes, stored_timeframes

SYMBOL = r"[A-Za-z0-9_:.\-]{1,64}"


def resolve_instrument(symbol: str, provider: str | None = None) -> Instrument | None:
    """An instrument id ("binance:BTCUSDT") or a plain symbol ("BTCUSD"; `provider` picks among duplicates)."""
    if ":" in symbol:
        return Instrument.objects.filter(id=symbol).first()
    qs = Instrument.objects.filter(Q(symbol__iexact=symbol) | Q(provider_symbol__iexact=symbol))
    if provider:
        qs = qs.filter(Q(provider=provider) | Q(listings__provider_id=provider)).distinct()
    return qs.order_by("status", "sort_order").first()  # "active" sorts before "unavailable"


def is_staff(request) -> bool:
    return bool(request.user and request.user.is_authenticated and request.user.is_staff)


class PublicView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "market"


class StaffView(APIView):
    permission_classes = [IsAdminUser]


# ---------------------------------------------------------------- candles


class CandleQuery(serializers.Serializer):
    instrument = serializers.CharField(required=False, max_length=64)
    timeframe = serializers.ChoiceField(choices=list(TIMEFRAMES))
    start = serializers.IntegerField(required=False, min_value=0)
    end = serializers.IntegerField(required=False, min_value=0)
    before = serializers.IntegerField(required=False, min_value=1, help_text="Bars opening before this time (exclusive)")
    after = serializers.IntegerField(required=False, min_value=0, help_text="Bars opening after this time (exclusive)")
    limit = serializers.IntegerField(required=False, min_value=1, default=500)
    provider = serializers.CharField(required=False, max_length=32)

    def validate_limit(self, value):
        return min(value, max_candles())

    def validate(self, attrs):
        if "before" in attrs:
            attrs["end"] = min(attrs.get("end", attrs["before"] - 1), attrs["before"] - 1)
        if "after" in attrs:
            attrs["start"] = max(attrs.get("start", attrs["after"] + 1), attrs["after"] + 1)
        if "start" in attrs and "end" in attrs and attrs["start"] > attrs["end"]:
            raise serializers.ValidationError({"start": ["start must be before end."]})
        return attrs


CANDLE_PARAMS = [
    OpenApiParameter("timeframe", str, required=True, enum=list(TIMEFRAMES)),
    OpenApiParameter("start", int, description="Unix seconds (UTC)"),
    OpenApiParameter("end", int, description="Unix seconds (UTC)"),
    OpenApiParameter("before", int, description="Older page: bars before this time"),
    OpenApiParameter("after", int, description="Newer page: bars after this time"),
    OpenApiParameter("limit", int, description="1-MAX_CANDLES (5000), default 500"),
    OpenApiParameter("provider", str),
]


def _candles_response(request, symbol: str | None, **overrides):
    query = CandleQuery(data={**request.query_params.dict(), **overrides})
    query.is_valid(raise_exception=True)
    q = query.validated_data
    symbol = symbol or q.get("instrument")
    if not symbol:
        return Response({"instrument": ["This field is required."]}, status=400)
    instrument = resolve_instrument(symbol, q.get("provider"))
    if instrument is None:
        return Response({"detail": "Unknown instrument."}, status=404)
    # Backtesting-only sources (Dukascopy's deep history) need a signed-in account: it keeps the
    # provider's request budget for backtesting rather than casual chart browsing.
    if instrument.provider in settings.MARKET_DATA["BACKTEST_ONLY_PROVIDERS"] and not request.user.is_authenticated:
        return Response({"detail": "Sign in to use this data: it's for backtesting sessions."}, status=401)
    try:
        data = get_candles(
            instrument,
            q["timeframe"],
            start=q.get("start"),
            end=q.get("end"),
            limit=q["limit"],
            provider=q.get("provider"),
            staff=is_staff(request),
        )
    except ProviderError as exc:
        return Response({"detail": str(exc)}, status=exc.status)
    return Response(data)


class CandlesView(PublicView):
    @extend_schema(summary="Historical candles", parameters=CANDLE_PARAMS, responses={200: dict})
    def get(self, request, symbol):
        return _candles_response(request, symbol)


class CandlesQueryView(PublicView):
    @extend_schema(
        summary="Historical candles (instrument as a parameter)",
        parameters=[OpenApiParameter("instrument", str, required=True), *CANDLE_PARAMS],
        responses={200: dict},
    )
    def get(self, request):
        return _candles_response(request, None)


class LatestCandleView(PublicView):
    @extend_schema(
        summary="Latest (forming) candle",
        parameters=[
            OpenApiParameter("instrument", str, required=True),
            OpenApiParameter("timeframe", str, required=True),
            OpenApiParameter("provider", str),
        ],
        responses={200: dict},
    )
    def get(self, request):
        response = _candles_response(request, None, limit=1)
        if response.status_code == 200:
            candles = response.data.pop("candles")
            response.data["candle"] = candles[-1] if candles else None
        return response


# ---------------------------------------------------------------- quotes


class QuotesView(PublicView):
    @extend_schema(
        summary="Latest quotes",
        parameters=[OpenApiParameter("instruments", str, description="Comma-separated instrument ids")],
        responses={200: dict},
    )
    def get(self, request):
        ids = [i for i in request.query_params.get("instruments", "").split(",") if i][:100]
        qs = Instrument.objects.filter(id__in=ids) if ids else Instrument.objects.filter(status=Instrument.Status.ACTIVE)
        return Response({"quotes": get_quotes(list(qs), staff=is_staff(request))})


class QuoteView(PublicView):
    @extend_schema(summary="Latest quote for one instrument", responses={200: dict})
    def get(self, request, symbol):
        instrument = resolve_instrument(symbol)
        if instrument is None:
            return Response({"detail": "Unknown instrument."}, status=404)
        quote = get_quotes([instrument], staff=is_staff(request)).get(instrument.id)
        if quote is None:
            return Response({"detail": "No price is available for this instrument right now."}, status=404)
        return Response(quote)


# ---------------------------------------------------------------- reference


class TimeframesView(PublicView):
    @extend_schema(summary="Supported timeframes", responses={200: dict})
    def get(self, request):
        stored, rolled = set(stored_timeframes()), set(rollup_timeframes())
        return Response(
            {
                "timeframes": [
                    {
                        "id": tf,
                        "seconds": secs,
                        "stored": tf in stored,
                        "builtFrom": None if tf in stored else (plan(tf, stored) or (None,))[0],
                        "rollup": tf in rolled,
                    }
                    for tf, secs in TIMEFRAMES.items()
                ]
            }
        )


def _provider_public(p: Provider) -> dict:
    adapter_cls = ADAPTERS.get(p.adapter)
    return {
        "code": p.code,
        "name": p.name,
        "assetClasses": p.asset_classes,
        "historical": p.supports_historical,
        "live": p.supports_live,
        "ticks": p.supports_ticks,
        "ohlc": p.supports_ohlc,
        "timeframes": p.timeframes or (sorted(adapter_cls.native, key=TIMEFRAMES.get) if adapter_cls else []),
        "priority": p.priority,
        "status": p.status if p.is_enabled else Provider.Status.DISABLED,
        "attribution": p.attribution,
        "simulated": bool(adapter_cls and adapter_cls.simulated),
    }


class ProvidersView(PublicView):
    @extend_schema(summary="Data providers", responses={200: dict})
    def get(self, request):
        qs = Provider.objects.all() if is_staff(request) else Provider.objects.filter(is_enabled=True, allow_public_display=True)
        out = [_provider_public(p) for p in qs]
        if is_staff(request):
            for row, p in zip(out, qs, strict=True):
                row.update(
                    enabled=p.is_enabled, licenseVerified=p.license_verified, allowStorage=p.allow_storage,
                    allowRedistribution=p.allow_redistribution, retentionDays=p.retention_days,
                    requestsPerMinute=p.requests_per_minute, maxSubscriptions=p.max_subscriptions, hasCredentials=p.has_credentials,
                )  # fmt: skip
        return Response({"providers": out})


class ProviderStatusView(PublicView):
    @extend_schema(summary="Provider health", responses={200: dict})
    def get(self, request):
        out = []
        for p in Provider.objects.filter(is_enabled=True):
            feed = state.feed_status(p.code) or {}
            out.append(
                {
                    "code": p.code,
                    "status": p.status,
                    "detail": p.status_detail,
                    "since": p.status_changed_at,
                    "streaming": bool(feed) and time.time() - feed.get("at", 0) < 30,
                    "lastMessageAgo": feed.get("lastMessageAgo"),
                }
            )
        return Response({"providers": out, "workerRunning": state.worker_status() is not None})


# ---------------------------------------------------------------- availability (spec §10)


def availability(instrument: Instrument, staff: bool) -> dict:
    listings = [lst for lst in listings_for(instrument, need="historical", include_down=True) if staff or lst.provider.allow_public_display]
    live = [lst for lst in listings_for(instrument, need="live") if staff or lst.provider.allow_public_display]
    worker = state.worker_status() or {}
    coverage = {}
    for cov in DataCoverage.objects.filter(instrument=instrument, provider__in=[lst.provider for lst in listings]):
        coverage.setdefault(cov.timeframe, []).append(
            {
                "provider": cov.provider_id,
                "start": cov.first_time,
                "end": cov.last_time,
                "candles": cov.candle_count,
                "gaps": len(cov.gaps),
                "earliestAvailable": cov.earliest_available,
                "freshness": None if cov.last_time is None else max(0, int(time.time()) - cov.last_time),
                "backfill": cov.backfill_status,
                "quality": cov.quality_status,
            }
        )
    timeframes = set()
    for lst in listings:
        native = native_timeframes(lst, get_adapter(lst.provider))
        timeframes |= {tf for tf in TIMEFRAMES if plan(tf, native)}
    stored_any = any(c["candles"] for rows in coverage.values() for c in rows)
    if instrument.status != Instrument.Status.ACTIVE or not listings:
        historical = "none"
    else:
        historical = "stored" if stored_any else "on_demand"
    return {
        "instrument": instrument.id,
        "symbol": instrument.symbol,
        "historical": historical,
        "live": instrument.status == Instrument.Status.ACTIVE and bool(live),
        "streaming": instrument.id in (worker.get("streaming") or {}),
        "providers": [lst.provider_id for lst in listings],
        "timeframes": sorted(timeframes, key=TIMEFRAMES.get),
        "coverage": coverage,
    }


class AvailabilityView(PublicView):
    @extend_schema(summary="What data exists for each instrument", parameters=[OpenApiParameter("asset_class", str)], responses={200: dict})
    def get(self, request):
        qs = Instrument.objects.all()
        if asset_class := request.query_params.get("asset_class"):
            qs = qs.filter(asset_class=asset_class)
        return Response({"instruments": [availability(i, is_staff(request)) for i in qs]})


class InstrumentAvailabilityView(PublicView):
    @extend_schema(summary="Coverage for one instrument", responses={200: dict})
    def get(self, request, symbol):
        instrument = resolve_instrument(symbol)
        if instrument is None:
            return Response({"detail": "Unknown instrument."}, status=404)
        return Response(availability(instrument, is_staff(request)))


# ---------------------------------------------------------------- staff


class FeedStatusView(StaffView):
    @extend_schema(summary="Live feed worker status (staff)", responses={200: dict})
    def get(self, request):
        worker = state.worker_status()
        return Response({"running": worker is not None, "worker": worker})


class CoverageView(StaffView):
    @extend_schema(
        summary="Historical coverage registry (staff)",
        parameters=[OpenApiParameter("instrument", str), OpenApiParameter("timeframe", str), OpenApiParameter("provider", str)],
        responses={200: dict},
    )
    def get(self, request):
        qs = DataCoverage.objects.all()
        for param, field in (("instrument", "instrument_id"), ("timeframe", "timeframe"), ("provider", "provider_id")):
            if value := request.query_params.get(param):
                qs = qs.filter(**{field: value})
        rows = [
            {
                "instrument": c.instrument_id,
                "provider": c.provider_id,
                "timeframe": c.timeframe,
                "ranges": c.ranges,
                "start": c.first_time,
                "end": c.last_time,
                "candles": c.candle_count,
                "gaps": c.gaps,
                "earliestAvailable": c.earliest_available,
                "lastIngestedAt": c.last_ingested_at,
                "lastLiveAt": c.last_live_at,
                "lastBackfillAt": c.last_backfill_at,
                "backfill": c.backfill_status,
                "quality": c.quality_status,
            }  # fmt: skip
            for c in qs[:1000]
        ]
        return Response({"coverage": rows})


def _job(j: BackfillJob) -> dict:
    return {
        "id": j.pk, "instrument": j.instrument_id, "provider": j.provider_id, "timeframe": j.timeframe,
        "start": j.start, "end": j.end, "cursor": j.cursor, "progress": round(j.progress, 3), "reason": j.reason,
        "priority": j.priority, "status": j.status, "attempts": j.attempts, "fetched": j.fetched_count,
        "stored": j.stored_count, "error": j.error, "createdAt": j.created_at, "startedAt": j.started_at, "finishedAt": j.finished_at,
    }  # fmt: skip


class BackfillRequest(serializers.Serializer):
    instrument = serializers.CharField(max_length=64)
    timeframe = serializers.ChoiceField(choices=list(TIMEFRAMES))
    provider = serializers.CharField(required=False, max_length=32)
    start = serializers.IntegerField(required=False, min_value=0)
    end = serializers.IntegerField(required=False, min_value=0)
    days = serializers.IntegerField(required=False, min_value=1, max_value=36500)
    extend = serializers.IntegerField(required=False, min_value=1, max_value=36500, help_text="Days further back than stored")

    def validate(self, attrs):
        if not any(k in attrs for k in ("start", "days", "extend")):
            raise serializers.ValidationError("Give start, days or extend.")
        return attrs


class BackfillsView(StaffView):
    @extend_schema(
        summary="Backfill jobs (staff)",
        parameters=[OpenApiParameter("status", str), OpenApiParameter("instrument", str)],
        responses={200: dict},
    )
    def get(self, request):
        qs = BackfillJob.objects.all()
        if status := request.query_params.get("status"):
            qs = qs.filter(status=status)
        if instrument := request.query_params.get("instrument"):
            qs = qs.filter(instrument_id=instrument)
        counts = dict(BackfillJob.objects.values_list("status").annotate(n=Count("id")))
        return Response({"counts": counts, "jobs": [_job(j) for j in qs[:200]]})

    @extend_schema(summary="Queue a backfill (staff)", request=BackfillRequest, responses={201: dict})
    def post(self, request):
        body = BackfillRequest(data=request.data)
        body.is_valid(raise_exception=True)
        b = body.validated_data
        instrument = resolve_instrument(b["instrument"])
        if instrument is None:
            return Response({"detail": "Unknown instrument."}, status=404)
        listing = next(iter(listings_for(instrument, provider_code=b.get("provider"), include_down=True)), None)
        if listing is None:
            return Response({"detail": "No active provider listing for that instrument."}, status=400)
        tf = b["timeframe"]
        if "extend" in b:
            job = jobs.extend_backwards(listing, tf, b["extend"], priority=20)
        else:
            end = b.get("end", int(time.time()))
            start = b["start"] if "start" in b else end - b["days"] * 86400
            job = jobs.enqueue(listing, tf, bucket_start(start, tf), end, reason=BackfillJob.Reason.MANUAL, priority=20)
        if job is None:
            return Response({"detail": "Already covered or queued.", "job": None}, status=200)
        return Response({"job": _job(job)}, status=201)


class QualityView(StaffView):
    @extend_schema(summary="Data quality issues (staff)", responses={200: dict})
    def get(self, request):
        qs = DataQualityIssue.objects.filter(resolved=request.query_params.get("resolved") == "true")
        if instrument := request.query_params.get("instrument"):
            qs = qs.filter(instrument_id=instrument)
        rows = [
            {
                "id": i.pk,
                "instrument": i.instrument_id,
                "provider": i.provider_id,
                "timeframe": i.timeframe,
                "kind": i.kind,
                "time": i.time,
                "detail": i.detail,
                "count": i.count,
                "firstSeen": i.first_seen,
                "lastSeen": i.last_seen,
            }  # fmt: skip
            for i in qs[:500]
        ]
        return Response({"issues": rows})


class StorageView(StaffView):
    @extend_schema(summary="Repository size (staff)", responses={200: dict})
    def get(self, request):
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_total_relation_size('marketdata_candle'), pg_database_size(current_database())")
            table_bytes, db_bytes = cursor.fetchone()
        by_tf = DataCoverage.objects.values("timeframe").annotate(candles=Sum("candle_count"), series=Count("id")).order_by("timeframe")
        return Response({"candleTableBytes": table_bytes, "databaseBytes": db_bytes, "byTimeframe": list(by_tf)})
