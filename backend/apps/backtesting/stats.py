"""
Session statistics (SRS 5.2, 5.3), worked out from the recorded fills only.

A trade is a position. It counts once it is closed: a win if its net P/L (after commission) is above
zero, a loss below zero, breakeven at zero. R-multiple = net P/L / the money at risk at entry (from the
initial stop-loss); trades without a stop have none. Drawdown is on the balance after each fill.
"""

from decimal import Decimal

from .models import BacktestExecution, BacktestPosition, BacktestSession

ZERO = Decimal(0)


def _f(x: Decimal | None) -> float | None:
    return None if x is None else round(float(x), 6)


def balance_curve(session: BacktestSession) -> list[dict]:
    points = [{"time": session.start_time, "balance": float(session.starting_balance)}]
    for t, b in BacktestExecution.objects.filter(session=session).values_list("executed_at", "balance_after"):
        points.append({"time": t, "balance": float(b)})
    peak = None
    for p in points:
        peak = p["balance"] if peak is None else max(peak, p["balance"])
        p["drawdown"] = round(p["balance"] - peak, 6)
        p["drawdownPercent"] = round((p["balance"] - peak) / peak * 100, 4) if peak else 0.0
    return points


def statistics(session: BacktestSession) -> dict:
    closed = list(BacktestPosition.objects.filter(session=session, status=BacktestPosition.Status.CLOSED).order_by("closed_at", "number"))
    open_count = BacktestPosition.objects.filter(session=session, status=BacktestPosition.Status.OPEN).count()
    nets = [p.net_pnl for p in closed]
    wins = [n for n in nets if n > 0]
    losses = [n for n in nets if n < 0]
    gross_profit = sum(wins, ZERO)
    gross_loss = sum(losses, ZERO)

    streak = best_w = best_l = 0
    for n in nets:
        if n > 0:
            streak = streak + 1 if streak > 0 else 1
            best_w = max(best_w, streak)
        elif n < 0:
            streak = streak - 1 if streak < 0 else -1
            best_l = max(best_l, -streak)
        else:
            streak = 0

    r_multiples = [p.net_pnl / p.risk_amount for p in closed if p.risk_amount]
    planned_rr = []
    for p in closed:
        if p.initial_stop_loss is not None and p.initial_take_profit is not None:
            risk = abs(p.entry_price - p.initial_stop_loss)
            if risk > 0:
                planned_rr.append(abs(p.initial_take_profit - p.entry_price) / risk)
    durations = [p.closed_at - p.opened_at for p in closed if p.closed_at is not None]

    curve = balance_curve(session)
    max_dd = min((p["drawdown"] for p in curve), default=0.0)
    max_dd_pct = min((p["drawdownPercent"] for p in curve), default=0.0)
    commission = sum((p.commission for p in closed), ZERO)
    spread = sum((p.spread_cost for p in closed), ZERO)
    slippage = sum((p.slippage_cost for p in closed), ZERO)
    total = len(closed)
    net = sum(nets, ZERO)

    return {
        "initialBalance": _f(session.starting_balance),
        "balance": _f(session.balance),
        "totalTrades": total,
        "openTrades": open_count,
        "winningTrades": len(wins),
        "losingTrades": len(losses),
        "breakevenTrades": total - len(wins) - len(losses),
        "winRate": round(len(wins) / total * 100, 2) if total else None,
        "netProfit": _f(net),
        "grossProfit": _f(gross_profit),
        "grossLoss": _f(gross_loss),
        "profitFactor": _f(gross_profit / -gross_loss) if gross_loss < 0 else None,
        "expectancy": _f(net / total) if total else None,
        "averageWin": _f(gross_profit / len(wins)) if wins else None,
        "averageLoss": _f(gross_loss / len(losses)) if losses else None,
        "largestWin": _f(max(wins)) if wins else None,
        "largestLoss": _f(min(losses)) if losses else None,
        "averageRMultiple": _f(sum(r_multiples, ZERO) / len(r_multiples)) if r_multiples else None,
        "averagePlannedRiskReward": _f(sum(planned_rr, ZERO) / len(planned_rr)) if planned_rr else None,
        "maxConsecutiveWins": best_w,
        "maxConsecutiveLosses": best_l,
        "maxDrawdown": max_dd,
        "maxDrawdownPercent": max_dd_pct,
        "totalCommission": _f(commission),
        "totalSpreadCost": _f(spread),
        "totalSlippageCost": _f(slippage),
        "averageHoldingSeconds": round(sum(durations) / len(durations)) if durations else None,
        "returnPercent": round(float(net / session.starting_balance * 100), 4) if session.starting_balance else None,
    }


MAX_POINTS = 400


def _bars(instrument, start: int, end: int):
    """Closed bars covering [start, end] at a timeframe that keeps the count small: [(close_time, close)]."""
    from apps.marketdata import service as market

    span = max(1, end - start)
    tf, sec = next(((tf, s) for tf, s in (("15m", 900), ("1H", 3600), ("4H", 14_400), ("1D", 86_400)) if span / s <= 4000), ("1D", 86_400))
    out, a = [], start - sec
    while a < end:
        b = min(end, a + 4000 * sec)
        data = market.get_candles(instrument, tf, start=a, end=b, limit=market.max_candles(), staff=True)
        out.extend((c["time"] + sec, Decimal(str(c["close"]))) for c in data["candles"] if c["time"] + sec <= end)
        a = b + sec
    return sorted(set(out))


def equity_curve(session: BacktestSession) -> list[dict]:
    """Balance and equity (balance + open trades valued at the time) through the session, with the
    drawdown of equity below its running peak (SRS 5.3). Prices are bars that had closed by each time."""
    from bisect import bisect_right

    from .engine import Engine, TradingError

    end = session.processed_until
    executions = list(
        BacktestExecution.objects.filter(session=session).select_related("position__instrument").order_by("executed_at", "id")
    )
    times = {session.start_time, end} | {e.executed_at for e in executions}
    span = max(1, end - session.start_time)
    step = max(3600, -(-span // MAX_POINTS))
    times |= set(range(session.start_time, end, step))
    times = sorted(t for t in times if session.start_time <= t <= end)

    eng = Engine(session)
    instruments = {e.position.instrument_id: e.position.instrument for e in executions}
    prices = {}
    for iid, inst in instruments.items():
        try:
            prices[iid] = _bars(inst, session.start_time, end)
        except Exception:  # noqa: BLE001 - no history: equity uses entry prices for this symbol
            prices[iid] = []

    def price_at(iid, t):
        series = prices.get(iid) or []
        i = bisect_right(series, (t, Decimal("Infinity"))) - 1
        return series[i][1] if i >= 0 else None

    out, peak, k = [], None, 0
    balance = session.starting_balance
    # Per position: quantity and cost of what's open, as fills happen.
    open_qty: dict[int, Decimal] = {}
    cost: dict[int, Decimal] = {}
    positions = {}
    for t in times:
        while k < len(executions) and executions[k].executed_at <= t:
            e = executions[k]
            p = e.position
            positions[p.pk] = p
            if e.kind == "entry":
                cost[p.pk] = cost.get(p.pk, Decimal(0)) + e.price * e.quantity
                open_qty[p.pk] = open_qty.get(p.pk, Decimal(0)) + e.quantity
            else:
                avg = cost[p.pk] / open_qty[p.pk] if open_qty.get(p.pk) else Decimal(0)
                open_qty[p.pk] -= e.quantity
                cost[p.pk] = avg * open_qty[p.pk]
            balance = e.balance_after
            k += 1
        unrealized = Decimal(0)
        for pk, qty in open_qty.items():
            if qty <= 0:
                continue
            p = positions[pk]
            bid = price_at(p.instrument_id, t)
            if bid is None:
                continue
            entry = cost[pk] / qty
            try:
                exit_price = bid if p.side == "buy" else bid + eng.spread(p.instrument, bid)
                diff = (exit_price - entry) if p.side == "buy" else (entry - exit_price)
                unrealized += eng.money(p.instrument, diff, qty, t)
            except TradingError:
                continue
        equity = balance + unrealized
        peak = equity if peak is None else max(peak, equity)
        out.append({
            "time": t, "balance": float(balance), "equity": round(float(equity), 6),
            "drawdown": round(float(equity - peak), 6), "drawdownPercent": round(float((equity - peak) / peak * 100), 4) if peak else 0.0,
        })  # fmt: skip
    return out


def comparison(sessions) -> list[dict]:
    """Backtesting spec 6.5: the same figures for several sessions."""
    rows = []
    for s in sessions:
        st = statistics(s)
        rows.append({
            "id": s.key, "name": s.name, "strategy": s.strategy, "status": s.status,
            "symbols": [x.instrument_id for x in s.symbols.all()], "startTime": s.start_time, "processedUntil": s.processed_until,
            **{k: st[k] for k in ("netProfit", "returnPercent", "winRate", "profitFactor", "maxDrawdown", "maxDrawdownPercent",
                                  "totalTrades", "averagePlannedRiskReward", "averageRMultiple", "averageHoldingSeconds", "expectancy")},
            "totalCosts": round((st["totalCommission"] or 0) + (st["totalSpreadCost"] or 0) + (st["totalSlippageCost"] or 0), 6),
        })  # fmt: skip
    return rows
