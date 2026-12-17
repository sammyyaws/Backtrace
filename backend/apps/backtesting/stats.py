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
