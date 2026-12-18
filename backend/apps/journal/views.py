"""
Trading journal API (signed in; everything is private to its owner). Routes in urls.py.

Trades:     trades/ (list with filters + pagination, create manual), trades/{id}/ (detail, edit, delete),
            trades/{id}/close/, executions, emotions, mistakes, review, audit
Documents:  notes/, screenshots/ (multipart upload; image served by screenshots/{id}/image/ to its owner)
Labels:     accounts/, strategies/, setups/, mistake-categories/, emotion-categories/
Days:       daily/, sessions/ (market sessions grouping trades)
Analytics:  analytics/overview|equity-curve|breakdown|emotions|mistakes|risk|calendar/
Imports:    imports/backtesting/ (bring backtest trades in; repeatable, no duplicates)
            imports/mt5/ (an MT5 history report, HTML or Excel; preview with dryRun, no duplicates)
Reports:    reports/export/?type=csv|xlsx|pdf
"""

from django.db import transaction
from django.db.models import Q
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ids import new_id

from . import analytics, reports
from .models import (
    AuditEntry,
    DailyJournal,
    Emotion,
    EmotionCategory,
    JournalExecution,
    JournalTrade,
    MarketSession,
    Mistake,
    MistakeCategory,
    Note,
    Review,
    Screenshot,
    Setup,
    Strategy,
    TradingAccount,
)
from .pnl import PnlError, recalc
from .serializers import (
    AccountSerializer,
    CategorySerializer,
    DailySerializer,
    EmotionSerializer,
    ExecutionSerializer,
    MarketSessionSerializer,
    MistakeSerializer,
    NoteSerializer,
    ReviewSerializer,
    ScreenshotSerializer,
    SetupSerializer,
    StrategySerializer,
    TradeSerializer,
)

PAGE = 50
MAX_PAGE = 500


def _ctx(request):
    return {"request": request}


# ---------------------------------------------------------------- generic owned lists


class OwnedList(APIView):
    model = None
    serializer = None

    def queryset(self, request):
        return self.model.objects.filter(owner=request.user)

    def get(self, request):
        return Response(self.serializer(self.queryset(request)[:MAX_PAGE], many=True, context=_ctx(request)).data)

    def post(self, request):
        s = self.serializer(data=request.data, context=_ctx(request))
        s.is_valid(raise_exception=True)
        return Response(self.serializer(s.save(), context=_ctx(request)).data, status=status.HTTP_201_CREATED)


class OwnedDetail(APIView):
    model = None
    serializer = None

    def obj(self, request, key):
        return get_object_or_404(self.model, owner=request.user, key=key)

    def get(self, request, key):
        return Response(self.serializer(self.obj(request, key), context=_ctx(request)).data)

    def patch(self, request, key):
        s = self.serializer(self.obj(request, key), data=request.data, partial=True, context=_ctx(request))
        s.is_valid(raise_exception=True)
        return Response(self.serializer(s.save(), context=_ctx(request)).data)

    def delete(self, request, key):
        self.obj(request, key).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AccountList(OwnedList):
    model, serializer = TradingAccount, AccountSerializer


class AccountDetail(OwnedDetail):
    model, serializer = TradingAccount, AccountSerializer


class StrategyList(OwnedList):
    model, serializer = Strategy, StrategySerializer


class StrategyDetail(OwnedDetail):
    """GET adds the strategy's performance (journal spec 10.3)."""

    model, serializer = Strategy, StrategySerializer

    def get(self, request, key):
        strategy = self.obj(request, key)
        data = StrategySerializer(strategy, context=_ctx(request)).data
        trades, other = analytics.counted(list(_trades(request.user).filter(strategy=strategy)))
        mistakes = analytics.mistakes(trades)["mistakes"][:5]
        data["performance"] = {
            **analytics.summary(trades),
            "otherCurrencyTrades": other,
            "byInstrument": analytics.breakdown(trades, "instrument"),
            "bySession": analytics.breakdown(trades, "session"),
            "commonMistakes": mistakes,
            "followedPlanRate": _followed_rate(trades),
        }
        return Response(data)


def _followed_rate(trades):
    answers = []
    for t in trades:
        try:
            if t.review.followed_plan is not None:
                answers.append(t.review.followed_plan)
        except Review.DoesNotExist:
            pass
    return round(sum(answers) / len(answers) * 100, 2) if answers else None


class SetupList(OwnedList):
    model, serializer = Setup, SetupSerializer

    def queryset(self, request):
        return super().queryset(request).select_related("strategy")


class SetupDetail(OwnedDetail):
    model, serializer = Setup, SetupSerializer


class CategoryList(APIView):
    """Defaults plus the user's own. POST adds one of the user's own."""

    model = None

    def get(self, request):
        qs = self.model.objects.filter(Q(owner__isnull=True) | Q(owner=request.user))
        return Response(CategorySerializer(qs, many=True).data)

    def post(self, request):
        s = CategorySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        name = s.validated_data["name"].strip()
        if self.model.objects.filter(Q(owner__isnull=True) | Q(owner=request.user), name__iexact=name).exists():
            raise ValidationError({"name": "That one exists already."})
        fields = {"name": name, "description": s.validated_data.get("description", "")}
        if self.model is MistakeCategory:
            fields["group"] = s.validated_data.get("group", "")
        obj = self.model.objects.create(owner=request.user, key=new_id(), **fields)
        return Response(CategorySerializer(obj).data, status=status.HTTP_201_CREATED)


class CategoryDetail(APIView):
    model = None

    def delete(self, request, key):
        obj = get_object_or_404(self.model, owner=request.user, key=key)  # defaults can't be deleted
        if self.model is MistakeCategory and Mistake.objects.filter(category=obj).exists():
            raise ValidationError({"detail": "Mistakes are recorded under it; it can't be deleted."})
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MistakeCategoryList(CategoryList):
    model = MistakeCategory


class MistakeCategoryDetail(CategoryDetail):
    model = MistakeCategory


class EmotionCategoryList(CategoryList):
    model = EmotionCategory


class EmotionCategoryDetail(CategoryDetail):
    model = EmotionCategory


# ---------------------------------------------------------------- trades


def _trades(user):
    return (
        JournalTrade.objects.filter(owner=user)
        .select_related("strategy", "setup", "account", "backtest_session", "backtest_position", "review")
        .prefetch_related("emotions", "mistakes__category")
    )


def filter_trades(user, params):
    """Journal spec 15: filters shared by the trade list, analytics and exports."""
    qs = _trades(user)
    p = params
    if v := p.get("from"):
        qs = qs.filter(entry_time__gte=int(v))
    if v := p.get("to"):
        qs = qs.filter(entry_time__lte=int(v))
    for param, field in (("source", "source"), ("direction", "direction"), ("status", "status"), ("session", "trading_session"),
                         ("timeframe", "timeframe")):  # fmt: skip
        if v := p.get(param):
            qs = qs.filter(**{f"{field}__in": v.split(",")})
    if v := p.get("symbol"):
        qs = qs.filter(symbol__in=v.split(","))
    if v := p.get("strategy"):
        qs = qs.filter(strategy__key__in=v.split(","))
    if v := p.get("setup"):
        qs = qs.filter(setup__key__in=v.split(","))
    if v := p.get("account"):
        qs = qs.filter(account__key__in=v.split(","))
    if v := p.get("backtestSession"):
        qs = qs.filter(backtest_session__key=v)
    if v := p.get("emotion"):
        qs = qs.filter(emotions__name__in=v.split(",")).distinct()
    if v := p.get("mistake"):
        qs = qs.filter(mistakes__category__key__in=v.split(",")).distinct()
    if v := p.get("minRating"):
        qs = qs.filter(review__overall_rating__gte=int(v))
    if (v := p.get("result")) in ("win", "loss", "breakeven"):
        qs = qs.filter(**{"win": {"net_pnl__gt": 0}, "loss": {"net_pnl__lt": 0}, "breakeven": {"net_pnl": 0}}[v])
    if v := p.get("minPnl"):
        qs = qs.filter(net_pnl__gte=v)
    if v := p.get("maxPnl"):
        qs = qs.filter(net_pnl__lte=v)
    if v := p.get("q"):
        qs = qs.filter(
            Q(key=v) | Q(symbol__icontains=v) | Q(entry_reason__icontains=v) | Q(exit_reason__icontains=v) | Q(tags__icontains=v)
        )
    return qs


SORTS = {"entry": "entry_time", "exit": "exit_time", "pnl": "net_pnl", "symbol": "symbol", "created": "created_at"}


def _audit(trade, before: dict, after: dict, *, by_sync=False):
    changes = {k: [str(before[k]) if before[k] is not None else None, str(after[k]) if after[k] is not None else None]
               for k in after if before.get(k) != after[k]}  # fmt: skip
    if changes:
        AuditEntry.objects.create(trade=trade, changes=changes, by_sync=by_sync)


AUDITED = ["direction", "status", "entry_price", "exit_price", "quantity", "stop_loss", "take_profit", "gross_pnl", "net_pnl",
           "commission", "swap", "other_costs", "pnl_is_manual", "entry_time", "exit_time", "strategy_id", "setup_id"]  # fmt: skip


def _snapshot(t):
    return {f: getattr(t, f) for f in AUDITED}


class TradeList(APIView):
    def get(self, request):
        try:
            qs = filter_trades(request.user, request.query_params)
        except (ValueError, TypeError) as e:
            raise ValidationError({"detail": "A filter value isn't valid."}) from e
        sort = request.query_params.get("sort", "-entry")
        field = SORTS.get(sort.lstrip("-"), "entry_time")
        qs = qs.order_by(("-" if sort.startswith("-") else "") + field, "-created_at")
        try:
            page = max(1, int(request.query_params.get("page", 1)))
            size = min(MAX_PAGE, max(1, int(request.query_params.get("pageSize", PAGE))))
        except ValueError as e:
            raise ValidationError({"detail": "page and pageSize are numbers."}) from e
        total = qs.count()
        items = qs[(page - 1) * size : page * size]
        return Response(
            {"count": total, "page": page, "pageSize": size, "results": TradeSerializer(items, many=True, context=_ctx(request)).data}
        )

    @transaction.atomic
    def post(self, request):
        s = TradeSerializer(data=request.data, context=_ctx(request))
        s.is_valid(raise_exception=True)
        trade = s.save()
        execs = request.data.get("executions") or []
        if execs:
            es = ExecutionSerializer(data=execs, many=True)
            es.is_valid(raise_exception=True)
            for e in es.validated_data:
                JournalExecution.objects.create(trade=trade, **e)
        try:
            recalc(trade)
        except PnlError as e:
            raise ValidationError({"executions": str(e)}) from e
        trade.save()
        return Response(trade_detail(trade, request), status=status.HTTP_201_CREATED)


def trade_detail(trade, request) -> dict:
    data = TradeSerializer(trade, context=_ctx(request)).data
    if trade.source == JournalTrade.Source.BACKTEST and trade.backtest_position_id:
        from apps.backtesting.serializers import execution_data

        data["executions"] = [{**execution_data(e), "fromBacktest": True} for e in trade.backtest_position.executions.all()]
    else:
        data["executions"] = ExecutionSerializer(trade.executions.all(), many=True).data
    data["emotions"] = EmotionSerializer(trade.emotions.all(), many=True).data
    data["mistakes"] = MistakeSerializer(trade.mistakes.select_related("category", "screenshot"), many=True).data
    data["notes"] = NoteSerializer(trade.notes.all(), many=True, context=_ctx(request)).data
    data["screenshots"] = ScreenshotSerializer(trade.screenshots.all(), many=True, context=_ctx(request)).data
    try:
        data["review"] = ReviewSerializer(trade.review).data
    except Review.DoesNotExist:
        data["review"] = None
    data["marketSessions"] = [s.key for s in trade.market_sessions.all()]
    return data


def _trade(request, key) -> JournalTrade:
    return get_object_or_404(_trades(request.user), key=key)


class TradeDetail(APIView):
    def get(self, request, key):
        return Response(trade_detail(_trade(request, key), request))

    @transaction.atomic
    def patch(self, request, key):
        trade = _trade(request, key)
        before = _snapshot(trade)
        s = TradeSerializer(trade, data=request.data, partial=True, context=_ctx(request))
        s.is_valid(raise_exception=True)
        trade = s.save()
        try:
            recalc(trade)
        except PnlError as e:
            raise ValidationError({"detail": str(e)}) from e
        trade.save()
        _audit(trade, before, _snapshot(trade))
        return Response(trade_detail(trade, request))

    def delete(self, request, key):
        trade = _trade(request, key)
        if trade.source == JournalTrade.Source.BACKTEST and trade.backtest_position_id:
            raise ValidationError({"detail": "This trade belongs to a backtesting session. Delete the session to remove it."})
        trade.delete()  # strategies and setups stay
        return Response(status=status.HTTP_204_NO_CONTENT)


class TradeClose(APIView):
    """POST {price, time, quantity?, commission?}: an exit for the rest (or part) of an open manual trade."""

    @transaction.atomic
    def post(self, request, key):
        trade = _trade(request, key)
        if trade.source == JournalTrade.Source.BACKTEST:
            raise ValidationError({"detail": "Close backtest trades in their session."})
        if trade.status != JournalTrade.Status.OPEN:
            raise ValidationError({"detail": "Only open trades can be closed."})
        open_qty = sum((e.quantity for e in trade.executions.filter(kind="entry")), 0) - sum(
            (e.quantity for e in trade.executions.filter(kind="exit")), 0
        )
        data = {"kind": "exit", "quantity": request.data.get("quantity") or open_qty, **{k: request.data.get(k) for k in ("price", "time")}}
        if request.data.get("commission") is not None:
            data["commission"] = request.data["commission"]
        es = ExecutionSerializer(data=data)
        es.is_valid(raise_exception=True)
        before = _snapshot(trade)
        JournalExecution.objects.create(trade=trade, **es.validated_data)
        try:
            recalc(trade)
        except PnlError as e:
            raise ValidationError({"quantity": str(e)}) from e
        trade.save()
        _audit(trade, before, _snapshot(trade))
        return Response(trade_detail(trade, request))


class _TradeChild(APIView):
    """trades/{id}/<children>/ GET, POST; children/{pk}/ PATCH, DELETE."""

    model = None
    serializer = None
    related = ""
    affects_pnl = False

    def list(self, trade):
        return getattr(trade, self.related).all()

    def get(self, request, key):
        return Response(self.serializer(self.list(_trade(request, key)), many=True, context=_ctx(request)).data)

    @transaction.atomic
    def post(self, request, key):
        trade = _trade(request, key)
        if self.affects_pnl and trade.source == JournalTrade.Source.BACKTEST:
            raise ValidationError({"detail": "Fills of a backtest trade come from its session."})
        s = self.serializer(data=request.data, context=_ctx(request))
        s.is_valid(raise_exception=True)
        before = _snapshot(trade)
        obj = s.save(trade=trade)
        if self.affects_pnl:
            try:
                recalc(trade)
            except PnlError as e:
                raise ValidationError({"quantity": str(e)}) from e
            trade.save()
            _audit(trade, before, _snapshot(trade))
        return Response(self.serializer(obj, context=_ctx(request)).data, status=status.HTTP_201_CREATED)


class _TradeChildDetail(APIView):
    model = None
    serializer = None
    affects_pnl = False

    def obj(self, request, pk):
        return get_object_or_404(self.model, pk=pk, trade__owner=request.user)

    def patch(self, request, pk):
        s = self.serializer(self.obj(request, pk), data=request.data, partial=True, context=_ctx(request))
        s.is_valid(raise_exception=True)
        return Response(self.serializer(s.save(), context=_ctx(request)).data)

    @transaction.atomic
    def delete(self, request, pk):
        obj = self.obj(request, pk)
        trade = obj.trade
        obj.delete()
        if self.affects_pnl:
            before = _snapshot(trade)
            try:
                recalc(trade)
            except PnlError as e:
                raise ValidationError({"detail": str(e)}) from e
            trade.save()
            _audit(trade, before, _snapshot(trade))
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExecutionList(_TradeChild):
    model, serializer, related, affects_pnl = JournalExecution, ExecutionSerializer, "executions", True


class ExecutionDetail(_TradeChildDetail):
    model, serializer, affects_pnl = JournalExecution, ExecutionSerializer, True


class EmotionList(_TradeChild):
    model, serializer, related = Emotion, EmotionSerializer, "emotions"


class EmotionDetail(_TradeChildDetail):
    model, serializer = Emotion, EmotionSerializer


class MistakeList(_TradeChild):
    model, serializer, related = Mistake, MistakeSerializer, "mistakes"


class MistakeDetail(_TradeChildDetail):
    model, serializer = Mistake, MistakeSerializer


class TradeReview(APIView):
    def get(self, request, key):
        trade = _trade(request, key)
        review = Review.objects.filter(trade=trade).first()
        return Response(ReviewSerializer(review).data if review else None)

    def put(self, request, key):
        trade = _trade(request, key)
        review = Review.objects.filter(trade=trade).first()
        s = ReviewSerializer(review, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        review = s.save(trade=trade)
        return Response(ReviewSerializer(review).data)

    patch = post = put


class TradeAudit(APIView):
    def get(self, request, key):
        trade = _trade(request, key)
        return Response([{"at": a.at, "changes": a.changes, "bySync": a.by_sync} for a in trade.audit.all()[:200]])


# ---------------------------------------------------------------- notes and screenshots


class NoteList(OwnedList):
    model, serializer = Note, NoteSerializer

    def queryset(self, request):
        qs = Note.objects.filter(owner=request.user).select_related("trade", "daily", "backtest_session", "strategy")
        p = request.query_params
        if v := p.get("trade"):
            qs = qs.filter(trade__key=v)
        if v := p.get("daily"):
            qs = qs.filter(daily__key=v)
        if v := p.get("backtestSession"):
            qs = qs.filter(backtest_session__key=v)
        if v := p.get("strategy"):
            qs = qs.filter(strategy__key=v)
        if v := p.get("category"):
            qs = qs.filter(category=v)
        if p.get("general") == "1":
            qs = qs.filter(trade__isnull=True, daily__isnull=True, backtest_session__isnull=True)
        if v := p.get("q"):
            qs = qs.filter(Q(title__icontains=v) | Q(content__icontains=v))
        return qs.order_by("replay_time" if p.get("backtestSession") else "-created_at")


class NoteDetail(OwnedDetail):
    model, serializer = Note, NoteSerializer


class ScreenshotList(OwnedList):
    model, serializer = Screenshot, ScreenshotSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def queryset(self, request):
        qs = Screenshot.objects.filter(owner=request.user).select_related("trade", "backtest_session")
        if v := request.query_params.get("trade"):
            qs = qs.filter(trade__key=v)
        if v := request.query_params.get("backtestSession"):
            qs = qs.filter(backtest_session__key=v)
        return qs

    def post(self, request):
        import json

        # A plain dict (a QueryDict would turn the parsed lists below back into form values).
        data = {k: request.data.get(k) for k in request.data}
        # Multipart sends JSON fields as text.
        for k in ("chartState", "annotations"):
            if isinstance(data.get(k), str):
                try:
                    data[k] = json.loads(data[k])
                except ValueError as e:
                    raise ValidationError({k: "Not valid JSON."}) from e
        s = ScreenshotSerializer(data=data, context=_ctx(request))
        s.is_valid(raise_exception=True)
        return Response(ScreenshotSerializer(s.save(), context=_ctx(request)).data, status=status.HTTP_201_CREATED)


class ScreenshotDetail(OwnedDetail):
    model, serializer = Screenshot, ScreenshotSerializer

    def delete(self, request, key):
        shot = self.obj(request, key)
        shot.image.delete(save=False)
        shot.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ScreenshotImage(APIView):
    """The picture, to its owner only (no public media URL)."""

    def get(self, request, key):
        shot = get_object_or_404(Screenshot, owner=request.user, key=key)
        try:
            f = shot.image.open("rb")
        except (FileNotFoundError, ValueError) as e:
            raise Http404 from e
        response = FileResponse(f, content_type={"png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}.get(
            shot.image.name.rsplit(".", 1)[-1].lower(), "application/octet-stream"))  # fmt: skip
        response["Cache-Control"] = "private, max-age=86400"
        return response


# ---------------------------------------------------------------- days and sessions


class DailyList(OwnedList):
    model, serializer = DailyJournal, DailySerializer

    def queryset(self, request):
        qs = DailyJournal.objects.filter(owner=request.user)
        if v := request.query_params.get("from"):
            qs = qs.filter(date__gte=v)
        if v := request.query_params.get("to"):
            qs = qs.filter(date__lte=v)
        return qs


class DailyDetail(OwnedDetail):
    model, serializer = DailyJournal, DailySerializer


class MarketSessionList(OwnedList):
    model, serializer = MarketSession, MarketSessionSerializer

    def queryset(self, request):
        return MarketSession.objects.filter(owner=request.user).prefetch_related("trades")


class MarketSessionDetail(OwnedDetail):
    model, serializer = MarketSession, MarketSessionSerializer

    def get(self, request, key):
        s = self.obj(request, key)
        data = MarketSessionSerializer(s, context=_ctx(request)).data
        trades, other = analytics.counted(list(_trades(request.user).filter(market_sessions=s)))
        data["performance"] = {**analytics.summary(trades), "otherCurrencyTrades": other}
        return Response(data)


# ---------------------------------------------------------------- analytics, imports, reports


def _counted(request):
    try:
        qs = filter_trades(request.user, request.query_params)
    except (ValueError, TypeError) as e:
        raise ValidationError({"detail": "A filter value isn't valid."}) from e
    return analytics.counted(list(qs))


class Analytics(APIView):
    """analytics/<kind>/ with the trade list's filters."""

    def get(self, request, kind):
        trades, other = _counted(request)
        if kind == "overview":
            open_count = filter_trades(request.user, request.query_params).filter(status="open").count()
            return Response({**analytics.summary(trades), "otherCurrencyTrades": other, "openTrades": open_count})
        if kind == "equity-curve":
            return Response(analytics.equity(trades))
        if kind == "breakdown":
            by = request.query_params.get("by", "instrument")
            if by not in analytics.BREAKDOWNS:
                raise ValidationError({"by": f"One of {', '.join(analytics.BREAKDOWNS)}."})
            return Response(analytics.breakdown(trades, by))
        if kind == "emotions":
            return Response(analytics.emotions(trades))
        if kind == "mistakes":
            return Response(analytics.mistakes(trades))
        if kind == "risk":
            return Response(analytics.risk(trades))
        if kind == "calendar":
            return Response(analytics.calendar(trades, request.query_params.get("month")))
        raise Http404


class ImportBacktesting(APIView):
    """POST {sessionId?}: brings backtest trades into the journal (all sessions, or one). No duplicates."""

    def post(self, request):
        from apps.backtesting.models import BacktestSession

        from .sync import sync_session

        sessions = BacktestSession.objects.filter(owner=request.user)
        if key := request.data.get("sessionId"):
            sessions = sessions.filter(key=key)
            if not sessions.exists():
                raise Http404
        n = sum(sync_session(s) for s in sessions)
        return Response({"trades": n})


class ImportMT5(APIView):
    """POST multipart {file, utcOffset (minutes, the broker server's offset from UTC), dryRun?}."""

    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        from . import mt5

        f = request.FILES.get("file")
        if f is None:
            raise ValidationError({"file": "Attach the MT5 report (HTML or Excel)."})
        if f.size > mt5.MAX_BYTES:
            raise ValidationError({"file": "The report is over 20 MB."})
        try:
            offset = int(request.data.get("utcOffset", 0))
        except (TypeError, ValueError) as e:
            raise ValidationError({"utcOffset": "Minutes from UTC, e.g. 120 for UTC+2."}) from e
        if not -720 <= offset <= 840:
            raise ValidationError({"utcOffset": "Between UTC-12 and UTC+14."})
        try:
            report = mt5.parse(f.read(), f.name or "")
        except mt5.ReportError as e:
            raise ValidationError({"file": str(e)}) from e
        if not report.trades:
            raise ValidationError({"file": "No closed trades were found in this report."})
        dry = str(request.data.get("dryRun", "")).lower() in ("1", "true", "yes")
        result = mt5.import_report(request.user, report, offset, dry_run=dry)
        return Response({**result, "dryRun": dry}, status=status.HTTP_200_OK if dry else status.HTTP_201_CREATED)


class ReportExport(APIView):
    """GET ?type=csv|xlsx|pdf&title=... with the trade list's filters: a report file.
    (`type`, not `format`: DRF keeps ?format= for choosing its own renderers.)"""

    def get(self, request):
        fmt = request.query_params.get("type", "csv")
        if fmt not in reports.FORMATS:
            raise ValidationError({"type": "csv, xlsx or pdf."})
        try:
            qs = filter_trades(request.user, request.query_params).order_by("entry_time", "created_at")
        except (ValueError, TypeError) as e:
            raise ValidationError({"detail": "A filter value isn't valid."}) from e
        return reports.respond(list(qs), fmt, dict(request.query_params.items()))
