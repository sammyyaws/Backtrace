"""
Market data (SRS §8.7). Public: the chart works without an account.

  GET /api/market-data/{symbol}/candles/?timeframe=1H&start=&end=&limit=500&provider=

`symbol` is an instrument id ("binance:BTCUSDT") or a plain symbol ("BTCUSD"; add `provider` if
two providers list it). start / end are Unix seconds (UTC). Candles come back oldest first:
  {"instrument": "binance:BTCUSDT", "timeframe": "1H", "candles": [{time, open, high, low, close, volume}]}
"""

from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.instruments.models import Instrument

from .providers.base import ProviderError
from .service import get_candles, max_candles
from .timeframes import TIMEFRAMES


class CandleQuery(serializers.Serializer):
    timeframe = serializers.ChoiceField(choices=list(TIMEFRAMES))
    start = serializers.IntegerField(required=False, min_value=0)
    end = serializers.IntegerField(required=False, min_value=0)
    limit = serializers.IntegerField(required=False, min_value=1, default=500)
    provider = serializers.CharField(required=False, max_length=32)

    def validate_limit(self, value):
        return min(value, max_candles())

    def validate(self, attrs):
        if "start" in attrs and "end" in attrs and attrs["start"] > attrs["end"]:
            raise serializers.ValidationError({"start": ["start must be before end."]})
        return attrs


class CandlesView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "market"

    @extend_schema(
        summary="Historical candles",
        parameters=[
            OpenApiParameter("timeframe", str, required=True, enum=list(TIMEFRAMES)),
            OpenApiParameter("start", int, description="Unix seconds (UTC)"),
            OpenApiParameter("end", int, description="Unix seconds (UTC)"),
            OpenApiParameter("limit", int, description=f"1-{1000}, default 500"),
            OpenApiParameter("provider", str),
        ],
        responses={200: dict},
    )
    def get(self, request, symbol):
        query = CandleQuery(data=request.query_params)
        query.is_valid(raise_exception=True)
        q = query.validated_data
        instrument = self._instrument(symbol, q.get("provider"))
        if instrument is None:
            return Response({"detail": "Unknown instrument."}, status=404)
        try:
            candles = get_candles(instrument, q["timeframe"], start=q.get("start"), end=q.get("end"), limit=q["limit"])
        except ProviderError as exc:
            return Response({"detail": str(exc)}, status=exc.status)
        return Response({"instrument": instrument.id, "timeframe": q["timeframe"], "candles": candles})

    @staticmethod
    def _instrument(symbol: str, provider: str | None) -> Instrument | None:
        if ":" in symbol:
            return Instrument.objects.filter(id=symbol).first()
        qs = Instrument.objects.filter(Q(symbol__iexact=symbol) | Q(provider_symbol__iexact=symbol))
        if provider:
            qs = qs.filter(provider=provider)
        return qs.order_by("status", "sort_order").first()  # "active" sorts before "unavailable"
