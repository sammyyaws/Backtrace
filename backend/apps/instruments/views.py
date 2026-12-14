"""
Instrument catalog (SRS §8.2). Public: the chart works without an account.

  GET /api/instruments/                    all (filters: ?asset_class=forex&status=active)
  GET /api/instruments/search/?q=XAUUSD    symbol or name contains q
  GET /api/instruments/{id}/               one instrument (id like "binance:BTCUSDT")
"""

from django.db.models import Q
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import generics
from rest_framework.permissions import AllowAny

from .models import Instrument
from .serializers import InstrumentSerializer


class InstrumentList(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = InstrumentSerializer

    @extend_schema(parameters=[OpenApiParameter("asset_class", str), OpenApiParameter("status", str)])
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        qs = Instrument.objects.all()
        if asset_class := self.request.query_params.get("asset_class"):
            qs = qs.filter(asset_class=asset_class)
        if status := self.request.query_params.get("status"):
            qs = qs.filter(status=status)
        return qs


class InstrumentSearch(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = InstrumentSerializer

    @extend_schema(parameters=[OpenApiParameter("q", str, description="Symbol or name, e.g. XAUUSD or gold")])
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        q = self.request.query_params.get("q", "").strip()[:64]
        qs = Instrument.objects.all()
        if q:
            qs = qs.filter(Q(symbol__icontains=q) | Q(name__icontains=q) | Q(provider_symbol__icontains=q))
        return qs[:50]


class InstrumentDetail(generics.RetrieveAPIView):
    permission_classes = [AllowAny]
    serializer_class = InstrumentSerializer
    queryset = Instrument.objects.all()
    lookup_value_regex = r"[A-Za-z0-9_:.\-]+"
