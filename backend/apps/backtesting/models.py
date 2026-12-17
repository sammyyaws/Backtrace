"""
Backtesting (account required). A session replays one or more symbols together on a single clock,
from a start date in the past, with a simulated account the trader places orders against.

    BacktestSession ─┬─ SessionSymbol      instrument, timeframe last used, spread
                     ├─ BacktestOrder      market / limit / stop, pending until triggered
                     ├─ BacktestPosition   one trade: entries, partial exits, final close
                     └─ BacktestExecution  every fill (entry, exit, SL, TP), with its costs

Times are Unix seconds (UTC). Two clocks:

* `current_time` is what the trader is looking at. Charts show what had happened by then.
* `processed_until` is how far the execution engine has run. Fills, stop-losses and pending orders are
  worked out from stored candles up to this time only. The trader may step back to review
  (`current_time < processed_until`), but can only trade at `processed_until`: candles already seen
  can't be traded again.

Prices are the provider's candles, treated as bid. Buys fill at bid + spread, sells at bid. Money is in
the account currency (USD).
"""

from decimal import Decimal

from django.conf import settings
from django.db import models

from apps.core.ids import validate_client_id
from apps.core.models import TimestampedModel

MAX_SESSIONS = 50
MAX_SYMBOLS = 10
MAX_OPEN = 100  # open positions + pending orders per session
STEPS = ["1m", "5m", "15m", "30m", "1H", "4H", "1D"]
SPEEDS = ["0.25", "0.5", "1", "2", "3", "5", "10", "20", "50"]

PRICE = {"max_digits": 24, "decimal_places": 10}
MONEY = {"max_digits": 20, "decimal_places": 6}
QTY = {"max_digits": 20, "decimal_places": 8}


class BacktestSession(TimestampedModel):
    class Status(models.TextChoices):
        DRAFT = "draft"
        IN_PROGRESS = "in_progress"
        PAUSED = "paused"
        COMPLETED = "completed"
        ARCHIVED = "archived"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="backtest_sessions")
    key = models.CharField(max_length=64, validators=[validate_client_id])
    name = models.CharField(max_length=80)
    description = models.TextField(blank=True, max_length=2000)
    strategy = models.CharField(max_length=80, blank=True)

    start_time = models.BigIntegerField(help_text="Where the replay starts")
    end_time = models.BigIntegerField(null=True, blank=True, help_text="Where the replay stops (none: up to the present)")
    current_time = models.BigIntegerField(help_text="The clock the trader is looking at")
    processed_until = models.BigIntegerField(help_text="How far the execution engine has run")
    step = models.CharField(max_length=4, default="1H")
    speed = models.CharField(max_length=5, default="1")

    starting_balance = models.DecimalField(**MONEY, default=Decimal(10_000))
    balance = models.DecimalField(**MONEY, default=Decimal(10_000), help_text="Realized: starting balance + closed P/L - costs")
    currency = models.CharField(max_length=3, default="USD")
    leverage = models.PositiveIntegerField(default=100)
    risk_percent = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal(1), help_text="Default risk per trade")
    commission_per_lot = models.DecimalField(**MONEY, default=Decimal(0), help_text="Per lot, each side")
    slippage_ticks = models.PositiveIntegerField(default=0, help_text="Against the trader on market and stop fills")

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    chart_state = models.JSONField(default=dict, blank=True)
    last_opened_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-last_opened_at", "-created_at"]
        constraints = [models.UniqueConstraint(fields=["owner", "key"], name="backtest_session_owner_key_unique")]
        indexes = [models.Index(fields=["owner", "status"])]

    def __str__(self) -> str:
        return f"{self.name} ({self.owner_id})"

    @property
    def read_only(self) -> bool:
        return self.status in (self.Status.COMPLETED, self.Status.ARCHIVED)


class SessionSymbol(models.Model):
    session = models.ForeignKey(BacktestSession, on_delete=models.CASCADE, related_name="symbols")
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="+")
    timeframe = models.CharField(max_length=4, default="1H", help_text="Chart timeframe last used for this symbol")
    spread = models.DecimalField(**PRICE, null=True, blank=True, help_text="In price; none: the instrument's typical spread")
    position = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["position", "id"]
        constraints = [models.UniqueConstraint(fields=["session", "instrument"], name="session_symbol_unique")]

    def __str__(self) -> str:
        return f"{self.instrument_id} {self.timeframe}"


class Side(models.TextChoices):
    BUY = "buy"
    SELL = "sell"


class BacktestPosition(models.Model):
    """One trade: opened by a fill, added to, partly closed, closed. Hedging allowed (several per symbol)."""

    class Status(models.TextChoices):
        OPEN = "open"
        CLOSED = "closed"

    session = models.ForeignKey(BacktestSession, on_delete=models.CASCADE, related_name="positions")
    number = models.PositiveIntegerField(help_text="Trade number within the session")
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.PROTECT, related_name="+")
    side = models.CharField(max_length=4, choices=Side.choices)
    status = models.CharField(max_length=6, choices=Status.choices, default=Status.OPEN)
    entry_price = models.DecimalField(**PRICE, help_text="Volume-weighted average entry")
    quantity = models.DecimalField(**QTY, help_text="Total lots entered")
    remaining = models.DecimalField(**QTY)
    stop_loss = models.DecimalField(**PRICE, null=True, blank=True)
    take_profit = models.DecimalField(**PRICE, null=True, blank=True)
    initial_stop_loss = models.DecimalField(**PRICE, null=True, blank=True)
    initial_take_profit = models.DecimalField(**PRICE, null=True, blank=True)
    risk_amount = models.DecimalField(**MONEY, null=True, blank=True, help_text="Money at risk at entry (from the initial stop)")
    exit_price = models.DecimalField(**PRICE, null=True, blank=True, help_text="Volume-weighted average exit")
    gross_pnl = models.DecimalField(**MONEY, default=Decimal(0), help_text="Realized, from the fill prices (spread and slippage included)")
    commission = models.DecimalField(**MONEY, default=Decimal(0))
    spread_cost = models.DecimalField(**MONEY, default=Decimal(0), help_text="Already in the fill prices; shown for review")
    slippage_cost = models.DecimalField(**MONEY, default=Decimal(0), help_text="Already in the fill prices; shown for review")
    opened_at = models.BigIntegerField()
    closed_at = models.BigIntegerField(null=True, blank=True)
    comment = models.CharField(max_length=200, blank=True)
    setup = models.CharField(max_length=80, blank=True)

    class Meta:
        ordering = ["number"]
        constraints = [models.UniqueConstraint(fields=["session", "number"], name="backtest_position_number_unique")]
        indexes = [models.Index(fields=["session", "status"])]

    def __str__(self) -> str:
        return f"#{self.number} {self.side} {self.instrument_id}"

    @property
    def net_pnl(self) -> Decimal:
        return self.gross_pnl - self.commission


class BacktestOrder(models.Model):
    class Type(models.TextChoices):
        MARKET = "market"
        LIMIT = "limit"
        STOP = "stop"

    class Status(models.TextChoices):
        PENDING = "pending"
        FILLED = "filled"
        CANCELLED = "cancelled"
        REJECTED = "rejected"

    session = models.ForeignKey(BacktestSession, on_delete=models.CASCADE, related_name="orders")
    key = models.CharField(
        max_length=64, validators=[validate_client_id], help_text="Client id: repeating a request returns the same order"
    )
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.PROTECT, related_name="+")
    type = models.CharField(max_length=6, choices=Type.choices)
    side = models.CharField(max_length=4, choices=Side.choices)
    quantity = models.DecimalField(**QTY)
    price = models.DecimalField(**PRICE, null=True, blank=True, help_text="Limit or stop price")
    stop_loss = models.DecimalField(**PRICE, null=True, blank=True)
    take_profit = models.DecimalField(**PRICE, null=True, blank=True)
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.PENDING)
    reject_reason = models.CharField(max_length=200, blank=True)
    position = models.ForeignKey(BacktestPosition, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders")
    add_to = models.ForeignKey(
        BacktestPosition, null=True, blank=True, on_delete=models.SET_NULL, related_name="+", help_text="Adds to this position when filled"
    )
    placed_at = models.BigIntegerField()
    filled_at = models.BigIntegerField(null=True, blank=True)
    cancelled_at = models.BigIntegerField(null=True, blank=True)
    comment = models.CharField(max_length=200, blank=True)
    setup = models.CharField(max_length=80, blank=True)

    class Meta:
        ordering = ["placed_at", "id"]
        constraints = [models.UniqueConstraint(fields=["session", "key"], name="backtest_order_key_unique")]
        indexes = [models.Index(fields=["session", "status"])]

    def __str__(self) -> str:
        return f"{self.type} {self.side} {self.quantity} {self.instrument_id}"


class BacktestExecution(models.Model):
    class Kind(models.TextChoices):
        ENTRY = "entry"
        EXIT = "exit"
        STOP_LOSS = "stop_loss"
        TAKE_PROFIT = "take_profit"

    session = models.ForeignKey(BacktestSession, on_delete=models.CASCADE, related_name="executions")
    position = models.ForeignKey(BacktestPosition, on_delete=models.CASCADE, related_name="executions")
    order = models.ForeignKey(BacktestOrder, null=True, blank=True, on_delete=models.SET_NULL, related_name="executions")
    key = models.CharField(max_length=64, blank=True, help_text="Client id of a close request (repeats are ignored)")
    kind = models.CharField(max_length=11, choices=Kind.choices)
    side = models.CharField(max_length=4, choices=Side.choices, help_text="Buy or sell, as filled")
    price = models.DecimalField(**PRICE)
    quantity = models.DecimalField(**QTY)
    pnl = models.DecimalField(**MONEY, default=Decimal(0), help_text="Gross P/L realized by this fill (exits)")
    commission = models.DecimalField(**MONEY, default=Decimal(0), help_text="Taken from the balance")
    spread_cost = models.DecimalField(**MONEY, default=Decimal(0), help_text="Already in the price")
    slippage_cost = models.DecimalField(**MONEY, default=Decimal(0), help_text="Already in the price")
    balance_after = models.DecimalField(**MONEY)
    executed_at = models.BigIntegerField()

    class Meta:
        ordering = ["executed_at", "id"]
        indexes = [models.Index(fields=["session", "executed_at"])]
        constraints = [
            models.UniqueConstraint(fields=["session", "key"], condition=~models.Q(key=""), name="backtest_execution_key_unique")
        ]

    def __str__(self) -> str:
        return f"{self.kind} {self.side} {self.quantity} @ {self.price}"
