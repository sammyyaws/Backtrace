"""
Journal reports (journal spec 14): the filtered trades, a summary with its definitions, and
breakdowns, as CSV (trades), Excel (sheets + equity chart) or PDF.
"""

import csv
import io
from datetime import UTC, datetime

from django.http import HttpResponse

from . import analytics

FORMATS = ("csv", "xlsx", "pdf")

DEFINITIONS = [
    ("Counted trades", "Closed trades with a net P/L in USD. Trades in another currency are left out, never added up."),
    ("Net P/L", "Gross P/L minus commission, swap and other costs. Backtest spread and slippage are already in the prices."),
    ("Win rate", "Trades with net P/L above zero, out of counted trades."),
    ("Profit factor", "Gross profit / gross loss."),
    ("Expectancy", "Net P/L / counted trades."),
    ("R-multiple", "Net P/L / money at risk at entry. Not given when the risk isn't known."),
    ("Max drawdown", "Largest fall of cumulative net P/L below its running peak."),
    ("Execution rating", "The trader's own score (1-5), never worked out from P/L."),
]

COLUMNS = [
    ("Trade", lambda t: t.key), ("Source", lambda t: t.source), ("Symbol", lambda t: t.symbol), ("Direction", lambda t: t.direction),
    ("Status", lambda t: t.status), ("Strategy", lambda t: t.strategy.name if t.strategy_id else ""),
    ("Setup", lambda t: t.setup.name if t.setup_id else ""), ("Session", lambda t: t.trading_session),
    ("Entry time (UTC)", lambda t: _utc(t.entry_time)), ("Exit time (UTC)", lambda t: _utc(t.exit_time)),
    ("Entry", lambda t: _n(t.entry_price)), ("Exit", lambda t: _n(t.exit_price)), ("Quantity", lambda t: _n(t.quantity)),
    ("Stop-loss", lambda t: _n(t.stop_loss)), ("Take-profit", lambda t: _n(t.take_profit)), ("Risk", lambda t: _n(t.risk_amount)),
    ("Gross P/L", lambda t: _n(t.gross_pnl)), ("Costs", lambda t: _n(t.total_costs)), ("Net P/L", lambda t: _n(t.net_pnl)),
    ("Currency", lambda t: t.currency), ("R", lambda t: _n(t.r_multiple)), ("P/L typed in", lambda t: "yes" if t.pnl_is_manual else ""),
    ("Emotions", lambda t: ", ".join(f"{e.name} ({e.phase})" for e in t.emotions.all())),
    ("Mistakes", lambda t: ", ".join(m.category.name for m in t.mistakes.all())),
]  # fmt: skip


def _utc(t):
    return datetime.fromtimestamp(t, UTC).strftime("%Y-%m-%d %H:%M") if t else ""


def _n(x):
    return None if x is None else float(x)


def _stamp():
    return datetime.now(UTC).strftime("%Y%m%d-%H%M")


def _filters(params: dict) -> str:
    shown = {k: v for k, v in params.items() if k not in ("type", "title") and v}
    if "from" in shown:
        shown["from"] = _utc(int(shown["from"]))
    if "to" in shown:
        shown["to"] = _utc(int(shown["to"]))
    return ", ".join(f"{k}: {v}" for k, v in shown.items()) or "none (all trades)"


SUMMARY_ROWS = [
    ("Counted trades", "totalTrades"), ("Win rate %", "winRate"), ("Net P/L", "netProfit"), ("Gross profit", "grossProfit"),
    ("Gross loss", "grossLoss"), ("Profit factor", "profitFactor"), ("Expectancy", "expectancy"), ("Average win", "averageWin"),
    ("Average loss", "averageLoss"), ("Largest win", "largestWin"), ("Largest loss", "largestLoss"),
    ("Average R", "averageRMultiple"), ("Max drawdown", "maxDrawdown"), ("Wins in a row", "maxConsecutiveWins"),
    ("Losses in a row", "maxConsecutiveLosses"), ("Total costs", "totalCosts"), ("Average execution rating", "averageExecutionRating"),
]  # fmt: skip


def respond(trades: list, fmt: str, params: dict) -> HttpResponse:
    title = (params.get("title") or "Trading journal report")[:120]
    counted, other = analytics.counted(trades)
    summary = analytics.summary(counted)
    name = f"saysticks-journal-{_stamp()}"
    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow([c for c, _ in COLUMNS])
        for t in trades:
            w.writerow(["" if (v := fn(t)) is None else v for _, fn in COLUMNS])
        r = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
    elif fmt == "xlsx":
        r = HttpResponse(_xlsx(trades, counted, summary, other, title, params),
                         content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")  # fmt: skip
    else:
        r = HttpResponse(_pdf(trades, counted, summary, other, title, params), content_type="application/pdf")
    r["Content-Disposition"] = f'attachment; filename="{name}.{fmt}"'
    return r


def _xlsx(trades, counted, summary, other, title, params) -> bytes:
    import xlsxwriter

    buf = io.BytesIO()
    wb = xlsxwriter.Workbook(buf, {"in_memory": True})
    bold = wb.add_format({"bold": True})
    head = wb.add_format({"bold": True, "bottom": 1})
    money = wb.add_format({"num_format": "#,##0.00"})

    ws = wb.add_worksheet("Summary")
    ws.set_column(0, 0, 28)
    ws.set_column(1, 1, 18)
    ws.write(0, 0, title, bold)
    ws.write(1, 0, f"Generated {_utc(int(datetime.now(UTC).timestamp()))} UTC. Filters: {_filters(params)}")
    row = 3
    for label, key in SUMMARY_ROWS:
        ws.write(row, 0, label)
        ws.write(row, 1, summary[key], money if isinstance(summary[key], float) else None)
        row += 1
    if other:
        ws.write(row, 0, f"{other} closed trades in another currency are left out.")
        row += 1
    row += 1
    ws.write(row, 0, "Definitions", bold)
    for label, text in DEFINITIONS:
        row += 1
        ws.write(row, 0, label)
        ws.write(row, 1, text)

    ts = wb.add_worksheet("Trades")
    for c, (label, _) in enumerate(COLUMNS):
        ts.write(0, c, label, head)
    for r, t in enumerate(trades, start=1):
        for c, (_, fn) in enumerate(COLUMNS):
            ts.write(r, c, fn(t))
    ts.freeze_panes(1, 0)
    ts.autofilter(0, 0, max(1, len(trades)), len(COLUMNS) - 1)

    for by in ("instrument", "strategy", "setup", "session", "weekday", "month"):
        rows = analytics.breakdown(counted, by)
        bs = wb.add_worksheet(f"By {by}")
        keys = ["key", "totalTrades", "winRate", "netProfit", "profitFactor", "averageRMultiple", "maxDrawdown", "averageExecutionRating"]
        for c, k in enumerate(keys):
            bs.write(0, c, k, head)
        for r, item in enumerate(rows, start=1):
            for c, k in enumerate(keys):
                bs.write(r, c, item[k])

    curve = analytics.equity(counted)
    es = wb.add_worksheet("Equity")
    for c, k in enumerate(["Exit (UTC)", "Net P/L", "Cumulative", "Drawdown"]):
        es.write(0, c, k, head)
    for r, p in enumerate(curve, start=1):
        es.write(r, 0, _utc(p["time"]))
        es.write(r, 1, p["pnl"])
        es.write(r, 2, p["cumulative"])
        es.write(r, 3, p["drawdown"])
    if curve:
        chart = wb.add_chart({"type": "line"})
        chart.add_series(
            {"name": "Cumulative net P/L", "categories": ["Equity", 1, 0, len(curve), 0], "values": ["Equity", 1, 2, len(curve), 2]}
        )
        chart.set_legend({"none": True})
        es.insert_chart("F2", chart)
    wb.close()
    return buf.getvalue()


def _pdf(trades, counted, summary, other, title, params) -> bytes:
    from reportlab.graphics.charts.lineplots import LinePlot
    from reportlab.graphics.shapes import Drawing
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm, bottomMargin=14 * mm,
                            title=title)  # fmt: skip
    st = getSampleStyleSheet()
    grid = TableStyle([("FONTSIZE", (0, 0), (-1, -1), 8), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
                       ("BACKGROUND", (0, 0), (-1, 0), colors.whitesmoke), ("VALIGN", (0, 0), (-1, -1), "TOP")])  # fmt: skip

    def fmt(v):
        return "–" if v is None else (f"{v:,.2f}" if isinstance(v, float) else str(v))

    story = [Paragraph(title, st["Title"]), Paragraph(f"Filters: {_filters(params)}", st["Normal"]), Spacer(1, 4 * mm)]
    rows = [["Metric", "Value"]] + [[label, fmt(summary[key])] for label, key in SUMMARY_ROWS]
    if other:
        rows.append(["Left out (other currency)", str(other)])
    story += [Table(rows, colWidths=[60 * mm, 40 * mm], style=grid), Spacer(1, 5 * mm)]

    curve = analytics.equity(counted)
    if len(curve) > 1:
        d = Drawing(240 * mm, 60 * mm)
        lp = LinePlot()
        lp.x, lp.y, lp.width, lp.height = 10 * mm, 5 * mm, 220 * mm, 50 * mm
        lp.data = [[(i, p["cumulative"]) for i, p in enumerate(curve)]]
        lp.lines[0].strokeColor = colors.HexColor("#007a8f")
        d.add(lp)
        story += [Paragraph("Cumulative net P/L by trade", st["Heading3"]), d]

    for by in ("instrument", "strategy", "session"):
        b = analytics.breakdown(counted, by)
        if b:
            rows = [[by.title(), "Trades", "Win %", "Net P/L", "Profit factor", "Avg R"]] + [
                [r["key"], r["totalTrades"], fmt(r["winRate"]), fmt(r["netProfit"]), fmt(r["profitFactor"]), fmt(r["averageRMultiple"])]
                for r in b
            ]
            story += [Paragraph(f"By {by}", st["Heading3"]), Table(rows, style=grid), Spacer(1, 3 * mm)]

    story += [Paragraph("Definitions", st["Heading3"])]
    story += [Paragraph(f"<b>{label}</b>: {text}", st["Normal"]) for label, text in DEFINITIONS]
    story += [PageBreak(), Paragraph("Trades", st["Heading2"])]
    cols = ["Symbol", "Direction", "Source", "Entry time (UTC)", "Exit time (UTC)", "Entry", "Exit", "Quantity", "Net P/L", "R", "Strategy"]
    pick = {c: fn for c, fn in COLUMNS}
    rows = [cols] + [[fmt(pick[c](t)) if c in pick else "" for c in cols] for t in trades[:2000]]
    story.append(Table(rows, repeatRows=1, style=grid))
    if len(trades) > 2000:
        story.append(Paragraph(f"First 2,000 of {len(trades)} trades. Export Excel or CSV for all.", st["Normal"]))
    doc.build(story)
    return buf.getvalue()
