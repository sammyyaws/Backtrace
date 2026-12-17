"""
Backtest trades into the journal (backtesting spec 11, journal spec 13.1).

Every backtest position has one JournalTrade (source BACKTEST, external id "<session>:<number>"),
created when it opens and brought up to date after every fill or change. The journal trade holds a
summary; the fills stay in the backtest (they are not copied). Documentation is written on the journal
trade, so the workspace and the journal show the same notes, screenshots, emotions and reviews.
"""

import logging
from datetime import UTC, datetime
from decimal import Decimal

from django.db import transaction

from apps.core.ids import new_id

from .models import JournalTrade, Setup, Strategy, TradingAccount

log = logging.getLogger(__name__)


def trading_session_at(t: int | None) -> str:
    """The FX session a UTC time falls in (London/New York overlap counted on its own)."""
    if t is None:
        return ""
    h = datetime.fromtimestamp(t, UTC).hour
    if 7 <= h < 12:
        return "london"
    if 12 <= h < 16:
        return "overlap"
    if 16 <= h < 21:
        return "new_york"
    return "asian"


def backtest_account(owner) -> TradingAccount:
    account, _ = TradingAccount.objects.get_or_create(
        owner=owner, key="backtest", defaults={"name": "Backtesting", "type": TradingAccount.Type.BACKTEST}
    )
    return account


def _strategy(owner, name: str) -> Strategy | None:
    name = (name or "").strip()
    if not name:
        return None
    found = Strategy.objects.filter(owner=owner, name__iexact=name).first()
    return found or Strategy.objects.create(owner=owner, key=new_id(), name=name[:80])


def _setup(owner, name: str, strategy: Strategy | None) -> Setup | None:
    name = (name or "").strip()
    if not name:
        return None
    found = Setup.objects.filter(owner=owner, name__iexact=name).first()
    return found or Setup.objects.create(owner=owner, key=new_id(), name=name[:80], strategy=strategy)


def excursions(position) -> tuple[Decimal | None, Decimal | None]:
    """Best and worst price move (in price) while the trade was open, from bars that had closed."""
    from apps.marketdata import service as market

    start, end = position.opened_at, position.closed_at
    if end is None or end <= start:
        return None, None
    span = end - start
    tf = next(tf for tf, sec in (("1m", 60), ("15m", 900), ("1H", 3600), ("1D", 86_400)) if span / sec <= 4000 or tf == "1D")
    data = market.get_candles(position.instrument, tf, start=start, end=end, limit=market.max_candles(), staff=True)
    bars = [c for c in data["candles"] if start <= c["time"] < end]
    if not bars:
        return None, None
    hi = Decimal(str(max(c["high"] for c in bars)))
    lo = Decimal(str(min(c["low"] for c in bars)))
    e = position.entry_price
    if position.side == "buy":
        return max(Decimal(0), hi - e), max(Decimal(0), e - lo)
    return max(Decimal(0), e - lo), max(Decimal(0), hi - e)


@transaction.atomic
def sync_position(position) -> JournalTrade:
    session = position.session
    owner = session.owner
    trade = JournalTrade.objects.filter(owner=owner, backtest_position=position).first()
    if trade is None:
        trade = JournalTrade.objects.filter(owner=owner, source="backtest", external_id=f"{session.key}:{position.number}").first()
    created = trade is None
    if created:
        trade = JournalTrade(owner=owner, key=new_id(), source=JournalTrade.Source.BACKTEST)
    strategy = trade.strategy or _strategy(owner, session.strategy)
    executions = list(position.executions.all())
    first_entry = next((e for e in executions if e.kind == "entry"), None)
    symbol = session.symbols.filter(instrument_id=position.instrument_id).first()

    trade.account = trade.account or backtest_account(owner)
    trade.external_id = f"{session.key}:{position.number}"
    trade.backtest_session = session
    trade.backtest_position = position
    trade.instrument = position.instrument
    trade.symbol = position.instrument.symbol
    trade.asset_class = position.instrument.asset_class
    trade.direction = JournalTrade.Direction.LONG if position.side == "buy" else JournalTrade.Direction.SHORT
    trade.status = JournalTrade.Status.CLOSED if position.status == "closed" else JournalTrade.Status.OPEN
    trade.strategy = strategy
    if position.setup:
        trade.setup = _setup(owner, position.setup, strategy)
    trade.trading_session = trade.trading_session or trading_session_at(position.opened_at)
    trade.timeframe = trade.timeframe or (symbol.timeframe if symbol else "")
    trade.entry_time = position.opened_at
    trade.exit_time = position.closed_at
    trade.entry_price = position.entry_price
    trade.exit_price = position.exit_price
    trade.quantity = position.quantity
    trade.entries = sum(1 for e in executions if e.kind == "entry")
    trade.stop_loss = position.initial_stop_loss
    trade.take_profit = position.initial_take_profit
    trade.risk_amount = position.risk_amount
    if position.risk_amount and first_entry is not None:
        balance = first_entry.balance_after + first_entry.commission
        trade.risk_percent = (position.risk_amount / balance * 100) if balance > 0 else None
    trade.gross_pnl = position.gross_pnl
    trade.commission = position.commission
    trade.spread_cost = position.spread_cost + position.slippage_cost
    trade.net_pnl = position.net_pnl if position.status == "closed" else None
    trade.currency = session.currency
    trade.pnl_is_manual = False
    if position.comment and not trade.entry_reason:
        trade.entry_reason = position.comment
    if position.status == "closed" and trade.mfe is None:
        try:
            trade.mfe, trade.mae = excursions(position)
        except Exception:  # noqa: BLE001 - the excursion is a nice-to-have; never block the sync
            log.warning("MFE/MAE for %s failed", trade.external_id, exc_info=True)
    trade.save()
    return trade


def sync_session(session) -> int:
    """Brings every trade of a backtest session into the journal (repeatable: no duplicates)."""
    n = 0
    for p in session.positions.select_related("instrument", "session__owner"):
        sync_position(p)
        n += 1
    return n
