"""
Simulated execution for backtesting sessions.

Everything is worked out from stored 1-minute candles that had closed by the time in question, so no
fill, stop-loss or pending order can use a price from after the session clock:

* Market orders fill at the price at `processed_until` (the close of the last 1m bar that had closed).
* Moving the clock forward (`advance`) walks the 1m bars in between, oldest first, across all symbols
  with open positions or pending orders, and fills what those bars trigger.

Candles are bid prices. Ask = bid + spread. Buys fill at the ask, sells at the bid; long stops and
targets trigger on the bid, short ones on the ask. A bar that gaps through a level fills at the bar's
open, not at the level. When a bar reaches both a position's stop-loss and its take-profit, the
stop-loss is taken (we can't know which came first inside the bar). Slippage (in ticks) goes against
the trader on market fills, stop orders and stop-losses; limits and take-profits fill at their price.

All changes to a session run inside one transaction with the session row locked, so two requests (two
tabs, a retried request) can't fill the same order twice.
"""

import time as _time
from dataclasses import dataclass, field
from decimal import Decimal

from django.db import transaction
from django.db.models import Max

from apps.instruments.models import Instrument
from apps.marketdata import service as market

from . import contracts
from .models import MAX_OPEN, BacktestExecution, BacktestOrder, BacktestPosition, BacktestSession, Side

MINUTE = 60
ZERO = Decimal(0)
# One advance walks at most this much history per symbol before saving (longer jumps are split).
CHUNK_SECONDS = 3 * 86_400
MAX_ADVANCE_SECONDS = 400 * 86_400
PRICE_LOOKBACK = 4 * 86_400  # the price "now" is the last close within this (covers weekends)


class TradingError(Exception):
    """A request the engine refuses (shown to the trader as is)."""


class DataNotReady(TradingError):
    """Some history in the range is still being downloaded."""


# ---------------------------------------------------------------- market data


@dataclass(frozen=True)
class Bar:
    time: int
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal


def _d(x) -> Decimal:
    return Decimal(str(x))


def minute_bars(instrument: Instrument, start: int, end: int) -> list[Bar]:
    """Closed 1m bars with start <= open time and open time + 60 <= end, oldest first."""
    out: list[Bar] = []
    limit = market.max_candles()
    a = start
    while a + MINUTE <= end:
        b = min(end - MINUTE, a + (limit - 1) * MINUTE)
        data = market.get_candles(instrument, "1m", start=a, end=b, limit=limit, staff=True)
        if data.get("partial"):
            raise DataNotReady(f"History for {instrument.symbol} is still loading. Try again in a moment.")
        out.extend(
            Bar(c["time"], _d(c["open"]), _d(c["high"]), _d(c["low"]), _d(c["close"])) for c in data["candles"] if a <= c["time"] <= b
        )
        a = b + MINUTE
    return out


def last_price(instrument: Instrument, t: int) -> tuple[Decimal, int] | None:
    """The bid at time t: the close of the last 1m bar that had closed by then (and its open time)."""
    for lookback in (3 * 3600, PRICE_LOOKBACK):
        data = market.get_candles(instrument, "1m", start=t - lookback, end=t - MINUTE, limit=market.max_candles(), staff=True)
        bars = [c for c in data["candles"] if c["time"] + MINUTE <= t]
        if bars:
            return _d(bars[-1]["close"]), bars[-1]["time"]
    return None


# ---------------------------------------------------------------- the engine


@dataclass
class Event:
    kind: str  # filled, stop_loss, take_profit, rejected
    position: int | None
    order: str | None
    symbol: str
    instrument_id: str
    price: Decimal
    quantity: Decimal
    time: int

    def as_dict(self) -> dict:
        return {
            "kind": self.kind,
            "trade": self.position,
            "order": self.order,
            "symbol": self.symbol,
            "instrumentId": self.instrument_id,
            "price": float(self.price),
            "quantity": float(self.quantity),
            "time": self.time,
        }


@dataclass
class Engine:
    """Works on one locked session. Use `Engine.locked(session_id)` inside a transaction."""

    session: BacktestSession
    events: list[Event] = field(default_factory=list)
    touched: dict[int, BacktestPosition] = field(default_factory=dict)
    _symbols: dict[str, object] = field(default_factory=dict)
    _prices: dict[tuple[str, int], tuple[Decimal, int] | None] = field(default_factory=dict)
    _rates: dict[tuple[str, int], Decimal] = field(default_factory=dict)

    @classmethod
    def locked(cls, session_pk: int) -> "Engine":
        session = BacktestSession.objects.select_for_update().get(pk=session_pk)
        return cls(session)

    def __post_init__(self):
        self._symbols = {s.instrument_id: s for s in self.session.symbols.select_related("instrument")}

    # ------------------------------------------------------------ helpers

    @property
    def now(self) -> int:
        return self.session.processed_until

    def instrument(self, instrument_id: str) -> Instrument:
        s = self._symbols.get(instrument_id)
        if s is None:
            raise TradingError("That symbol isn't in this session.")
        return s.instrument

    def contract(self, instrument: Instrument) -> contracts.Contract:
        return contracts.contract_for(instrument)

    def bid_at(self, instrument: Instrument, t: int) -> Decimal:
        key = (instrument.id, t)
        if key not in self._prices:
            self._prices[key] = last_price(instrument, t)
        hit = self._prices[key]
        if hit is None:
            raise TradingError(f"No price for {instrument.symbol} at this time (no data from its source yet).")
        return hit[0]

    def spread(self, instrument: Instrument, price: Decimal) -> Decimal:
        override = self._symbols[instrument.id].spread if instrument.id in self._symbols else None
        return contracts.spread_for(self.contract(instrument), price, override, instrument.tick_size)

    def slip(self, instrument: Instrument) -> Decimal:
        return instrument.tick_size * self.session.slippage_ticks

    def usd_rate(self, instrument: Instrument, t: int) -> Decimal:
        """Account currency per unit of the instrument's quote currency, at time t."""
        quote = self.contract(instrument).quote
        if quote in contracts.USD_LIKE:
            return Decimal(1)
        key = (quote, t)
        if key not in self._rates:
            symbol = instrument.symbol.upper()
            if symbol == f"USD{quote}":
                rate = 1 / self.bid_at(instrument, t)
            elif symbol == f"{quote}USD":
                rate = self.bid_at(instrument, t)
            else:
                found = contracts.find_rate_instrument(quote, instrument.provider)
                if found is None:
                    raise TradingError(
                        f"Can't convert {quote} to USD (no {quote}USD or USD{quote} price), so {instrument.symbol} can't be traded yet."
                    )
                pair, direct = found
                p = last_price(pair, t)
                if p is None:
                    raise TradingError(f"No {pair.symbol} price at this time to convert {quote} to USD.")
                rate = p[0] if direct else 1 / p[0]
            self._rates[key] = rate
        return self._rates[key]

    def money(self, instrument: Instrument, price_diff: Decimal, quantity: Decimal, t: int) -> Decimal:
        """A price difference on `quantity` lots, in USD."""
        return price_diff * quantity * self.contract(instrument).size * self.usd_rate(instrument, t)

    def _check_quantity(self, instrument: Instrument, quantity: Decimal) -> Decimal:
        c = self.contract(instrument)
        q = contracts.round_lots(quantity, c)
        if q < c.min_lot or q != quantity:
            raise TradingError(f"Size must be at least {c.min_lot} lots, in steps of {c.lot_step}.")
        return q

    def _check_writable(self):
        if self.session.read_only:
            raise TradingError("This session is completed. Reopen it to trade.")

    # ------------------------------------------------------------ account

    def open_positions(self) -> list[BacktestPosition]:
        return list(self.session.positions.filter(status=BacktestPosition.Status.OPEN).select_related("instrument"))

    def unrealized(self, p: BacktestPosition, t: int | None = None) -> Decimal:
        t = self.now if t is None else t
        bid = self.bid_at(p.instrument, t)
        if p.side == Side.BUY:
            return self.money(p.instrument, bid - p.entry_price, p.remaining, t)
        ask = bid + self.spread(p.instrument, bid)
        return self.money(p.instrument, p.entry_price - ask, p.remaining, t)

    def margin(self, instrument: Instrument, price: Decimal, quantity: Decimal, t: int) -> Decimal:
        notional = price * quantity * self.contract(instrument).size * self.usd_rate(instrument, t)
        return notional / max(1, self.session.leverage)

    def account(self) -> dict:
        positions = self.open_positions()
        unrealized = sum((self.unrealized(p) for p in positions), ZERO)
        used = sum((self.margin(p.instrument, p.entry_price, p.remaining, self.now) for p in positions), ZERO)
        open_risk = ZERO
        for p in positions:
            if p.stop_loss is not None:
                diff = (p.entry_price - p.stop_loss) if p.side == Side.BUY else (p.stop_loss - p.entry_price)
                open_risk += max(ZERO, self.money(p.instrument, diff, p.remaining, self.now))
        equity = self.session.balance + unrealized
        return {
            "balance": self.session.balance,
            "equity": equity,
            "unrealized": unrealized,
            "marginUsed": used,
            "freeMargin": equity - used,
            "openRisk": open_risk,
            "time": self.now,
        }

    # ------------------------------------------------------------ fills

    def _next_number(self) -> int:
        top = self.session.positions.aggregate(n=Max("number"))["n"] or 0
        return top + 1

    def _fill_entry(
        self,
        order: BacktestOrder | None,
        instrument: Instrument,
        side: str,
        quantity: Decimal,
        price: Decimal,
        bid: Decimal,
        slippage: Decimal,
        t: int,
        *,
        stop_loss=None,
        take_profit=None,
        add_to=None,
        comment="",
        setup="",
    ) -> BacktestPosition:
        """Opens a position (or adds to one) at `price` (spread and slippage already applied)."""
        # The spread is paid once per round trip: by a buy when it opens, by a sell when it closes.
        spread = self.spread(instrument, bid)
        commission = self.session.commission_per_lot * quantity
        spread_cost = self.money(instrument, spread, quantity, t) if side == Side.BUY else ZERO
        slippage_cost = self.money(instrument, slippage, quantity, t)

        # Margin: everything open (at entry prices) plus this, against equity.
        acct = self.account()
        needed = self.margin(instrument, price, quantity, t)
        if needed > acct["freeMargin"] - commission:
            free = max(ZERO, acct["freeMargin"])
            raise TradingError(f"Not enough free margin: this needs ${needed:,.2f} at 1:{self.session.leverage}, ${free:,.2f} is free.")

        if add_to is not None:
            p = add_to
            total = p.remaining + quantity
            p.entry_price = (p.entry_price * p.remaining + price * quantity) / total
            p.quantity += quantity
            p.remaining = total
        else:
            p = BacktestPosition(
                session=self.session,
                number=self._next_number(),
                instrument=instrument,
                side=side,
                entry_price=price,
                quantity=quantity,
                remaining=quantity,
                stop_loss=stop_loss,
                take_profit=take_profit,
                initial_stop_loss=stop_loss,
                initial_take_profit=take_profit,
                opened_at=t,
                comment=comment,
                setup=setup,
            )
        p.commission += commission
        p.spread_cost += spread_cost
        p.slippage_cost += slippage_cost
        if p.stop_loss is not None:
            diff = (p.entry_price - p.stop_loss) if side == Side.BUY else (p.stop_loss - p.entry_price)
            risk = self.money(instrument, max(ZERO, diff), p.remaining, t)
            # The initial risk is kept once set: later adds only raise it.
            p.risk_amount = risk if p.risk_amount is None else max(p.risk_amount, risk)
        p.save()
        self.touched[p.pk] = p

        self.session.balance -= commission
        BacktestExecution.objects.create(
            session=self.session,
            position=p,
            order=order,
            kind=BacktestExecution.Kind.ENTRY,
            side=side,
            price=price,
            quantity=quantity,
            commission=commission,
            spread_cost=spread_cost,
            slippage_cost=slippage_cost,
            balance_after=self.session.balance,
            executed_at=t,
        )
        if order is not None:
            order.status = BacktestOrder.Status.FILLED
            order.filled_at = t
            order.position = p
            order.price = order.price if order.type != BacktestOrder.Type.MARKET else price
            order.save()
        self.events.append(Event("filled", p.number, order.key if order else None, instrument.symbol, instrument.id, price, quantity, t))
        return p

    def _fill_exit(
        self, p: BacktestPosition, quantity: Decimal, price: Decimal, bid: Decimal, slippage: Decimal, t: int, kind: str, key: str = ""
    ) -> BacktestExecution:
        """Closes `quantity` lots of `p` at `price` (spread and slippage already applied)."""
        instrument = p.instrument
        side = Side.SELL if p.side == Side.BUY else Side.BUY
        diff = (price - p.entry_price) if p.side == Side.BUY else (p.entry_price - price)
        pnl = self.money(instrument, diff, quantity, t)
        commission = self.session.commission_per_lot * quantity
        spread_cost = self.money(instrument, self.spread(instrument, bid), quantity, t) if p.side == Side.SELL else ZERO
        slippage_cost = self.money(instrument, slippage, quantity, t)

        exited = p.quantity - p.remaining
        p.exit_price = price if p.exit_price is None else (p.exit_price * exited + price * quantity) / (exited + quantity)
        p.remaining -= quantity
        p.gross_pnl += pnl
        p.commission += commission
        p.spread_cost += spread_cost
        p.slippage_cost += slippage_cost
        if p.remaining <= 0:
            p.remaining = ZERO
            p.status = BacktestPosition.Status.CLOSED
            p.closed_at = t
            # Pending adds to a closed position have nothing to add to.
            for o in BacktestOrder.objects.filter(add_to=p, status=BacktestOrder.Status.PENDING):
                o.status, o.cancelled_at, o.reject_reason = BacktestOrder.Status.CANCELLED, t, "The trade was closed."
                o.save()
        p.save()
        self.touched[p.pk] = p

        self.session.balance += pnl - commission
        ex = BacktestExecution.objects.create(
            session=self.session,
            position=p,
            kind=kind,
            key=key,
            side=side,
            price=price,
            quantity=quantity,
            pnl=pnl,
            commission=commission,
            spread_cost=spread_cost,
            slippage_cost=slippage_cost,
            balance_after=self.session.balance,
            executed_at=t,
        )
        if kind != BacktestExecution.Kind.EXIT:
            self.events.append(Event(kind, p.number, None, instrument.symbol, instrument.id, price, quantity, t))
        return ex

    # ------------------------------------------------------------ validation of levels

    def _check_levels(self, side: str, ref: Decimal, stop_loss, take_profit):
        """Stop-loss and take-profit on the right side of `ref` (the entry, or the current price)."""
        if side == Side.BUY:
            if stop_loss is not None and stop_loss >= ref:
                raise TradingError("A buy's stop-loss must be below the price.")
            if take_profit is not None and take_profit <= ref:
                raise TradingError("A buy's take-profit must be above the price.")
        else:
            if stop_loss is not None and stop_loss <= ref:
                raise TradingError("A sell's stop-loss must be above the price.")
            if take_profit is not None and take_profit >= ref:
                raise TradingError("A sell's take-profit must be below the price.")

    # ------------------------------------------------------------ requests

    def place(
        self,
        *,
        key: str,
        instrument_id: str,
        type: str,
        side: str,
        quantity: Decimal,
        price=None,
        stop_loss=None,
        take_profit=None,
        add_to: int | None = None,
        comment="",
        setup="",
    ) -> BacktestOrder:
        self._check_writable()
        existing = self.session.orders.filter(key=key).first()
        if existing is not None:
            return existing  # a repeated request: nothing new happens
        instrument = self.instrument(instrument_id)
        quantity = self._check_quantity(instrument, quantity)
        open_count = self.session.positions.filter(status="open").count() + self.session.orders.filter(status="pending").count()
        if open_count >= MAX_OPEN:
            raise TradingError(f"Up to {MAX_OPEN} open trades and pending orders per session.")

        target = None
        if add_to is not None:
            target = self.session.positions.filter(number=add_to, status=BacktestPosition.Status.OPEN).first()
            if target is None or target.instrument_id != instrument.id or target.side != side:
                raise TradingError("You can only add to an open trade on the same symbol and side.")
            stop_loss = take_profit = None  # the trade keeps its own levels

        t = self.now
        bid = self.bid_at(instrument, t)
        ask = bid + self.spread(instrument, bid)
        order = BacktestOrder(
            session=self.session,
            key=key,
            instrument=instrument,
            type=type,
            side=side,
            quantity=quantity,
            price=price,
            stop_loss=stop_loss,
            take_profit=take_profit,
            placed_at=t,
            add_to=target,
            comment=comment,
            setup=setup,
        )
        if type == BacktestOrder.Type.MARKET:
            slippage = self.slip(instrument)
            fill = ask + slippage if side == Side.BUY else bid - slippage
            self._check_levels(side, fill, stop_loss, take_profit)
            order.price = None
            order.save()
            self._fill_entry(
                order,
                instrument,
                side,
                quantity,
                fill,
                bid,
                slippage,
                t,
                stop_loss=stop_loss,
                take_profit=take_profit,
                add_to=target,
                comment=comment,
                setup=setup,
            )
            return order

        if price is None or price <= 0:
            raise TradingError("Set the order's price.")
        market_side = ask if side == Side.BUY else bid
        if type == BacktestOrder.Type.LIMIT and (
            (side == Side.BUY and price >= market_side) or (side == Side.SELL and price <= market_side)
        ):
            raise TradingError("A buy limit goes below the price and a sell limit above it.")
        if type == BacktestOrder.Type.STOP and (
            (side == Side.BUY and price <= market_side) or (side == Side.SELL and price >= market_side)
        ):
            raise TradingError("A buy stop goes above the price and a sell stop below it.")
        self._check_levels(side, price, stop_loss, take_profit)
        order.save()
        return order

    def modify_order(self, order: BacktestOrder, changes: dict) -> BacktestOrder:
        self._check_writable()
        if order.status != BacktestOrder.Status.PENDING:
            raise TradingError("Only pending orders can be changed.")
        for f in ("price", "stop_loss", "take_profit", "quantity"):
            if f in changes:
                setattr(order, f, changes[f])
        order.quantity = self._check_quantity(order.instrument, order.quantity)
        bid = self.bid_at(order.instrument, self.now)
        market_side = bid + self.spread(order.instrument, bid) if order.side == Side.BUY else bid
        limit_ok = (order.price < market_side) if order.side == Side.BUY else (order.price > market_side)
        if (order.type == BacktestOrder.Type.LIMIT) != limit_ok:
            raise TradingError("That price would fill at once: use a market order, or the other order type.")
        self._check_levels(order.side, order.price, order.stop_loss, order.take_profit)
        order.save()
        return order

    def cancel_order(self, order: BacktestOrder) -> BacktestOrder:
        self._check_writable()
        if order.status == BacktestOrder.Status.PENDING:
            order.status, order.cancelled_at = BacktestOrder.Status.CANCELLED, self.now
            order.save()
        return order

    def modify_position(self, p: BacktestPosition, changes: dict) -> BacktestPosition:
        self._check_writable()
        if p.status != BacktestPosition.Status.OPEN:
            raise TradingError("This trade is closed.")
        sl = changes.get("stop_loss", p.stop_loss)
        tp = changes.get("take_profit", p.take_profit)
        bid = self.bid_at(p.instrument, self.now)
        ref = bid if p.side == Side.BUY else bid + self.spread(p.instrument, bid)
        self._check_levels(p.side, ref, sl, tp)
        p.stop_loss, p.take_profit = sl, tp
        if p.initial_stop_loss is None and sl is not None:
            p.initial_stop_loss = sl
            diff = (p.entry_price - sl) if p.side == Side.BUY else (sl - p.entry_price)
            p.risk_amount = self.money(p.instrument, max(ZERO, diff), p.remaining, self.now)
        if p.initial_take_profit is None and tp is not None:
            p.initial_take_profit = tp
        if "comment" in changes:
            p.comment = changes["comment"]
        if "setup" in changes:
            p.setup = changes["setup"]
        p.save()
        self.touched[p.pk] = p
        return p

    def close(self, p: BacktestPosition, quantity: Decimal | None, key: str = "") -> BacktestPosition:
        self._check_writable()
        if key and self.session.executions.filter(key=key).exists():
            return p  # a repeated request
        if p.status != BacktestPosition.Status.OPEN:
            raise TradingError("This trade is already closed.")
        quantity = p.remaining if quantity is None else self._check_quantity(p.instrument, quantity)
        if quantity > p.remaining:
            raise TradingError(f"Only {p.remaining} lots are open.")
        t = self.now
        bid = self.bid_at(p.instrument, t)
        slippage = self.slip(p.instrument)
        price = bid - slippage if p.side == Side.BUY else bid + self.spread(p.instrument, bid) + slippage
        self._fill_exit(p, quantity, price, bid, slippage, t, BacktestExecution.Kind.EXIT, key)
        return p

    def close_all(self) -> None:
        for p in self.open_positions():
            self.close(p, None)

    # ------------------------------------------------------------ the clock

    def advance(self, to: int) -> None:
        """Run the engine from processed_until to `to`, then show `to`."""
        s = self.session
        self._check_writable()
        limit = int(_time.time())
        if s.end_time is not None:
            limit = min(limit, s.end_time)
        to = min(int(to), limit)
        if to < s.processed_until:
            raise TradingError("You're looking back in this session. Go back to the latest point to trade.")
        if to - s.processed_until > MAX_ADVANCE_SECONDS:
            raise TradingError("That's too far to jump at once while trades are open.")
        while s.processed_until < to:
            b = min(to, s.processed_until + CHUNK_SECONDS)
            self._walk(s.processed_until, b)
            s.processed_until = b
        s.current_time = to
        if s.status in (BacktestSession.Status.DRAFT, BacktestSession.Status.PAUSED):
            s.status = BacktestSession.Status.IN_PROGRESS

    def _walk(self, a: int, b: int) -> None:
        pending = list(self.session.orders.filter(status=BacktestOrder.Status.PENDING).select_related("instrument", "add_to"))
        positions = self.open_positions()
        ids = {o.instrument_id for o in pending} | {p.instrument_id for p in positions}
        if not ids:
            return
        stream: list[tuple[int, str, Bar]] = []
        for iid in ids:
            instrument = self.instrument(iid)
            stream.extend((bar.time, iid, bar) for bar in minute_bars(instrument, a, b))
        stream.sort(key=lambda x: (x[0], x[1]))

        by_symbol_orders: dict[str, list[BacktestOrder]] = {}
        for o in pending:
            by_symbol_orders.setdefault(o.instrument_id, []).append(o)
        by_symbol_positions: dict[str, list[BacktestPosition]] = {}
        for p in positions:
            by_symbol_positions.setdefault(p.instrument_id, []).append(p)

        for t, iid, bar in stream:
            instrument = self.instrument(iid)
            spread = self.spread(instrument, bar.open)
            slippage = self.slip(instrument)
            when = t + MINUTE  # fills are dated at the bar's close: that's when the trader would know
            opened_now: set[int] = set()

            # 1. Pending orders that this bar reaches.
            for o in list(by_symbol_orders.get(iid, [])):
                fill = self._trigger(o, bar, spread, slippage)
                if fill is None:
                    continue
                by_symbol_orders[iid].remove(o)
                try:
                    self.session.processed_until = when  # prices and margin as of this bar
                    p = self._fill_entry(
                        o,
                        instrument,
                        o.side,
                        o.quantity,
                        fill,
                        bar.open,
                        slippage if o.type == "stop" else ZERO,
                        when,
                        stop_loss=o.stop_loss,
                        take_profit=o.take_profit,
                        add_to=o.add_to,
                        comment=o.comment,
                        setup=o.setup,
                    )
                except TradingError as e:
                    o.status, o.reject_reason, o.cancelled_at = BacktestOrder.Status.REJECTED, str(e)[:200], when
                    o.save()
                    self.events.append(Event("rejected", None, o.key, instrument.symbol, instrument.id, fill, o.quantity, when))
                    continue
                if p not in by_symbol_positions.setdefault(iid, []):
                    by_symbol_positions[iid].append(p)
                opened_now.add(p.pk)

            # 2. Stop-losses and take-profits.
            for p in list(by_symbol_positions.get(iid, [])):
                hit = self._exit_level(p, bar, spread, slippage, take_profit=p.pk not in opened_now)
                if hit is None:
                    continue
                kind, price, slip = hit
                self.session.processed_until = when
                self._fill_exit(p, p.remaining, price, bar.open, slip, when, kind)
                by_symbol_positions[iid].remove(p)

    @staticmethod
    def _trigger(o: BacktestOrder, bar: Bar, spread: Decimal, slippage: Decimal) -> Decimal | None:
        """The fill price if this bar reaches the pending order, else None."""
        price = o.price
        if o.side == Side.BUY:  # buys trade at the ask
            a_open, a_high, a_low = bar.open + spread, bar.high + spread, bar.low + spread
            if o.type == BacktestOrder.Type.LIMIT and a_low <= price:
                return min(price, a_open)
            if o.type == BacktestOrder.Type.STOP and a_high >= price:
                return max(price, a_open) + slippage
        else:
            if o.type == BacktestOrder.Type.LIMIT and bar.high >= price:
                return max(price, bar.open)
            if o.type == BacktestOrder.Type.STOP and bar.low <= price:
                return min(price, bar.open) - slippage
        return None

    @staticmethod
    def _exit_level(p: BacktestPosition, bar: Bar, spread: Decimal, slippage: Decimal, *, take_profit: bool):
        """(kind, fill price, slippage) if this bar reaches the stop-loss or take-profit. Stop-loss first."""
        sl, tp = p.stop_loss, p.take_profit if take_profit else None
        if p.side == Side.BUY:  # longs exit at the bid
            if sl is not None and bar.low <= sl:
                return BacktestExecution.Kind.STOP_LOSS, min(sl, bar.open) - slippage, slippage
            if tp is not None and bar.high >= tp:
                return BacktestExecution.Kind.TAKE_PROFIT, max(tp, bar.open), ZERO
        else:  # shorts exit at the ask
            a_open, a_high, a_low = bar.open + spread, bar.high + spread, bar.low + spread
            if sl is not None and a_high >= sl:
                return BacktestExecution.Kind.STOP_LOSS, max(sl, a_open) + slippage, slippage
            if tp is not None and a_low <= tp:
                return BacktestExecution.Kind.TAKE_PROFIT, min(tp, a_open), ZERO
        return None


def run(session: BacktestSession, fn):
    """Runs fn(engine) on the session, locked, in one transaction; returns (result, engine).
    Trades it opened, changed or closed are brought into the journal in the same transaction."""
    from apps.journal.sync import sync_position

    with transaction.atomic():
        engine = Engine.locked(session.pk)
        result = fn(engine)
        engine.session.save()
        for p in engine.touched.values():
            p.session = engine.session
            sync_position(p)
    return result, engine


def has_history(instrument: Instrument, start: int) -> bool:
    """Whether the source has any daily bars within a week of `start`."""
    data = market.get_candles(instrument, "1D", start=start - 7 * 86_400, end=start + 7 * 86_400, limit=30, staff=True)
    return bool(data["candles"])
