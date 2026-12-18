"""
P/L of journal trades recorded by hand (journal spec 4).

From the trade's executions: volume-weighted average entry and exit, gross P/L on the quantity closed
(contract size from the instrument; P/L made in another currency converted to the account currency at
the exit), costs, net P/L. A trade whose P/L was typed in keeps it (`pnl_is_manual`). The R-multiple is
only given when the money at risk is known.
"""

from decimal import Decimal

from apps.backtesting import contracts
from apps.backtesting.engine import last_price

from .models import JournalExecution, JournalTrade

ZERO = Decimal(0)


class PnlError(ValueError):
    pass


def contract_size(trade: JournalTrade) -> Decimal:
    return contracts.contract_for(trade.instrument).size if trade.instrument else Decimal(1)


def usd_rate(trade: JournalTrade, t: int | None) -> tuple[Decimal | None, str]:
    """(account currency per unit of the quote currency, quote currency). None: no rate found."""
    if trade.instrument is None:
        return Decimal(1), trade.currency
    quote = contracts.contract_for(trade.instrument).quote
    if quote in contracts.USD_LIKE:
        return Decimal(1), "USD"
    if t is None:
        return None, quote
    try:
        symbol = trade.instrument.symbol.upper()
        if symbol in (f"USD{quote}", f"{quote}USD"):
            p = last_price(trade.instrument, t)
            if p is None:
                return None, quote
            return (1 / p[0] if symbol.startswith("USD") else p[0]), quote
        found = contracts.find_rate_instrument(quote, trade.instrument.provider)
        if found is None:
            return None, quote
        pair, direct = found
        p = last_price(pair, t)
        if p is None:
            return None, quote
        return (p[0] if direct else 1 / p[0]), quote
    except Exception:  # noqa: BLE001 - no market data: P/L stays in the quote currency
        return None, quote


def recalc(trade: JournalTrade) -> None:
    """Works out prices, status and P/L from the executions (manual and imported trades)."""
    if trade.source == JournalTrade.Source.BACKTEST:
        return  # kept by the backtest sync
    if trade.source != JournalTrade.Source.MANUAL and trade.external_id:
        return  # imported from a broker: its P/L is the broker's
    execs = list(trade.executions.all())
    entries = [e for e in execs if e.kind == JournalExecution.Kind.ENTRY]
    exits = [e for e in execs if e.kind == JournalExecution.Kind.EXIT]
    qty_in = sum((e.quantity for e in entries), ZERO)
    qty_out = sum((e.quantity for e in exits), ZERO)
    if qty_out > qty_in:
        raise PnlError(f"Exits ({qty_out}) are more than entries ({qty_in}).")
    if entries:
        trade.entry_price = sum((e.price * e.quantity for e in entries), ZERO) / qty_in
        trade.entry_time = min(e.time for e in entries)
        trade.quantity = qty_in
        trade.entries = len(entries)
    if exits:
        trade.exit_price = sum((e.price * e.quantity for e in exits), ZERO) / qty_out
        trade.exit_time = max(e.time for e in exits)
    if entries and trade.status != JournalTrade.Status.CANCELLED:
        trade.status = JournalTrade.Status.CLOSED if qty_out >= qty_in else JournalTrade.Status.OPEN

    size = contract_size(trade)
    if trade.stop_loss is not None and trade.entry_price is not None and trade.quantity and not trade.risk_amount:
        rate, _ = usd_rate(trade, trade.entry_time)
        if rate is not None:
            trade.risk_amount = abs(trade.entry_price - trade.stop_loss) * trade.quantity * size * rate

    if trade.pnl_is_manual:
        return
    if not execs:
        return
    trade.commission = sum((e.commission for e in execs), ZERO)
    fees = sum((e.fees for e in execs), ZERO)
    trade.other_costs = fees
    if exits:
        sign = 1 if trade.direction == JournalTrade.Direction.LONG else -1
        diff = (trade.exit_price - trade.entry_price) * sign
        rate, quote = usd_rate(trade, trade.exit_time)
        if rate is None:
            # Can't convert: keep the P/L in the quote currency and say so.
            trade.currency = quote
            rate = Decimal(1)
        else:
            trade.currency = "USD"
        trade.gross_pnl = diff * qty_out * size * rate
        trade.net_pnl = trade.gross_pnl - trade.total_costs if trade.status == JournalTrade.Status.CLOSED else None
    else:
        trade.gross_pnl = None
        trade.net_pnl = None
