"""
Trading journal (journal spec; also the documentation side of backtesting, spec sections 7-11).

The journal is the one place trade documentation lives. A backtest trade gets a JournalTrade with
source BACKTEST that points at its BacktestPosition and is kept in step by `sync.py`; notes,
screenshots, emotions, mistakes and reviews written in the backtesting workspace are attached to that
journal trade, so nothing is copied and the central journal sees them at once. Deleting a backtest
session keeps its journal trades (the link becomes empty, the summary stays).

    JournalTrade ─┬─ JournalExecution   entries and exits of manual / imported trades
                  ├─ Note, Screenshot   (also: per backtest session, per daily journal, or general)
                  ├─ Emotion, Mistake
                  ├─ Review             one per trade
                  └─ AuditEntry         changes to important fields

Strategy, Setup, MistakeCategory and EmotionCategory are the user's own labels; categories with no
owner are the defaults everyone sees. Times are Unix seconds (UTC) where they are market times.
"""

from decimal import Decimal

from django.conf import settings
from django.db import models

from apps.core.ids import validate_client_id
from apps.core.models import TimestampedModel

PRICE = {"max_digits": 24, "decimal_places": 10}
MONEY = {"max_digits": 20, "decimal_places": 6}
QTY = {"max_digits": 20, "decimal_places": 8}
MAX_TEXT = 20_000


class Owned(TimestampedModel):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    key = models.CharField(max_length=64, validators=[validate_client_id])

    class Meta:
        abstract = True


def _unique_key(name: str):
    return [models.UniqueConstraint(fields=["owner", "key"], name=f"{name}_owner_key_unique")]


class TradingAccount(Owned):
    class Type(models.TextChoices):
        BACKTEST = "backtest"
        DEMO = "demo"
        LIVE = "live"
        MANUAL = "manual"

    name = models.CharField(max_length=80)
    type = models.CharField(max_length=8, choices=Type.choices, default=Type.MANUAL)
    broker = models.CharField(max_length=80, blank=True)
    currency = models.CharField(max_length=3, default="USD")
    initial_balance = models.DecimalField(**MONEY, null=True, blank=True)

    class Meta:
        ordering = ["name"]
        constraints = _unique_key("journal_account")

    def __str__(self) -> str:
        return self.name


class Strategy(Owned):
    name = models.CharField(max_length=80)
    description = models.TextField(blank=True, max_length=MAX_TEXT)
    entry_rules = models.TextField(blank=True, max_length=MAX_TEXT)
    exit_rules = models.TextField(blank=True, max_length=MAX_TEXT)
    risk_rules = models.TextField(blank=True, max_length=MAX_TEXT)
    timeframes = models.JSONField(default=list, blank=True)
    instruments = models.JSONField(default=list, blank=True)
    sessions = models.JSONField(default=list, blank=True, help_text="Trading sessions it is meant for")
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        constraints = _unique_key("journal_strategy")

    def __str__(self) -> str:
        return self.name


class Setup(Owned):
    strategy = models.ForeignKey(Strategy, null=True, blank=True, on_delete=models.SET_NULL, related_name="setups")
    name = models.CharField(max_length=80)
    description = models.TextField(blank=True, max_length=MAX_TEXT)
    category = models.CharField(max_length=40, blank=True)

    class Meta:
        ordering = ["name"]
        constraints = _unique_key("journal_setup")

    def __str__(self) -> str:
        return self.name


class MistakeCategory(TimestampedModel):
    """owner None: a default category everyone sees."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    key = models.CharField(max_length=64)
    name = models.CharField(max_length=80)
    group = models.CharField(max_length=20, blank=True, help_text="entry, risk, management, psychology, strategy")
    description = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["group", "name"]

    def __str__(self) -> str:
        return self.name

    @property
    def is_default(self) -> bool:
        return self.owner_id is None


class EmotionCategory(TimestampedModel):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="+")
    key = models.CharField(max_length=64)
    name = models.CharField(max_length=40)
    description = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name

    @property
    def is_default(self) -> bool:
        return self.owner_id is None


class DailyJournal(Owned):
    date = models.DateField()
    market_outlook = models.TextField(blank=True, max_length=MAX_TEXT)
    pre_market_analysis = models.TextField(blank=True, max_length=MAX_TEXT)
    objectives = models.TextField(blank=True, max_length=MAX_TEXT)
    planned_instruments = models.JSONField(default=list, blank=True)
    planned_setups = models.TextField(blank=True, max_length=MAX_TEXT)
    max_daily_risk = models.DecimalField(**MONEY, null=True, blank=True)
    rules = models.TextField(blank=True, max_length=MAX_TEXT)
    observations = models.TextField(blank=True, max_length=MAX_TEXT)
    # End-of-day review (spec 11.3)
    followed_plan = models.BooleanField(null=True, blank=True)
    respected_risk = models.BooleanField(null=True, blank=True)
    did_well = models.TextField(blank=True, max_length=MAX_TEXT)
    mistakes = models.TextField(blank=True, max_length=MAX_TEXT)
    emotions = models.TextField(blank=True, max_length=MAX_TEXT)
    lessons = models.TextField(blank=True, max_length=MAX_TEXT)
    improve_tomorrow = models.TextField(blank=True, max_length=MAX_TEXT)

    class Meta:
        ordering = ["-date"]
        constraints = [
            *_unique_key("journal_daily"),
            models.UniqueConstraint(fields=["owner", "date"], name="journal_daily_owner_date_unique"),
        ]

    def __str__(self) -> str:
        return str(self.date)


class JournalTrade(Owned):
    class Source(models.TextChoices):
        MANUAL = "manual"
        BACKTEST = "backtest"
        LIVE = "live"
        IMPORTED = "imported"

    class Direction(models.TextChoices):
        LONG = "long"
        SHORT = "short"

    class Status(models.TextChoices):
        PLANNED = "planned"
        OPEN = "open"
        CLOSED = "closed"
        CANCELLED = "cancelled"

    account = models.ForeignKey(TradingAccount, null=True, blank=True, on_delete=models.SET_NULL, related_name="trades")
    source = models.CharField(max_length=8, choices=Source.choices, default=Source.MANUAL)
    external_id = models.CharField(max_length=120, blank=True, help_text="Id at the source (backtest: session:number)")
    backtest_session = models.ForeignKey(
        "backtesting.BacktestSession", null=True, blank=True, on_delete=models.SET_NULL, related_name="journal_trades"
    )
    backtest_position = models.OneToOneField(
        "backtesting.BacktestPosition", null=True, blank=True, on_delete=models.SET_NULL, related_name="journal_trade"
    )

    instrument = models.ForeignKey("instruments.Instrument", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    symbol = models.CharField(max_length=32, help_text="Shown symbol (kept if the instrument goes away)")
    asset_class = models.CharField(max_length=16, blank=True)
    direction = models.CharField(max_length=5, choices=Direction.choices)
    status = models.CharField(max_length=9, choices=Status.choices, default=Status.CLOSED)
    strategy = models.ForeignKey(Strategy, null=True, blank=True, on_delete=models.SET_NULL, related_name="trades")
    setup = models.ForeignKey(Setup, null=True, blank=True, on_delete=models.SET_NULL, related_name="trades")
    trading_session = models.CharField(max_length=20, blank=True, help_text="asian, london, new_york, overlap or custom")
    timeframe = models.CharField(max_length=4, blank=True)

    entry_time = models.BigIntegerField(null=True, blank=True)
    exit_time = models.BigIntegerField(null=True, blank=True)
    entry_price = models.DecimalField(**PRICE, null=True, blank=True, help_text="Average entry")
    exit_price = models.DecimalField(**PRICE, null=True, blank=True, help_text="Average exit")
    quantity = models.DecimalField(**QTY, null=True, blank=True)
    entries = models.PositiveSmallIntegerField(default=0)
    stop_loss = models.DecimalField(**PRICE, null=True, blank=True, help_text="Initial stop-loss")
    take_profit = models.DecimalField(**PRICE, null=True, blank=True, help_text="Initial take-profit")
    risk_percent = models.DecimalField(max_digits=7, decimal_places=3, null=True, blank=True)
    risk_amount = models.DecimalField(**MONEY, null=True, blank=True, help_text="Money at risk at entry")
    mfe = models.DecimalField(**PRICE, null=True, blank=True, help_text="Maximum favourable excursion (price)")
    mae = models.DecimalField(**PRICE, null=True, blank=True, help_text="Maximum adverse excursion (price)")

    gross_pnl = models.DecimalField(**MONEY, null=True, blank=True)
    commission = models.DecimalField(**MONEY, default=Decimal(0))
    spread_cost = models.DecimalField(**MONEY, default=Decimal(0), help_text="Backtest: already in the prices")
    swap = models.DecimalField(**MONEY, default=Decimal(0))
    other_costs = models.DecimalField(**MONEY, default=Decimal(0))
    net_pnl = models.DecimalField(**MONEY, null=True, blank=True)
    currency = models.CharField(max_length=3, default="USD")
    pnl_is_manual = models.BooleanField(default=False, help_text="P/L typed in, not worked out from fills")

    # Setup documentation (backtesting spec 7.4)
    market_condition = models.CharField(max_length=120, blank=True)
    higher_timeframe_bias = models.CharField(max_length=200, blank=True)
    lower_timeframe_confirmation = models.CharField(max_length=200, blank=True)
    entry_confirmation = models.CharField(max_length=200, blank=True)
    confluence = models.TextField(blank=True, max_length=MAX_TEXT)
    entry_reason = models.TextField(blank=True, max_length=MAX_TEXT)
    exit_reason = models.TextField(blank=True, max_length=MAX_TEXT)
    tags = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-entry_time", "-created_at"]
        constraints = [
            *_unique_key("journal_trade"),
            # The same trade can't be imported twice (journal spec 13.4).
            models.UniqueConstraint(
                fields=["owner", "source", "external_id"], condition=~models.Q(external_id=""), name="journal_trade_source_unique"
            ),
        ]
        indexes = [
            models.Index(fields=["owner", "entry_time"]),
            models.Index(fields=["owner", "source"]),
            models.Index(fields=["owner", "status"]),
            models.Index(fields=["owner", "symbol"]),
        ]

    def __str__(self) -> str:
        return f"{self.direction} {self.symbol}"

    @property
    def r_multiple(self) -> Decimal | None:
        """Net P/L / money at risk at entry; none without both (never made up)."""
        if self.net_pnl is None or not self.risk_amount:
            return None
        return self.net_pnl / self.risk_amount

    @property
    def total_costs(self) -> Decimal:
        return self.commission + self.swap + self.other_costs


class JournalExecution(models.Model):
    class Kind(models.TextChoices):
        ENTRY = "entry"
        EXIT = "exit"

    trade = models.ForeignKey(JournalTrade, on_delete=models.CASCADE, related_name="executions")
    kind = models.CharField(max_length=5, choices=Kind.choices)
    price = models.DecimalField(**PRICE)
    quantity = models.DecimalField(**QTY)
    commission = models.DecimalField(**MONEY, default=Decimal(0))
    fees = models.DecimalField(**MONEY, default=Decimal(0))
    time = models.BigIntegerField()
    notes = models.CharField(max_length=500, blank=True)

    class Meta:
        ordering = ["time", "id"]

    def __str__(self) -> str:
        return f"{self.kind} {self.quantity} @ {self.price}"


class Note(Owned):
    class Category(models.TextChoices):
        PRE_TRADE = "pre_trade"
        ENTRY = "entry"
        OBSERVATION = "observation"
        MANAGEMENT = "management"
        EXIT = "exit"
        REVIEW = "review"
        LESSON = "lesson"
        GENERAL = "general"
        # Backtest session notes (backtesting spec 8)
        STRATEGY = "strategy"
        STRUCTURE = "structure"
        LEVELS = "levels"
        STRENGTH = "strength"
        WEAKNESS = "weakness"

    trade = models.ForeignKey(JournalTrade, null=True, blank=True, on_delete=models.CASCADE, related_name="notes")
    daily = models.ForeignKey(DailyJournal, null=True, blank=True, on_delete=models.CASCADE, related_name="notes")
    backtest_session = models.ForeignKey(
        "backtesting.BacktestSession", null=True, blank=True, on_delete=models.CASCADE, related_name="notes"
    )
    title = models.CharField(max_length=160, blank=True)
    content = models.TextField(max_length=MAX_TEXT, help_text="Markdown")
    category = models.CharField(max_length=20, default=Category.GENERAL)
    replay_time = models.BigIntegerField(null=True, blank=True, help_text="Market time it refers to (backtest replay)")
    instrument_id = models.CharField(max_length=64, blank=True)
    strategy = models.ForeignKey(Strategy, null=True, blank=True, on_delete=models.SET_NULL, related_name="notes")

    class Meta:
        ordering = ["-created_at"]
        constraints = _unique_key("journal_note")
        indexes = [models.Index(fields=["owner", "created_at"])]

    def __str__(self) -> str:
        return self.title or self.content[:40]


def screenshot_path(instance, filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "png"
    return f"journal/{instance.owner_id}/{instance.key}.{ext}"


class Screenshot(Owned):
    class Stage(models.TextChoices):
        BEFORE = "before"
        ENTRY = "entry"
        DURING = "during"
        EXIT = "exit"
        REVIEW = "review"
        GENERAL = "general"

    trade = models.ForeignKey(JournalTrade, null=True, blank=True, on_delete=models.SET_NULL, related_name="screenshots")
    backtest_session = models.ForeignKey(
        "backtesting.BacktestSession", null=True, blank=True, on_delete=models.SET_NULL, related_name="screenshots"
    )
    image = models.ImageField(upload_to=screenshot_path, width_field="width", height_field="height")
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    stage = models.CharField(max_length=8, choices=Stage.choices, default=Stage.GENERAL)
    instrument_id = models.CharField(max_length=64, blank=True)
    timeframe = models.CharField(max_length=4, blank=True)
    chart_time = models.BigIntegerField(null=True, blank=True, help_text="Market time shown (backtest: the replay clock)")
    description = models.CharField(max_length=500, blank=True)
    chart_state = models.JSONField(default=dict, blank=True)
    annotations = models.JSONField(default=list, blank=True, help_text="[{id, type, x, y, w, h, color, label}] in 0-1 of the image")

    class Meta:
        ordering = ["created_at"]
        constraints = _unique_key("journal_screenshot")

    def __str__(self) -> str:
        return self.description or self.key


class Emotion(models.Model):
    class Phase(models.TextChoices):
        BEFORE = "before"
        DURING = "during"
        AFTER = "after"

    trade = models.ForeignKey(JournalTrade, on_delete=models.CASCADE, related_name="emotions")
    name = models.CharField(max_length=40)
    phase = models.CharField(max_length=6, choices=Phase.choices)
    intensity = models.PositiveSmallIntegerField(default=3)
    description = models.TextField(blank=True, max_length=MAX_TEXT, help_text="Why, what triggered it, how it changed the decision")
    managed = models.BooleanField(null=True, blank=True, help_text="Handled it well?")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["phase", "created_at"]

    def __str__(self) -> str:
        return f"{self.name} ({self.phase})"


class Mistake(models.Model):
    class Severity(models.TextChoices):
        MINOR = "minor"
        MODERATE = "moderate"
        MAJOR = "major"
        CRITICAL = "critical"

    trade = models.ForeignKey(JournalTrade, on_delete=models.CASCADE, related_name="mistakes")
    category = models.ForeignKey(MistakeCategory, on_delete=models.PROTECT, related_name="+")
    severity = models.CharField(max_length=8, choices=Severity.choices, default=Severity.MODERATE)
    description = models.TextField(blank=True, max_length=MAX_TEXT)
    lesson = models.TextField(blank=True, max_length=MAX_TEXT)
    time = models.BigIntegerField(null=True, blank=True)
    screenshot = models.ForeignKey(Screenshot, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.category_id} ({self.severity})"


class Review(TimestampedModel):
    """Execution quality (never worked out from P/L) and the post-trade questions."""

    trade = models.OneToOneField(JournalTrade, on_delete=models.CASCADE, related_name="review")
    setup_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    entry_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    risk_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    management_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    exit_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    adherence_rating = models.PositiveSmallIntegerField(null=True, blank=True)
    overall_rating = models.PositiveSmallIntegerField(null=True, blank=True, help_text="The trader's own overall score")
    followed_plan = models.BooleanField(null=True, blank=True)
    take_again = models.BooleanField(null=True, blank=True)
    what_happened = models.TextField(blank=True, max_length=MAX_TEXT)
    why_entered = models.TextField(blank=True, max_length=MAX_TEXT)
    went_well = models.TextField(blank=True, max_length=MAX_TEXT)
    went_wrong = models.TextField(blank=True, max_length=MAX_TEXT)
    improvements = models.TextField(blank=True, max_length=MAX_TEXT)
    lessons = models.TextField(blank=True, max_length=MAX_TEXT)

    def __str__(self) -> str:
        return f"review {self.trade_id}"

    PARTS = ("setup_rating", "entry_rating", "risk_rating", "management_rating", "exit_rating", "adherence_rating")

    @property
    def score(self) -> Decimal | None:
        """The trader's overall rating, else the average of the part ratings."""
        if self.overall_rating:
            return Decimal(self.overall_rating)
        parts = [getattr(self, p) for p in self.PARTS if getattr(self, p)]
        return Decimal(sum(parts)) / len(parts) if parts else None


class MarketSession(Owned):
    """Trades grouped by trading session (journal spec 11.2). Not a backtesting replay session."""

    class Type(models.TextChoices):
        ASIAN = "asian"
        LONDON = "london"
        NEW_YORK = "new_york"
        OVERLAP = "overlap"
        CUSTOM = "custom"

    date = models.DateField()
    name = models.CharField(max_length=80)
    type = models.CharField(max_length=8, choices=Type.choices, default=Type.CUSTOM)
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    market_conditions = models.TextField(blank=True, max_length=MAX_TEXT)
    notes = models.TextField(blank=True, max_length=MAX_TEXT)
    trades = models.ManyToManyField(JournalTrade, blank=True, related_name="market_sessions")

    class Meta:
        ordering = ["-date", "start_time"]
        constraints = _unique_key("journal_market_session")

    def __str__(self) -> str:
        return f"{self.name} {self.date}"


class AuditEntry(models.Model):
    trade = models.ForeignKey(JournalTrade, on_delete=models.CASCADE, related_name="audit")
    at = models.DateTimeField(auto_now_add=True)
    changes = models.JSONField(help_text="{field: [before, after]}")
    by_sync = models.BooleanField(default=False, help_text="Made by the backtest sync, not by hand")

    class Meta:
        ordering = ["-at"]

    def __str__(self) -> str:
        return f"{self.trade_id} {self.at}"
