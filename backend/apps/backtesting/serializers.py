import time
from datetime import UTC, datetime

from django.conf import settings
from django.db import transaction
from rest_framework import serializers

from apps.core.ids import CLIENT_ID_RE, new_id
from apps.instruments.models import Instrument
from apps.marketdata.timeframes import TIMEFRAMES

from . import engine
from .models import (
    MAX_SESSIONS,
    MAX_SYMBOLS,
    PRICE,
    QTY,
    SPEEDS,
    STEPS,
    BacktestExecution,
    BacktestOrder,
    BacktestPosition,
    BacktestSession,
    SessionSymbol,
    Side,
)

EARLIEST = 946_684_800  # 2000-01-01: no source goes further back


def _f(x):
    return None if x is None else float(x)


class SessionSymbolSerializer(serializers.Serializer):
    instrumentId = serializers.CharField(max_length=64)
    timeframe = serializers.CharField(max_length=4, required=False, default="1H")
    spread = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)

    def validate_timeframe(self, value):
        if value not in TIMEFRAMES:
            raise serializers.ValidationError("Unknown timeframe.")
        return value


class BacktestSessionSerializer(serializers.ModelSerializer):
    """The API uses the frontend's field names. Writing `symbols` replaces the session's symbols."""

    id = serializers.RegexField(CLIENT_ID_RE, source="key", required=False)
    symbols = SessionSymbolSerializer(many=True, write_only=True)
    startTime = serializers.IntegerField(source="start_time")
    endTime = serializers.IntegerField(source="end_time", required=False, allow_null=True)
    currentTime = serializers.IntegerField(source="current_time", required=False)
    processedUntil = serializers.IntegerField(source="processed_until", read_only=True)
    startingBalance = serializers.DecimalField(
        source="starting_balance", max_digits=20, decimal_places=2, required=False, min_value=1, max_value=10**9
    )
    balance = serializers.DecimalField(max_digits=20, decimal_places=6, read_only=True)
    riskPercent = serializers.DecimalField(
        source="risk_percent", max_digits=5, decimal_places=2, required=False, min_value=0, max_value=100
    )
    leverage = serializers.IntegerField(required=False, min_value=1, max_value=1000)
    commissionPerLot = serializers.DecimalField(source="commission_per_lot", max_digits=20, decimal_places=6, required=False, min_value=0)
    slippageTicks = serializers.IntegerField(source="slippage_ticks", required=False, min_value=0, max_value=1000)
    chartState = serializers.JSONField(source="chart_state", required=False)
    status = serializers.CharField(read_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    updatedAt = serializers.DateTimeField(source="updated_at", read_only=True)
    lastOpenedAt = serializers.DateTimeField(source="last_opened_at", read_only=True)

    class Meta:
        model = BacktestSession
        fields = [
            "id",
            "name",
            "description",
            "strategy",
            "symbols",
            "startTime",
            "endTime",
            "currentTime",
            "processedUntil",
            "step",
            "speed",
            "startingBalance",
            "balance",
            "currency",
            "riskPercent",
            "leverage",
            "commissionPerLot",
            "slippageTicks",
            "chartState",
            "status",
            "createdAt",
            "updatedAt",
            "lastOpenedAt",
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["symbols"] = [
            {"instrumentId": s.instrument_id, "timeframe": s.timeframe, "spread": _f(s.spread)} for s in instance.symbols.all()
        ]
        for k in ("startingBalance", "balance", "riskPercent", "commissionPerLot"):
            data[k] = float(data[k]) if data[k] is not None else None
        data["readOnly"] = instance.read_only
        return data

    # ---------------------------------------------------------------- validation

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give the session a name.")
        return value

    def validate_id(self, value: str) -> str:
        if self.instance is not None and value != self.instance.key:
            raise serializers.ValidationError("A session's id can't be changed.")
        user = self.context["request"].user
        if self.instance is None and BacktestSession.objects.filter(owner=user, key=value).exists():
            raise serializers.ValidationError("You already have a session with this id.")
        return value

    def validate_step(self, value: str) -> str:
        if value not in STEPS:
            raise serializers.ValidationError(f"Choose one of {', '.join(STEPS)}.")
        return value

    def validate_speed(self, value: str) -> str:
        if value not in SPEEDS:
            raise serializers.ValidationError(f"Choose one of {', '.join(SPEEDS)}.")
        return value

    def validate_currency(self, value: str) -> str:
        value = value.upper()
        if value != "USD":
            raise serializers.ValidationError("Only USD accounts for now.")
        return value

    def validate_chartState(self, value):
        if not isinstance(value, dict) or len(str(value)) > 200_000:
            raise serializers.ValidationError("Chart state must be an object (up to 200 KB).")
        return value

    def validate_symbols(self, value: list[dict]) -> list[dict]:
        if not value:
            raise serializers.ValidationError("Add at least one symbol.")
        if len(value) > MAX_SYMBOLS:
            raise serializers.ValidationError(f"A session can hold up to {MAX_SYMBOLS} symbols.")
        ids = [v["instrumentId"] for v in value]
        if len(set(ids)) != len(ids):
            raise serializers.ValidationError("Each symbol can be added once.")
        found = {i.id: i for i in Instrument.objects.filter(id__in=ids)}
        missing = [i for i in ids if i not in found]
        if missing:
            raise serializers.ValidationError(f"Unknown symbol: {', '.join(missing)}.")
        unavailable = [i for i in ids if found[i].status != Instrument.Status.ACTIVE]
        if unavailable:
            raise serializers.ValidationError(f"No data for: {', '.join(unavailable)}.")
        kept = set(self.instance.symbols.values_list("instrument_id", flat=True)) if self.instance is not None else set()
        allowed = set(settings.BACKTESTING_PROVIDERS)
        other = [i for i in ids if i not in kept and i.split(":", 1)[0] not in allowed]
        if other:
            names = ", ".join(p.capitalize() for p in sorted(allowed))
            raise serializers.ValidationError(f"Backtesting uses {names} data. Not available: {', '.join(other)}.")
        if self.instance is not None:
            busy = set(self.instance.positions.filter(status="open").values_list("instrument_id", flat=True)) | set(
                self.instance.orders.filter(status="pending").values_list("instrument_id", flat=True)
            )
            dropped = busy - set(ids)
            if dropped:
                raise serializers.ValidationError(f"Close the trades and orders on {', '.join(sorted(dropped))} before removing it.")
        self._instruments = found
        return value

    def validate(self, attrs):
        now = int(time.time())
        inst = self.instance
        if inst is not None and inst.read_only:
            allowed = {"name", "description", "strategy", "chart_state"}
            if set(attrs) - allowed:
                raise serializers.ValidationError({"detail": "This session is completed. Reopen it to change it."})
        start = attrs.get("start_time", inst.start_time if inst else None)
        end = attrs.get("end_time", inst.end_time if inst else None)
        if start is not None and not (EARLIEST <= start <= now - 3600):
            raise serializers.ValidationError({"startTime": "Pick a start date in the past (2000 or later)."})
        if end is not None and not (start < end <= now):
            raise serializers.ValidationError({"endTime": "The end must be after the start and not in the future."})

        if inst is None:
            attrs["current_time"] = start
            attrs["processed_until"] = start
            attrs["balance"] = attrs.get("starting_balance", BacktestSession._meta.get_field("starting_balance").default)
            user = self.context["request"].user
            if BacktestSession.objects.filter(owner=user).count() >= MAX_SESSIONS:
                raise serializers.ValidationError({"detail": f"You can keep up to {MAX_SESSIONS} sessions. Delete one to start another."})
            self._check_history(attrs["symbols"], start)
        else:
            started = inst.executions.exists() or inst.orders.exists()
            if started and ("start_time" in attrs or "starting_balance" in attrs):
                raise serializers.ValidationError({"detail": "The start and starting balance can't change once you've traded."})
            if "start_time" in attrs:
                attrs["processed_until"] = attrs["current_time"] = attrs["start_time"]
            if "starting_balance" in attrs:
                attrs["balance"] = attrs["starting_balance"]
            if "current_time" in attrs:
                # The clock moves forward through /advance/ (which runs the engine). Saving it only moves
                # back, to review what has already been processed.
                top = attrs.get("processed_until", inst.processed_until)
                attrs["current_time"] = max(start, min(attrs["current_time"], top))
        return attrs

    def _check_history(self, symbols: list[dict], start: int) -> None:
        """Every symbol needs history at the start, or the session would open on empty charts."""
        empty = []
        for s in symbols:
            instrument = self._instruments[s["instrumentId"]]
            try:
                ok = engine.has_history(instrument, start)
            except Exception:  # noqa: BLE001 - a provider error: let the session be created, charts will say
                ok = True
            if not ok:
                empty.append(instrument.symbol)
        if empty:
            day = datetime.fromtimestamp(start, UTC).strftime("%d %b %Y")
            raise serializers.ValidationError({"startTime": f"No history around {day} for {', '.join(empty)}. Pick a later start."})

    # ---------------------------------------------------------------- saving

    def _write_symbols(self, session, symbols):
        session.symbols.all().delete()
        SessionSymbol.objects.bulk_create(
            SessionSymbol(
                session=session, instrument_id=s["instrumentId"], timeframe=s.get("timeframe") or "1H", spread=s.get("spread"), position=i
            )
            for i, s in enumerate(symbols)
        )

    @transaction.atomic
    def create(self, validated):
        symbols = validated.pop("symbols")
        validated.setdefault("key", new_id())
        session = BacktestSession.objects.create(owner=self.context["request"].user, **validated)
        self._write_symbols(session, symbols)
        return session

    @transaction.atomic
    def update(self, instance, validated):
        symbols = validated.pop("symbols", None)
        for f, value in validated.items():
            setattr(instance, f, value)
        instance.save()
        if symbols is not None:
            self._write_symbols(instance, symbols)
        return instance


# -------------------------------------------------------------------- trading


class OrderRequest(serializers.Serializer):
    id = serializers.RegexField(CLIENT_ID_RE, help_text="Client id; repeating a request with the same id does nothing new")
    at = serializers.IntegerField(help_text="The session clock the trader placed it at")
    instrumentId = serializers.CharField(max_length=64)
    type = serializers.ChoiceField(choices=BacktestOrder.Type.choices)
    side = serializers.ChoiceField(choices=Side.choices)
    quantity = serializers.DecimalField(**QTY, min_value=0)
    price = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)
    stopLoss = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)
    takeProfit = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)
    addTo = serializers.IntegerField(required=False, allow_null=True, help_text="Trade number to add to")
    comment = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    setup = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")


class OrderChange(serializers.Serializer):
    at = serializers.IntegerField()
    price = serializers.DecimalField(**PRICE, required=False, min_value=0)
    quantity = serializers.DecimalField(**QTY, required=False, min_value=0)
    stopLoss = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)
    takeProfit = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)


class PositionChange(serializers.Serializer):
    at = serializers.IntegerField()
    stopLoss = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)
    takeProfit = serializers.DecimalField(**PRICE, required=False, allow_null=True, min_value=0)
    comment = serializers.CharField(max_length=200, required=False, allow_blank=True)
    setup = serializers.CharField(max_length=80, required=False, allow_blank=True)


class CloseRequest(serializers.Serializer):
    at = serializers.IntegerField()
    requestId = serializers.RegexField(CLIENT_ID_RE, required=False, help_text="Client id; a repeat closes nothing more")
    quantity = serializers.DecimalField(**QTY, required=False, allow_null=True, min_value=0, help_text="Lots; none: all")


class AdvanceRequest(serializers.Serializer):
    to = serializers.IntegerField()


def order_data(o: BacktestOrder) -> dict:
    return {
        "id": o.key,
        "instrumentId": o.instrument_id,
        "type": o.type,
        "side": o.side,
        "quantity": _f(o.quantity),
        "price": _f(o.price),
        "stopLoss": _f(o.stop_loss),
        "takeProfit": _f(o.take_profit),
        "status": o.status,
        "rejectReason": o.reject_reason,
        "addTo": o.add_to.number if o.add_to_id else None,
        "trade": o.position.number if o.position_id else None,
        "placedAt": o.placed_at,
        "filledAt": o.filled_at,
        "cancelledAt": o.cancelled_at,
        "comment": o.comment,
        "setup": o.setup,
    }


def execution_data(e: BacktestExecution) -> dict:
    return {
        "kind": e.kind,
        "side": e.side,
        "price": _f(e.price),
        "quantity": _f(e.quantity),
        "pnl": _f(e.pnl),
        "commission": _f(e.commission),
        "spreadCost": _f(e.spread_cost),
        "slippageCost": _f(e.slippage_cost),
        "balanceAfter": _f(e.balance_after),
        "time": e.executed_at,
    }


def position_data(p: BacktestPosition, unrealized=None, *, executions: bool = False) -> dict:
    net = p.net_pnl
    out = {
        "trade": p.number,
        "instrumentId": p.instrument_id,
        "side": p.side,
        "status": p.status,
        "entryPrice": _f(p.entry_price),
        "quantity": _f(p.quantity),
        "remaining": _f(p.remaining),
        "stopLoss": _f(p.stop_loss),
        "takeProfit": _f(p.take_profit),
        "initialStopLoss": _f(p.initial_stop_loss),
        "initialTakeProfit": _f(p.initial_take_profit),
        "riskAmount": _f(p.risk_amount),
        "exitPrice": _f(p.exit_price),
        "grossPnl": _f(p.gross_pnl),
        "commission": _f(p.commission),
        "spreadCost": _f(p.spread_cost),
        "slippageCost": _f(p.slippage_cost),
        "netPnl": _f(net),
        "unrealizedPnl": _f(unrealized),
        "rMultiple": _f(net / p.risk_amount) if p.risk_amount and p.status == BacktestPosition.Status.CLOSED else None,
        "openedAt": p.opened_at,
        "closedAt": p.closed_at,
        "comment": p.comment,
        "setup": p.setup,
    }
    if executions:
        out["executions"] = [execution_data(e) for e in p.executions.all()]
    return out
