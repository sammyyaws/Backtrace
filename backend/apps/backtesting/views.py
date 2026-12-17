"""
Backtesting (account required; everything is private to its owner).

Sessions
  GET    sessions/                     list (most recently opened first)
  POST   sessions/                     create
  GET    sessions/{id}/                one session
  PATCH  sessions/{id}/                rename, settings, symbols, step back to review (currentTime)
  DELETE sessions/{id}/
  POST   sessions/{id}/open/           mark as opened (orders the list; a draft or paused session starts)
  POST   sessions/{id}/pause/          leave it for later
  POST   sessions/{id}/complete/       close open trades at market, cancel pending orders, make it read-only
  POST   sessions/{id}/reopen/         completed -> paused (results so far are kept)
  POST   sessions/{id}/archive/        hide from the main list (read-only)

Replay and trading (everything at the session clock; see engine.py)
  GET    sessions/{id}/state/          account, open trades, pending orders
  GET    sessions/{id}/quote/?instrumentId=   bid, ask and contract details at the engine's time
  POST   sessions/{id}/advance/        {to}: run the engine up to `to` and show it
  GET    sessions/{id}/orders/         all orders
  POST   sessions/{id}/orders/         place {id, at, instrumentId, type, side, quantity, price?, stopLoss?, takeProfit?, addTo?}
  PATCH  sessions/{id}/orders/{oid}/   change a pending order
  DELETE sessions/{id}/orders/{oid}/   cancel a pending order
  GET    sessions/{id}/trades/         all trades with their fills
  PATCH  sessions/{id}/trades/{n}/     stop-loss, take-profit, comment, setup
  POST   sessions/{id}/trades/{n}/close/   {quantity?}: close all or part at market

Statistics
  GET    sessions/{id}/statistics/
  GET    sessions/{id}/balance-curve/  balance and drawdown after each fill
  GET    sessions/{id}/equity-curve/   balance and equity (open trades valued) over time, equity drawdown
  GET    compare/?ids=a,b,c            the same figures for several sessions

Trading requests carry `at`, the clock the trader acted at. The engine first runs up to it, so fills
triggered before then happen first; an `at` before what was already processed is refused (the trader
is looking back).
"""

from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.owned import owned_or_404

from . import engine, stats
from .models import BacktestOrder, BacktestPosition, BacktestSession
from .serializers import (
    AdvanceRequest,
    BacktestSessionSerializer,
    CloseRequest,
    OrderChange,
    OrderRequest,
    PositionChange,
    order_data,
    position_data,
)


def _sessions(user):
    return BacktestSession.objects.filter(owner=user).prefetch_related("symbols__instrument")


def _session(request, key) -> BacktestSession:
    return owned_or_404(_sessions(request.user), request.user, key)


def _valid(serializer_class, data):
    s = serializer_class(data=data)
    s.is_valid(raise_exception=True)
    return s.validated_data


def _state(eng: engine.Engine, *, extra: dict | None = None) -> dict:
    s = eng.session
    positions = eng.open_positions()
    try:
        account = {k: (float(v) if not isinstance(v, int) else v) for k, v in eng.account().items()}
        unreal = {p.pk: eng.unrealized(p) for p in positions}
        priced = True
    except engine.TradingError:
        account = {
            "balance": float(s.balance),
            "equity": None,
            "unrealized": None,
            "marginUsed": None,
            "freeMargin": None,
            "openRisk": None,
            "time": s.processed_until,
        }
        unreal, priced = {}, False
    out = {
        "session": BacktestSessionSerializer(s).data,
        "account": account,
        "priced": priced,
        "positions": [position_data(p, unreal.get(p.pk)) for p in positions],
        "orders": [order_data(o) for o in s.orders.filter(status=BacktestOrder.Status.PENDING).select_related("add_to", "position")],
        "events": [e.as_dict() for e in eng.events],
    }
    if extra:
        out.update(extra)
    return out


def _trade(request, key, fn, *, at: int | None, extra=None):
    """Runs fn(engine) on the locked session after catching the engine up to `at`; returns the new state."""
    session = _session(request, key)

    def work(eng: engine.Engine):
        if at is not None:
            if at < eng.session.processed_until:
                raise engine.TradingError("You're looking back in this session. Go back to the latest point to trade.")
            if at > eng.session.processed_until:
                eng.advance(at)
        return fn(eng)

    try:
        result, eng = engine.run(session, work)
    except engine.DataNotReady as e:
        return Response({"detail": str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    except engine.TradingError as e:
        return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    return Response(_state(eng, extra=extra(result) if extra else None))


# ---------------------------------------------------------------- sessions


class SessionList(APIView):
    @extend_schema(responses={200: BacktestSessionSerializer(many=True)})
    def get(self, request):
        qs = _sessions(request.user)
        if request.query_params.get("archived") != "1":
            qs = qs.exclude(status=BacktestSession.Status.ARCHIVED)
        return Response(BacktestSessionSerializer(qs, many=True, context={"request": request}).data)

    @extend_schema(request=BacktestSessionSerializer, responses={201: BacktestSessionSerializer})
    def post(self, request):
        serializer = BacktestSessionSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        session = serializer.save()
        return Response(BacktestSessionSerializer(session, context={"request": request}).data, status=status.HTTP_201_CREATED)


class SessionDetail(APIView):
    @extend_schema(responses={200: BacktestSessionSerializer})
    def get(self, request, key):
        return Response(BacktestSessionSerializer(_session(request, key)).data)

    @extend_schema(request=BacktestSessionSerializer, responses={200: BacktestSessionSerializer})
    def patch(self, request, key):
        session = _session(request, key)
        serializer = BacktestSessionSerializer(session, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        return Response(BacktestSessionSerializer(serializer.save()).data)

    @extend_schema(responses={204: None})
    def delete(self, request, key):
        _session(request, key).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class _StatusAction(APIView):
    """POST sessions/{id}/<action>/"""

    action = ""

    @extend_schema(request=None, responses={200: BacktestSessionSerializer})
    def post(self, request, key):
        session = _session(request, key)
        S = BacktestSession.Status
        if self.action == "open":
            session.last_opened_at = timezone.now()
            if session.status in (S.DRAFT, S.PAUSED):
                session.status = S.IN_PROGRESS
        elif self.action == "pause":
            if session.status in (S.DRAFT, S.IN_PROGRESS):
                session.status = S.PAUSED
        elif self.action == "reopen":
            if session.status in (S.COMPLETED, S.ARCHIVED):
                session.status = S.PAUSED
        elif self.action == "archive":
            session.status = S.ARCHIVED
        elif self.action == "complete":
            if session.read_only:
                return Response(BacktestSessionSerializer(session).data)
            return _trade(request, key, _complete, at=None)
        session.save()
        return Response(BacktestSessionSerializer(session).data)


def _complete(eng: engine.Engine):
    eng.close_all()
    for o in eng.session.orders.filter(status=BacktestOrder.Status.PENDING):
        eng.cancel_order(o)
    eng.session.status = BacktestSession.Status.COMPLETED


class SessionOpen(_StatusAction):
    action = "open"


class SessionPause(_StatusAction):
    action = "pause"


class SessionComplete(_StatusAction):
    action = "complete"


class SessionReopen(_StatusAction):
    action = "reopen"


class SessionArchive(_StatusAction):
    action = "archive"


# ---------------------------------------------------------------- replay and trading


class SessionState(APIView):
    def get(self, request, key):
        session = _session(request, key)
        return Response(_state(engine.Engine(session)))


class SessionQuote(APIView):
    def get(self, request, key):
        eng = engine.Engine(_session(request, key))
        try:
            instrument = eng.instrument(request.query_params.get("instrumentId", ""))
            t = eng.now
            bid = eng.bid_at(instrument, t)
            spread = eng.spread(instrument, bid)
            rate = eng.usd_rate(instrument, t)
        except engine.TradingError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        c = eng.contract(instrument)
        return Response(
            {
                "instrumentId": instrument.id,
                "time": t,
                "bid": float(bid),
                "ask": float(bid + spread),
                "spread": float(spread),
                "contractSize": float(c.size),
                "minLot": float(c.min_lot),
                "lotStep": float(c.lot_step),
                "quoteCurrency": c.quote,
                "usdPerQuote": float(rate),
                "tickSize": float(instrument.tick_size),
            }
        )


class SessionAdvance(APIView):
    @extend_schema(request=AdvanceRequest)
    def post(self, request, key):
        to = _valid(AdvanceRequest, request.data)["to"]
        return _trade(request, key, lambda eng: eng.advance(to), at=None)


class OrderList(APIView):
    def get(self, request, key):
        session = _session(request, key)
        return Response([order_data(o) for o in session.orders.select_related("add_to", "position").order_by("-placed_at", "-id")[:500]])

    @extend_schema(request=OrderRequest)
    def post(self, request, key):
        v = _valid(OrderRequest, request.data)

        def place(eng):
            return eng.place(
                key=v["id"],
                instrument_id=v["instrumentId"],
                type=v["type"],
                side=v["side"],
                quantity=v["quantity"],
                price=v.get("price"),
                stop_loss=v.get("stopLoss"),
                take_profit=v.get("takeProfit"),
                add_to=v.get("addTo"),
                comment=v.get("comment", ""),
                setup=v.get("setup", ""),
            )

        return _trade(request, key, place, at=v["at"], extra=lambda o: {"order": order_data(o)})


def _changes(v: dict) -> dict:
    names = {
        "price": "price",
        "quantity": "quantity",
        "stopLoss": "stop_loss",
        "takeProfit": "take_profit",
        "comment": "comment",
        "setup": "setup",
    }
    return {names[k]: val for k, val in v.items() if k in names}


class OrderDetail(APIView):
    @extend_schema(request=OrderChange)
    def patch(self, request, key, order):
        v = _valid(OrderChange, request.data)

        def change(eng):
            o = get_object_or_404(eng.session.orders.select_related("instrument"), key=order)
            return eng.modify_order(o, _changes(v))

        return _trade(request, key, change, at=v["at"], extra=lambda o: {"order": order_data(o)})

    def delete(self, request, key, order):
        at = request.query_params.get("at")
        try:
            at = int(at) if at is not None else None
        except ValueError as e:
            raise ValidationError({"at": "A number."}) from e

        def cancel(eng):
            o = get_object_or_404(eng.session.orders, key=order)
            return eng.cancel_order(o)

        return _trade(request, key, cancel, at=at, extra=lambda o: {"order": order_data(o)})


class TradeList(APIView):
    def get(self, request, key):
        session = _session(request, key)
        positions = session.positions.select_related("instrument").prefetch_related("executions").order_by("-number")
        return Response([position_data(p, executions=True) for p in positions])


def _position(eng, number) -> BacktestPosition:
    return get_object_or_404(eng.session.positions.select_related("instrument"), number=number)


class TradeDetail(APIView):
    @extend_schema(request=PositionChange)
    def patch(self, request, key, number):
        v = _valid(PositionChange, request.data)
        return _trade(
            request,
            key,
            lambda eng: eng.modify_position(_position(eng, number), _changes(v)),
            at=v["at"],
            extra=lambda p: {"trade": position_data(p)},
        )


class TradeClose(APIView):
    @extend_schema(request=CloseRequest)
    def post(self, request, key, number):
        v = _valid(CloseRequest, request.data)
        return _trade(
            request,
            key,
            lambda eng: eng.close(_position(eng, number), v.get("quantity"), v.get("requestId", "")),
            at=v["at"],
            extra=lambda p: {"trade": position_data(p, executions=True)},
        )


# ---------------------------------------------------------------- statistics


class SessionStatistics(APIView):
    def get(self, request, key):
        return Response(stats.statistics(_session(request, key)))


class SessionBalanceCurve(APIView):
    def get(self, request, key):
        return Response(stats.balance_curve(_session(request, key)))


class SessionEquityCurve(APIView):
    def get(self, request, key):
        try:
            return Response(stats.equity_curve(_session(request, key)))
        except engine.DataNotReady as e:
            return Response({"detail": str(e)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


class SessionCompare(APIView):
    def get(self, request):
        keys = [k for k in request.query_params.get("ids", "").split(",") if k][:10]
        if len(keys) < 2:
            raise ValidationError({"ids": "Pick at least two sessions."})
        found = {s.key: s for s in _sessions(request.user).filter(key__in=keys)}
        missing = [k for k in keys if k not in found]
        if missing:
            return Response({"detail": "Unknown session."}, status=status.HTTP_404_NOT_FOUND)
        return Response(stats.comparison([found[k] for k in keys]))
