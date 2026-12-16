"""
Instrument catalog (SRS §8.2). Public: the chart works without an account.

  GET /api/instruments/                    all (filters: ?asset_class=forex&status=active)
  GET /api/instruments/search/?q=XAUUSD    symbol, name or provider symbol contains q (best matches first;
                                           also ?asset_class= and ?provider=)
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


def _rank(instrument: Instrument, q: str) -> tuple:
    """Exact symbol first, then symbol prefix, then a name word starting with q, then anything else;
    available before unavailable; catalog order last."""
    symbol, name = instrument.symbol.lower(), instrument.name.lower()
    if q in (symbol, instrument.provider_symbol.lower()):
        score = 0
    elif symbol.startswith(q) or instrument.provider_symbol.lower().startswith(q):
        score = 1
    elif name.startswith(q) or any(word.startswith(q) for word in name.replace("/", " ").split()):
        score = 2
    else:
        score = 3
    return (instrument.status != Instrument.Status.ACTIVE, score, instrument.sort_order, symbol)


class InstrumentSearch(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = InstrumentSerializer

    @extend_schema(
        parameters=[
            OpenApiParameter("q", str, description="Symbol or name, e.g. XAUUSD, gold or volatility"),
            OpenApiParameter("asset_class", str),
            OpenApiParameter("provider", str),
        ]
    )
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        params = self.request.query_params
        q = params.get("q", "").strip()[:64].lower()
        qs = Instrument.objects.all()
        if asset_class := params.get("asset_class"):
            qs = qs.filter(asset_class=asset_class)
        if provider := params.get("provider"):
            qs = qs.filter(provider=provider)
        if q:
            qs = qs.filter(Q(symbol__icontains=q) | Q(name__icontains=q) | Q(provider_symbol__icontains=q))
        rows = list(qs[:500])
        # A placeholder ("unassigned:EURUSD", e.g. added by hand) is hidden once a provider lists the symbol.
        live = {i.symbol for i in rows if i.provider != "unassigned"}
        rows = [i for i in rows if not (i.provider == "unassigned" and i.symbol in live)]
        if q:
            rows.sort(key=lambda i: _rank(i, q))
        return rows[:50]


class InstrumentDetail(generics.RetrieveAPIView):
    permission_classes = [AllowAny]
    serializer_class = InstrumentSerializer
    queryset = Instrument.objects.all()
    lookup_value_regex = r"[A-Za-z0-9_:.\-]+"
