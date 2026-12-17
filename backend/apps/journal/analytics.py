"""
Journal analytics (journal spec 2, 7.4, 8.4, 10.3, 12), on closed trades with a net P/L.

P/L in different currencies is never added up: only trades in the account currency (USD) are counted,
and the answer says how many were left out (`otherCurrencyTrades`). Emotions and mistakes are shown as
associations with results, not causes.
"""

from collections import defaultdict
from datetime import UTC, datetime
from decimal import Decimal
from statistics import pstdev

from .models import JournalTrade

ZERO = Decimal(0)
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def f(x) -> float | None:
    return None if x is None else round(float(x), 6)


def counted(trades):
    """(closed trades in USD with a net P/L, number left out for another currency)."""
    closed = [t for t in trades if t.status == JournalTrade.Status.CLOSED and t.net_pnl is not None]
    usd = [t for t in closed if t.currency == "USD"]
    return sorted(usd, key=lambda t: (t.exit_time or t.entry_time or 0, t.pk)), len(closed) - len(usd)


def _planned_rr(t) -> Decimal | None:
    if t.stop_loss is None or t.take_profit is None or t.entry_price is None:
        return None
    risk = abs(t.entry_price - t.stop_loss)
    return abs(t.take_profit - t.entry_price) / risk if risk else None


def _score(t) -> Decimal | None:
    review = getattr(t, "review", None) if hasattr(t, "review") else None
    try:
        return review.score if review else None
    except Exception:  # noqa: BLE001 - no review row
        return None


def summary(trades: list) -> dict:
    """Spec 12.1 on already-counted trades (closed, USD, oldest first)."""
    nets = [t.net_pnl for t in trades]
    wins = [n for n in nets if n > 0]
    losses = [n for n in nets if n < 0]
    gp, gl = sum(wins, ZERO), sum(losses, ZERO)
    total = len(nets)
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
    rs = [t.r_multiple for t in trades if t.r_multiple is not None]
    rr = [x for x in (_planned_rr(t) for t in trades) if x is not None]
    held = [t.exit_time - t.entry_time for t in trades if t.exit_time and t.entry_time]
    scores = [s for s in (_score(t) for t in trades) if s is not None]
    curve = equity(trades)
    costs = sum((t.total_costs for t in trades), ZERO)
    return {
        "totalTrades": total,
        "winningTrades": len(wins),
        "losingTrades": len(losses),
        "breakevenTrades": total - len(wins) - len(losses),
        "winRate": round(len(wins) / total * 100, 2) if total else None,
        "lossRate": round(len(losses) / total * 100, 2) if total else None,
        "netProfit": f(sum(nets, ZERO)),
        "grossProfit": f(gp),
        "grossLoss": f(gl),
        "profitFactor": f(gp / -gl) if gl < 0 else None,
        "expectancy": f(sum(nets, ZERO) / total) if total else None,
        "averageWin": f(gp / len(wins)) if wins else None,
        "averageLoss": f(gl / len(losses)) if losses else None,
        "largestWin": f(max(wins)) if wins else None,
        "largestLoss": f(min(losses)) if losses else None,
        "averageRMultiple": f(sum(rs, ZERO) / len(rs)) if rs else None,
        "averagePlannedRiskReward": f(sum(rr, ZERO) / len(rr)) if rr else None,
        "maxDrawdown": min((p["drawdown"] for p in curve), default=0.0),
        "maxConsecutiveWins": best_w,
        "maxConsecutiveLosses": best_l,
        "averageHoldingSeconds": round(sum(held) / len(held)) if held else None,
        "totalCosts": f(costs),
        "averageExecutionRating": f(sum(scores, ZERO) / len(scores)) if scores else None,
    }


def equity(trades: list) -> list[dict]:
    """Cumulative net P/L after each trade (by exit), with drawdown below the running peak."""
    out, total, peak = [], ZERO, ZERO
    for t in trades:
        total += t.net_pnl
        peak = max(peak, total)
        out.append(
            {"time": t.exit_time or t.entry_time, "trade": t.key, "pnl": f(t.net_pnl), "cumulative": f(total), "drawdown": f(total - peak)}
        )
    return out


def _bucket(t, by: str) -> str:
    when = t.exit_time or t.entry_time
    if by == "instrument":
        return t.symbol
    if by == "strategy":
        return t.strategy.name if t.strategy_id else "(none)"
    if by == "setup":
        return t.setup.name if t.setup_id else "(none)"
    if by == "session":
        return t.trading_session or "(none)"
    if by == "weekday":
        return WEEKDAYS[datetime.fromtimestamp(t.entry_time, UTC).weekday()] if t.entry_time else "(none)"
    if by == "timeframe":
        return t.timeframe or "(none)"
    if by == "source":
        return t.source
    if by == "direction":
        return t.direction
    if by == "month":
        return datetime.fromtimestamp(when, UTC).strftime("%Y-%m") if when else "(none)"
    raise ValueError(by)


BREAKDOWNS = ("instrument", "strategy", "setup", "session", "weekday", "timeframe", "source", "direction", "month")


def breakdown(trades: list, by: str) -> list[dict]:
    groups: dict[str, list] = defaultdict(list)
    for t in trades:
        groups[_bucket(t, by)].append(t)
    rows = []
    for name, ts in groups.items():
        s = summary(ts)
        rows.append({"key": name, **{k: s[k] for k in (
            "totalTrades", "winRate", "netProfit", "profitFactor", "averageRMultiple", "maxDrawdown", "averageExecutionRating", "expectancy"
        )}})  # fmt: skip
    if by == "weekday":
        rows.sort(key=lambda r: WEEKDAYS.index(r["key"]) if r["key"] in WEEKDAYS else 99)
    elif by == "month":
        rows.sort(key=lambda r: r["key"])
    else:
        rows.sort(key=lambda r: -(r["netProfit"] or 0))
    return rows


def emotions(trades: list) -> list[dict]:
    """Per emotion (and phase): how often, and how those trades went. Association, not cause."""
    groups: dict[tuple[str, str], list] = defaultdict(list)
    for t in trades:
        for e in t.emotions.all():
            groups[(e.name, e.phase)].append((t, e))
    rows = []
    for (name, phase), items in groups.items():
        nets = [t.net_pnl for t, _ in items]
        wins = sum(1 for n in nets if n > 0)
        rows.append({
            "emotion": name, "phase": phase, "count": len(items),
            "averageIntensity": round(sum(e.intensity for _, e in items) / len(items), 2),
            "winRate": round(wins / len(items) * 100, 2), "netProfit": f(sum(nets, ZERO)),
            "averagePnl": f(sum(nets, ZERO) / len(nets)),
        })  # fmt: skip
    rows.sort(key=lambda r: -r["count"])
    return rows


def mistakes(trades: list) -> dict:
    groups: dict[str, list] = defaultdict(list)
    monthly: dict[str, int] = defaultdict(int)
    for t in trades:
        for m in t.mistakes.all():
            groups[m.category.name].append((t, m))
            when = t.exit_time or t.entry_time
            if when:
                monthly[datetime.fromtimestamp(when, UTC).strftime("%Y-%m")] += 1
    rows = []
    for name, items in groups.items():
        nets = [t.net_pnl for t, _ in items]
        rows.append({
            "mistake": name, "group": items[0][1].category.group, "count": len(items),
            "netProfit": f(sum(nets, ZERO)), "averagePnl": f(sum(nets, ZERO) / len(nets)),
            "winRate": round(sum(1 for n in nets if n > 0) / len(nets) * 100, 2),
            "severe": sum(1 for _, m in items if m.severity in ("major", "critical")),
        })  # fmt: skip
    clean = [t for t in trades if not t.mistakes.all()]
    rows.sort(key=lambda r: -r["count"])
    return {
        "mistakes": rows,
        "byMonth": [{"month": k, "count": v} for k, v in sorted(monthly.items())],
        "withoutMistakes": summary(clean) if clean else None,
    }


def risk(trades: list) -> dict:
    pct = [t.risk_percent for t in trades if t.risk_percent is not None]
    planned = [x for x in (_planned_rr(t) for t in trades) if x is not None]
    realized = [t.r_multiple for t in trades if t.r_multiple is not None]
    avg = sum(pct, ZERO) / len(pct) if pct else None
    violations = [
        t.key for t in trades
        if any(m.category.group == "risk" for m in t.mistakes.all()) or (avg and t.risk_percent and t.risk_percent > avg * Decimal("1.5"))
    ]  # fmt: skip
    return {
        "tradesWithRisk": len(pct),
        "averageRiskPercent": f(avg),
        "largestRiskPercent": f(max(pct)) if pct else None,
        "riskPercentSpread": round(pstdev([float(p) for p in pct]), 4) if len(pct) > 1 else None,
        "averagePlannedRiskReward": f(sum(planned, ZERO) / len(planned)) if planned else None,
        "averageRealizedR": f(sum(realized, ZERO) / len(realized)) if realized else None,
        "lossesBeyondOneR": sum(1 for r in realized if r < -1),
        "violations": violations,
    }


def calendar(trades: list, month: str | None) -> list[dict]:
    """Per day with trades (UTC, by exit): net P/L, trades, wins, losses, win rate. Days without trades are absent."""
    days: dict[str, list] = defaultdict(list)
    for t in trades:
        when = t.exit_time or t.entry_time
        if not when:
            continue
        day = datetime.fromtimestamp(when, UTC).strftime("%Y-%m-%d")
        if month and not day.startswith(month):
            continue
        days[day].append(t.net_pnl)
    out = []
    for day in sorted(days):
        nets = days[day]
        wins = sum(1 for n in nets if n > 0)
        out.append({
            "date": day, "netProfit": f(sum(nets, ZERO)), "trades": len(nets), "wins": wins,
            "losses": sum(1 for n in nets if n < 0), "winRate": round(wins / len(nets) * 100, 2),
        })  # fmt: skip
    return out
