from decimal import Decimal

from django.conf import settings
from PIL import Image, UnidentifiedImageError
from rest_framework import serializers

from apps.core.ids import CLIENT_ID_RE, new_id
from apps.instruments.models import Instrument

from .models import (
    PRICE,
    QTY,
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

MONEY_FIELD = {"max_digits": 20, "decimal_places": 6}


def _f(x):
    return None if x is None else float(x)


class OwnedSerializer(serializers.ModelSerializer):
    """`id` is the object's key: given by the client (nanoid) or made here. Owner from the request."""

    id = serializers.RegexField(CLIENT_ID_RE, source="key", required=False)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    updatedAt = serializers.DateTimeField(source="updated_at", read_only=True)

    @property
    def owner(self):
        return self.context["request"].user

    def validate_id(self, value):
        if self.instance is not None and value != self.instance.key:
            raise serializers.ValidationError("An id can't be changed.")
        if self.instance is None and self.Meta.model.objects.filter(owner=self.owner, key=value).exists():
            raise serializers.ValidationError("That id is taken.")
        return value

    def create(self, validated):
        validated.setdefault("key", new_id())
        return self.Meta.model.objects.create(owner=self.owner, **validated)

    def owned(self, model, key, label):
        """An object of the same owner by key, for a reference field (None stays None)."""
        if key in (None, ""):
            return None
        obj = model.objects.filter(owner=self.owner, key=key).first()
        if obj is None:
            raise serializers.ValidationError(f"Unknown {label}.")
        return obj


class AccountSerializer(OwnedSerializer):
    initialBalance = serializers.DecimalField(source="initial_balance", **MONEY_FIELD, required=False, allow_null=True)

    class Meta:
        model = TradingAccount
        fields = ["id", "name", "type", "broker", "currency", "initialBalance", "createdAt", "updatedAt"]


class StrategySerializer(OwnedSerializer):
    entryRules = serializers.CharField(source="entry_rules", required=False, allow_blank=True, max_length=20_000)
    exitRules = serializers.CharField(source="exit_rules", required=False, allow_blank=True, max_length=20_000)
    riskRules = serializers.CharField(source="risk_rules", required=False, allow_blank=True, max_length=20_000)
    isActive = serializers.BooleanField(source="is_active", required=False)

    class Meta:
        model = Strategy
        fields = ["id", "name", "description", "entryRules", "exitRules", "riskRules", "timeframes", "instruments", "sessions",
                  "isActive", "createdAt", "updatedAt"]  # fmt: skip

    def validate_name(self, value):
        value = value.strip()
        clash = Strategy.objects.filter(owner=self.owner, name__iexact=value)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if not value or clash.exists():
            raise serializers.ValidationError("Give the strategy a name you haven't used.")
        return value

    def validate(self, attrs):
        for k in ("timeframes", "instruments", "sessions"):
            if k in attrs and (not isinstance(attrs[k], list) or len(attrs[k]) > 100 or not all(isinstance(x, str) for x in attrs[k])):
                raise serializers.ValidationError({k: "A list of names."})
        return attrs


class SetupSerializer(OwnedSerializer):
    strategyId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)

    class Meta:
        model = Setup
        fields = ["id", "name", "description", "category", "strategyId", "createdAt", "updatedAt"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["strategyId"] = instance.strategy.key if instance.strategy_id else None
        return data

    def validate(self, attrs):
        if "strategyId" in attrs:
            attrs["strategy"] = self.owned(Strategy, attrs.pop("strategyId"), "strategy")
        return attrs


class CategorySerializer(serializers.Serializer):
    """Mistake and emotion categories: the defaults plus the user's own."""

    id = serializers.CharField(source="key", read_only=True)
    name = serializers.CharField(max_length=80)
    group = serializers.CharField(max_length=20, required=False, allow_blank=True)
    description = serializers.CharField(max_length=300, required=False, allow_blank=True)
    isDefault = serializers.BooleanField(source="is_default", read_only=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if isinstance(instance, EmotionCategory):
            data.pop("group", None)
        return data


class ExecutionSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    price = serializers.DecimalField(**PRICE, min_value=0)
    quantity = serializers.DecimalField(**QTY, min_value=Decimal("0.00000001"))

    class Meta:
        model = JournalExecution
        fields = ["id", "kind", "price", "quantity", "commission", "fees", "time", "notes"]

    def to_representation(self, instance):
        d = super().to_representation(instance)
        for k in ("price", "quantity", "commission", "fees"):
            d[k] = _f(getattr(instance, k))
        return d


class EmotionSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    intensity = serializers.IntegerField(min_value=1, max_value=5, required=False)

    class Meta:
        model = Emotion
        fields = ["id", "name", "phase", "intensity", "description", "managed"]


class MistakeSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(read_only=True)
    categoryId = serializers.CharField(write_only=True)
    screenshotId = serializers.CharField(write_only=True, required=False, allow_null=True, allow_blank=True)

    class Meta:
        model = Mistake
        fields = ["id", "categoryId", "severity", "description", "lesson", "time", "screenshotId"]

    def to_representation(self, instance):
        d = super().to_representation(instance)
        d["categoryId"] = instance.category.key
        d["category"] = instance.category.name
        d["group"] = instance.category.group
        d["screenshotId"] = instance.screenshot.key if instance.screenshot_id else None
        return d

    def validate(self, attrs):
        user = self.context["request"].user
        if "categoryId" in attrs:
            key = attrs.pop("categoryId")
            cat = (
                MistakeCategory.objects.filter(key=key, owner__in=[user]).first()
                or MistakeCategory.objects.filter(key=key, owner__isnull=True).first()
            )
            if cat is None:
                raise serializers.ValidationError({"categoryId": "Unknown mistake."})
            attrs["category"] = cat
        if "screenshotId" in attrs:
            key = attrs.pop("screenshotId")
            attrs["screenshot"] = Screenshot.objects.filter(owner=user, key=key).first() if key else None
        return attrs


RATING = {"min_value": 1, "max_value": 5, "required": False, "allow_null": True}


class ReviewSerializer(serializers.ModelSerializer):
    setupRating = serializers.IntegerField(source="setup_rating", **RATING)
    entryRating = serializers.IntegerField(source="entry_rating", **RATING)
    riskRating = serializers.IntegerField(source="risk_rating", **RATING)
    managementRating = serializers.IntegerField(source="management_rating", **RATING)
    exitRating = serializers.IntegerField(source="exit_rating", **RATING)
    adherenceRating = serializers.IntegerField(source="adherence_rating", **RATING)
    overallRating = serializers.IntegerField(source="overall_rating", **RATING)
    followedPlan = serializers.BooleanField(source="followed_plan", required=False, allow_null=True)
    takeAgain = serializers.BooleanField(source="take_again", required=False, allow_null=True)
    whatHappened = serializers.CharField(source="what_happened", required=False, allow_blank=True, max_length=20_000)
    whyEntered = serializers.CharField(source="why_entered", required=False, allow_blank=True, max_length=20_000)
    wentWell = serializers.CharField(source="went_well", required=False, allow_blank=True, max_length=20_000)
    wentWrong = serializers.CharField(source="went_wrong", required=False, allow_blank=True, max_length=20_000)
    updatedAt = serializers.DateTimeField(source="updated_at", read_only=True)

    class Meta:
        model = Review
        fields = ["setupRating", "entryRating", "riskRating", "managementRating", "exitRating", "adherenceRating", "overallRating",
                  "followedPlan", "takeAgain", "whatHappened", "whyEntered", "wentWell", "wentWrong", "improvements", "lessons",
                  "updatedAt"]  # fmt: skip

    def to_representation(self, instance):
        d = super().to_representation(instance)
        d["score"] = _f(instance.score)
        return d


class NoteSerializer(OwnedSerializer):
    tradeId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    dailyId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    backtestSessionId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    strategyId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    replayTime = serializers.IntegerField(source="replay_time", required=False, allow_null=True)
    instrumentId = serializers.CharField(source="instrument_id", required=False, allow_blank=True, max_length=64)
    category = serializers.ChoiceField(choices=Note.Category.choices, required=False)

    class Meta:
        model = Note
        fields = ["id", "title", "content", "category", "replayTime", "instrumentId", "tradeId", "dailyId", "backtestSessionId",
                  "strategyId", "createdAt", "updatedAt"]  # fmt: skip

    def to_representation(self, instance):
        d = super().to_representation(instance)
        d["tradeId"] = instance.trade.key if instance.trade_id else None
        d["dailyId"] = instance.daily.key if instance.daily_id else None
        d["backtestSessionId"] = instance.backtest_session.key if instance.backtest_session_id else None
        d["strategyId"] = instance.strategy.key if instance.strategy_id else None
        return d

    def validate_content(self, value):
        if not value.strip():
            raise serializers.ValidationError("Write something.")
        return value

    def validate(self, attrs):
        from apps.backtesting.models import BacktestSession

        if "tradeId" in attrs:
            attrs["trade"] = self.owned(JournalTrade, attrs.pop("tradeId"), "trade")
        if "dailyId" in attrs:
            attrs["daily"] = self.owned(DailyJournal, attrs.pop("dailyId"), "daily journal")
        if "backtestSessionId" in attrs:
            attrs["backtest_session"] = self.owned(BacktestSession, attrs.pop("backtestSessionId"), "backtest session")
        if "strategyId" in attrs:
            attrs["strategy"] = self.owned(Strategy, attrs.pop("strategyId"), "strategy")
        return attrs


ANNOTATION_TYPES = {
    "entry_zone", "stop_zone", "target_zone", "liquidity_sweep", "break_of_structure", "fair_value_gap",
    "support_resistance", "market_structure", "session_high_low", "note",
}  # fmt: skip


class ScreenshotSerializer(OwnedSerializer):
    image = serializers.ImageField(write_only=True, required=False)
    tradeId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    backtestSessionId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    instrumentId = serializers.CharField(source="instrument_id", required=False, allow_blank=True, max_length=64)
    chartTime = serializers.IntegerField(source="chart_time", required=False, allow_null=True)
    chartState = serializers.JSONField(source="chart_state", required=False)
    annotations = serializers.JSONField(required=False)

    class Meta:
        model = Screenshot
        fields = ["id", "image", "stage", "instrumentId", "timeframe", "chartTime", "description", "chartState", "annotations",
                  "tradeId", "backtestSessionId", "width", "height", "createdAt", "updatedAt"]  # fmt: skip
        read_only_fields = ["width", "height"]

    def to_representation(self, instance):
        d = super().to_representation(instance)
        d["tradeId"] = instance.trade.key if instance.trade_id else None
        d["backtestSessionId"] = instance.backtest_session.key if instance.backtest_session_id else None
        d["url"] = f"/api/journal/screenshots/{instance.key}/image"
        return d

    def validate_image(self, image):
        if image.size > settings.JOURNAL_MAX_IMAGE_BYTES:
            raise serializers.ValidationError(f"Images up to {settings.JOURNAL_MAX_IMAGE_BYTES // (1024 * 1024)} MB.")
        try:
            with Image.open(image) as im:
                kind = im.format
                im.verify()
        except (UnidentifiedImageError, OSError) as e:
            raise serializers.ValidationError("That isn't a picture we can read.") from e
        if kind not in ("PNG", "JPEG", "WEBP"):
            raise serializers.ValidationError("PNG, JPEG or WebP only.")
        image.seek(0)
        return image

    def validate_annotations(self, value):
        if not isinstance(value, list) or len(value) > 200:
            raise serializers.ValidationError("A list of up to 200 annotations.")
        out = []
        for a in value:
            if not isinstance(a, dict) or a.get("type") not in ANNOTATION_TYPES:
                raise serializers.ValidationError("Each annotation needs a known type.")
            try:
                box = {k: min(1.0, max(0.0, float(a.get(k, 0)))) for k in ("x", "y", "w", "h")}
            except (TypeError, ValueError) as e:
                raise serializers.ValidationError("Positions are numbers from 0 to 1.") from e
            out.append({
                "id": str(a.get("id") or new_id())[:64], "type": a["type"], **box,
                "color": str(a.get("color") or "")[:40], "label": str(a.get("label") or "")[:200],
            })  # fmt: skip
        return out

    def validate_chartState(self, value):
        if not isinstance(value, dict) or len(str(value)) > 200_000:
            raise serializers.ValidationError("An object up to 200 KB.")
        return value

    def validate(self, attrs):
        from apps.backtesting.models import BacktestSession

        if self.instance is None and "image" not in attrs:
            raise serializers.ValidationError({"image": "Attach the picture."})
        if self.instance is not None:
            attrs.pop("image", None)  # the picture itself doesn't change
        if "tradeId" in attrs:
            attrs["trade"] = self.owned(JournalTrade, attrs.pop("tradeId"), "trade")
        if "backtestSessionId" in attrs:
            attrs["backtest_session"] = self.owned(BacktestSession, attrs.pop("backtestSessionId"), "backtest session")
        return attrs

    def create(self, validated):
        validated.setdefault("key", new_id())
        shot = Screenshot(owner=self.owner, **validated)
        shot.save()
        return shot


class TradeSerializer(OwnedSerializer):
    """List and edit shape of a journal trade. Backtest trades: their trade facts come from the backtest."""

    accountId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    strategyId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    setupId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    instrumentId = serializers.CharField(required=False, allow_null=True, allow_blank=True, write_only=True)
    symbol = serializers.CharField(required=False, max_length=32)
    assetClass = serializers.CharField(source="asset_class", required=False, allow_blank=True)
    tradingSession = serializers.CharField(source="trading_session", required=False, allow_blank=True, max_length=20)
    entryTime = serializers.IntegerField(source="entry_time", required=False, allow_null=True)
    exitTime = serializers.IntegerField(source="exit_time", required=False, allow_null=True)
    entryPrice = serializers.DecimalField(source="entry_price", **PRICE, required=False, allow_null=True, min_value=0)
    exitPrice = serializers.DecimalField(source="exit_price", **PRICE, required=False, allow_null=True, min_value=0)
    quantity = serializers.DecimalField(**QTY, required=False, allow_null=True, min_value=0)
    stopLoss = serializers.DecimalField(source="stop_loss", **PRICE, required=False, allow_null=True, min_value=0)
    takeProfit = serializers.DecimalField(source="take_profit", **PRICE, required=False, allow_null=True, min_value=0)
    riskPercent = serializers.DecimalField(source="risk_percent", max_digits=7, decimal_places=3, required=False, allow_null=True)
    riskAmount = serializers.DecimalField(source="risk_amount", **MONEY_FIELD, required=False, allow_null=True, min_value=0)
    mfe = serializers.DecimalField(**PRICE, required=False, allow_null=True)
    mae = serializers.DecimalField(**PRICE, required=False, allow_null=True)
    grossPnl = serializers.DecimalField(source="gross_pnl", **MONEY_FIELD, required=False, allow_null=True)
    netPnl = serializers.DecimalField(source="net_pnl", **MONEY_FIELD, required=False, allow_null=True)
    commission = serializers.DecimalField(**MONEY_FIELD, required=False, min_value=0)
    swap = serializers.DecimalField(**MONEY_FIELD, required=False)
    otherCosts = serializers.DecimalField(source="other_costs", **MONEY_FIELD, required=False, min_value=0)
    pnlIsManual = serializers.BooleanField(source="pnl_is_manual", required=False)
    marketCondition = serializers.CharField(source="market_condition", required=False, allow_blank=True, max_length=120)
    higherTimeframeBias = serializers.CharField(source="higher_timeframe_bias", required=False, allow_blank=True, max_length=200)
    lowerTimeframeConfirmation = serializers.CharField(
        source="lower_timeframe_confirmation", required=False, allow_blank=True, max_length=200
    )
    entryConfirmation = serializers.CharField(source="entry_confirmation", required=False, allow_blank=True, max_length=200)
    entryReason = serializers.CharField(source="entry_reason", required=False, allow_blank=True, max_length=20_000)
    exitReason = serializers.CharField(source="exit_reason", required=False, allow_blank=True, max_length=20_000)
    externalId = serializers.CharField(source="external_id", required=False, allow_blank=True, max_length=120)

    # Facts that come from the backtest engine for backtest trades.
    BACKTEST_FIXED = {
        "instrument", "symbol", "asset_class", "direction", "status", "entry_time", "exit_time", "entry_price", "exit_price",
        "quantity", "stop_loss", "take_profit", "risk_amount", "gross_pnl", "net_pnl", "commission", "pnl_is_manual",
        "source", "external_id", "account",
    }  # fmt: skip

    class Meta:
        model = JournalTrade
        fields = [
            "id", "accountId", "source", "externalId", "instrumentId", "symbol", "assetClass", "direction", "status",
            "strategyId", "setupId", "tradingSession", "timeframe", "entryTime", "exitTime", "entryPrice", "exitPrice",
            "quantity", "entries", "stopLoss", "takeProfit", "riskPercent", "riskAmount", "mfe", "mae", "grossPnl", "commission",
            "swap", "otherCosts", "netPnl", "currency", "pnlIsManual", "marketCondition", "higherTimeframeBias",
            "lowerTimeframeConfirmation", "entryConfirmation", "confluence", "entryReason", "exitReason", "tags",
            "createdAt", "updatedAt",
        ]  # fmt: skip
        read_only_fields = ["entries"]

    def to_representation(self, t):
        d = super().to_representation(t)
        for k, v in list(d.items()):
            if isinstance(v, str) and k in {
                "entryPrice", "exitPrice", "quantity", "stopLoss", "takeProfit", "riskPercent", "riskAmount", "mfe", "mae",
                "grossPnl", "netPnl", "commission", "swap", "otherCosts",
            }:  # fmt: skip
                d[k] = float(v)
        d["accountId"] = t.account.key if t.account_id else None
        d["strategyId"] = t.strategy.key if t.strategy_id else None
        d["strategy"] = t.strategy.name if t.strategy_id else None
        d["setupId"] = t.setup.key if t.setup_id else None
        d["setup"] = t.setup.name if t.setup_id else None
        d["instrumentId"] = t.instrument_id
        d["rMultiple"] = _f(t.r_multiple)
        d["totalCosts"] = _f(t.total_costs)
        d["spreadCost"] = _f(t.spread_cost)
        d["backtestSessionId"] = t.backtest_session.key if t.backtest_session_id else None
        d["backtestTrade"] = t.backtest_position.number if t.backtest_position_id else None
        try:
            d["rating"] = _f(t.review.score)
        except Review.DoesNotExist:
            d["rating"] = None
        return d

    def validate_direction(self, value):
        if value not in JournalTrade.Direction.values:
            raise serializers.ValidationError("long or short.")
        return value

    def validate_tags(self, value):
        if not isinstance(value, list) or len(value) > 30 or not all(isinstance(x, str) and len(x) <= 40 for x in value):
            raise serializers.ValidationError("Up to 30 short tags.")
        return value

    def validate(self, attrs):
        inst = self.instance
        backtest = inst is not None and inst.source == JournalTrade.Source.BACKTEST
        broker = inst is not None and inst.source != JournalTrade.Source.MANUAL and bool(inst.external_id)
        if backtest or broker:
            fixed = self.BACKTEST_FIXED & set(attrs) | ({"instrument"} if "instrumentId" in attrs else set())
            if fixed:
                where = "a backtest" if backtest else "your broker"
                raise serializers.ValidationError(
                    {"detail": f"This trade comes from {where}: its prices, size and results can't be edited here."}
                )
        if self.instance is None:
            if attrs.get("source", "manual") not in ("manual", "imported", "live"):
                raise serializers.ValidationError({"source": "Backtest trades come from backtesting sessions."})
            if "direction" not in attrs:
                raise serializers.ValidationError({"direction": "long or short."})
        if "accountId" in attrs:
            attrs["account"] = self.owned(TradingAccount, attrs.pop("accountId"), "account")
        if "strategyId" in attrs:
            attrs["strategy"] = self.owned(Strategy, attrs.pop("strategyId"), "strategy")
        if "setupId" in attrs:
            attrs["setup"] = self.owned(Setup, attrs.pop("setupId"), "setup")
        if "instrumentId" in attrs:
            iid = attrs.pop("instrumentId")
            instrument = Instrument.objects.filter(id=iid).first() if iid else None
            if iid and instrument is None:
                raise serializers.ValidationError({"instrumentId": "Unknown symbol."})
            attrs["instrument"] = instrument
            if instrument is not None:
                attrs.setdefault("symbol", instrument.symbol)
                attrs.setdefault("asset_class", instrument.asset_class)
        symbol = attrs.get("symbol", inst.symbol if inst else "")
        if not symbol:
            raise serializers.ValidationError({"symbol": "Which symbol?"})
        status = attrs.get("status", inst.status if inst else JournalTrade.Status.CLOSED)
        pnl_manual = attrs.get("pnl_is_manual", inst.pnl_is_manual if inst else False)
        net = attrs.get("net_pnl", inst.net_pnl if inst else None)
        if pnl_manual and status == JournalTrade.Status.CLOSED and net is None:
            raise serializers.ValidationError({"netPnl": "A closed trade with a typed-in result needs its net P/L."})
        return attrs


class DailySerializer(OwnedSerializer):
    marketOutlook = serializers.CharField(source="market_outlook", required=False, allow_blank=True, max_length=20_000)
    preMarketAnalysis = serializers.CharField(source="pre_market_analysis", required=False, allow_blank=True, max_length=20_000)
    plannedInstruments = serializers.JSONField(source="planned_instruments", required=False)
    plannedSetups = serializers.CharField(source="planned_setups", required=False, allow_blank=True, max_length=20_000)
    maxDailyRisk = serializers.DecimalField(source="max_daily_risk", **MONEY_FIELD, required=False, allow_null=True)
    followedPlan = serializers.BooleanField(source="followed_plan", required=False, allow_null=True)
    respectedRisk = serializers.BooleanField(source="respected_risk", required=False, allow_null=True)
    didWell = serializers.CharField(source="did_well", required=False, allow_blank=True, max_length=20_000)
    improveTomorrow = serializers.CharField(source="improve_tomorrow", required=False, allow_blank=True, max_length=20_000)

    class Meta:
        model = DailyJournal
        fields = ["id", "date", "marketOutlook", "preMarketAnalysis", "objectives", "plannedInstruments", "plannedSetups",
                  "maxDailyRisk", "rules", "observations", "followedPlan", "respectedRisk", "didWell", "mistakes", "emotions",
                  "lessons", "improveTomorrow", "createdAt", "updatedAt"]  # fmt: skip

    def validate_date(self, value):
        clash = DailyJournal.objects.filter(owner=self.owner, date=value)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("There's already a journal for that day.")
        return value

    def to_representation(self, instance):
        d = super().to_representation(instance)
        d["maxDailyRisk"] = _f(instance.max_daily_risk)
        return d


class MarketSessionSerializer(OwnedSerializer):
    startTime = serializers.TimeField(source="start_time", required=False, allow_null=True)
    endTime = serializers.TimeField(source="end_time", required=False, allow_null=True)
    marketConditions = serializers.CharField(source="market_conditions", required=False, allow_blank=True, max_length=20_000)
    tradeIds = serializers.ListField(child=serializers.CharField(), required=False, write_only=True, max_length=500)

    class Meta:
        model = MarketSession
        fields = ["id", "date", "name", "type", "startTime", "endTime", "marketConditions", "notes", "tradeIds", "createdAt", "updatedAt"]

    def to_representation(self, instance):
        d = super().to_representation(instance)
        d["tradeIds"] = [t.key for t in instance.trades.all()]
        return d

    def _trades(self, keys):
        found = list(JournalTrade.objects.filter(owner=self.owner, key__in=keys))
        if len(found) != len(set(keys)):
            raise serializers.ValidationError({"tradeIds": "Unknown trade."})
        return found

    def create(self, validated):
        keys = validated.pop("tradeIds", None)
        s = super().create(validated)
        if keys is not None:
            s.trades.set(self._trades(keys))
        return s

    def update(self, instance, validated):
        keys = validated.pop("tradeIds", None)
        s = super().update(instance, validated)
        if keys is not None:
            s.trades.set(self._trades(keys))
        return s
