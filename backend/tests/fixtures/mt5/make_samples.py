"""
Writes sample MT5 history reports (sample_report.html, sample_report.xlsx, deals_only.html) for tests
and for trying the importer. Made up, in the layout MT5 uses: a header, then sections (Positions,
Orders, Deals, Open Positions, Summary, Results) in one table, HTML saved as UTF-16.

    python tests/fixtures/mt5/make_samples.py
"""

# ruff: noqa: S311, E501

import html
import random
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(__file__).parent
random.seed(7)

ACCOUNT = "1520399 (USD, FTMO-Server, real, Hedge)"
SPECS = {  # symbol: (price, decimals, money per 1.0 price move per lot, typical stop distance)
    "EURUSD": (1.0850, 5, 100_000, 0.0020),
    "GBPJPY": (190.50, 3, 100_000 / 150.0, 0.30),
    "XAUUSD": (2340.0, 2, 100, 6.0),
    "US30.cash": (39_500.0, 2, 1, 80.0),
    "NAS100.cash": (18_200.0, 2, 1, 60.0),
}


def trades():
    t = datetime(2026, 11, 2, 9, 14, 11)
    out, ticket = [], 50_120_311
    for i in range(18):
        sym = list(SPECS)[i % len(SPECS)]
        price, dec, per_unit, stop = SPECS[sym]
        side = "buy" if random.random() < 0.55 else "sell"
        sign = 1 if side == "buy" else -1
        vol = {"EURUSD": 1.5, "GBPJPY": 1.0, "XAUUSD": 0.5, "US30.cash": 2.0, "NAS100.cash": 3.0}[sym]
        open_p = round(price * (1 + random.uniform(-0.01, 0.01)), dec)
        sl = round(open_p - sign * stop, dec)
        tp = round(open_p + sign * stop * 2, dec)
        outcome = random.random()
        if outcome < 0.35:
            close_p = sl  # stopped out
        elif outcome < 0.65:
            close_p = tp  # target
        else:
            close_p = round(open_p + sign * stop * random.uniform(-0.6, 1.4), dec)  # closed by hand
        profit = round((close_p - open_p) * sign * vol * per_unit, 2)
        commission = round(-3.5 * vol, 2) if sym in ("EURUSD", "GBPJPY", "XAUUSD") else 0.0
        swap = round(-1.2 * vol, 2) if i % 6 == 0 else 0.0
        opened = t
        closed = t + timedelta(minutes=random.randint(12, 600))
        out.append(dict(position=ticket, symbol=sym, side=side, vol=vol, open_t=opened, open_p=open_p, sl=sl, tp=tp,
                        close_t=closed, close_p=close_p, commission=commission, swap=swap, profit=profit, dec=dec))  # fmt: skip
        ticket += random.randint(3, 40)
        t = closed + timedelta(hours=random.randint(2, 30))
    return out


def fmt_t(d):
    return d.strftime("%Y.%m.%d %H:%M:%S")


def fmt_n(x, dec=2):
    s = f"{x:,.{dec}f}".replace(",", " ")  # MT5 groups thousands with spaces
    return s


def grid(ts, with_positions=True, with_fee=True):
    """The report as rows of (cells), each cell (text, colspan, header, hidden)."""
    rows = [[("Trade History Report", 14, True, False)]]
    for k, v in (("Name:", "Sam Example"), ("Account:", ACCOUNT), ("Company:", "FTMO S.R.O."), ("Date:", "2026.12.01 10:00")):
        rows.append([(k, 3, True, False), (v, 11, True, False)])
    if with_positions:
        rows.append([("Positions", 14, True, False)])
        rows.append([(h, 2 if h == "Profit" else 1, False, False) for h in
                     ["Time", "Position", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "Price", "Commission", "Swap", "Profit"]])  # fmt: skip
        for x in ts:
            rows.append([
                (fmt_t(x["open_t"]), 1, False, False), (str(x["position"]), 1, False, False), (x["symbol"], 1, False, False),
                (x["side"], 1, False, False), ("", 1, False, True), (f"{x['vol']:.2f}", 1, False, False),
                (fmt_n(x["open_p"], x["dec"]), 1, False, False), (fmt_n(x["sl"], x["dec"]), 1, False, False),
                (fmt_n(x["tp"], x["dec"]), 1, False, False), (fmt_t(x["close_t"]), 1, False, False),
                (fmt_n(x["close_p"], x["dec"]), 1, False, False), (fmt_n(x["commission"]), 1, False, False),
                (fmt_n(x["swap"]), 1, False, False), (fmt_n(x["profit"]), 2, False, False),
            ])  # fmt: skip
    rows.append([("Orders", 14, True, False)])
    rows.append(
        [
            (h, 1, False, False)
            for h in ["Open Time", "Order", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "State", "Comment"]
        ]
    )
    for x in ts[:3]:
        rows.append([(fmt_t(x["open_t"]), 1, False, False), (str(x["position"]), 1, False, False), (x["symbol"], 1, False, False),
                     (x["side"], 1, False, False), (f"{x['vol']:.2f} / {x['vol']:.2f}", 1, False, False), ("market", 1, False, False),
                     ("", 1, False, False), ("", 1, False, False), (fmt_t(x["open_t"]), 1, False, False), ("filled", 1, False, False), ("", 1, False, False)])  # fmt: skip
    rows.append([("Deals", 14, True, False)])
    head = (
        ["Time", "Deal", "Symbol", "Type", "Direction", "Volume", "Price", "Order", "Commission"]
        + (["Fee"] if with_fee else [])
        + ["Swap", "Profit", "Balance", "Comment"]
    )
    rows.append([(h, 1, False, False) for h in head])
    balance = 100_000.0
    deal = 81_000_000

    def deal_row(t, sym, typ, direction, vol, price, comm, swap, profit, comment=""):
        nonlocal deal, balance
        deal += 1
        balance += profit + comm + swap
        cells = [fmt_t(t), str(deal), sym, typ, direction, vol, price, str(deal + 5_000), fmt_n(comm)] + (["0.00"] if with_fee else [])
        cells += [fmt_n(swap), fmt_n(profit), fmt_n(balance), comment]
        return [(c, 1, False, False) for c in cells]

    first = ts[0]["open_t"] - timedelta(days=1)
    balance = 0.0
    rows.append(deal_row(first, "", "balance", "", "", "", 0.0, 0.0, 100_000.0, "Initial deposit"))
    events = []
    for x in ts:
        closing = "sell" if x["side"] == "buy" else "buy"
        half = round(x["commission"] / 2, 2)
        events.append((x["open_t"], (x["symbol"], x["side"], "in", f"{x['vol']:.2f}", fmt_n(x["open_p"], x["dec"]), half, 0.0, 0.0)))
        comment = (
            "[sl " + fmt_n(x["sl"], x["dec"]) + "]"
            if x["close_p"] == x["sl"]
            else "[tp " + fmt_n(x["tp"], x["dec"]) + "]"
            if x["close_p"] == x["tp"]
            else ""
        )
        events.append((x["close_t"], (x["symbol"], closing, "out", f"{x['vol']:.2f}", fmt_n(x["close_p"], x["dec"]),
                                      round(x["commission"] - half, 2), x["swap"], x["profit"], comment)))  # fmt: skip
    for t, e in sorted(events, key=lambda z: z[0]):
        rows.append(deal_row(t, *e))
    rows.append([("Open Positions", 14, True, False)])
    rows.append(
        [
            (h, 1, False, False)
            for h in [
                "Time",
                "Position",
                "Symbol",
                "Type",
                "Volume",
                "Price",
                "S / L",
                "T / P",
                "Market Price",
                "Swap",
                "Profit",
                "Comment",
            ]
        ]
    )
    rows.append(
        [
            (c, 1, False, False)
            for c in [
                "2026.11.30 21:40:02",
                "50199999",
                "XAUUSD",
                "buy",
                "0.20",
                "2 351.10",
                "2 345.00",
                "2 370.00",
                "2 352.40",
                "0.00",
                "26.00",
                "",
            ]
        ]
    )
    rows.append([("Summary:", 14, True, False)])
    rows.append(
        [
            ("Balance:", 3, False, False),
            (fmt_n(balance), 2, False, False),
            ("Equity:", 3, False, False),
            (fmt_n(balance + 26), 2, False, False),
        ]
    )
    rows.append([("Results", 14, True, False)])
    rows.append([("Total Net Profit:", 3, False, False), (fmt_n(balance - 100_000), 2, False, False)])
    return rows


def to_html(rows) -> str:
    out = ["<!DOCTYPE html><html><head><meta http-equiv='Content-Type' content='text/html; charset=utf-16'>",
           "<title>1520399: Sam Example - Trade History Report</title></head><body><div align=center>",
           "<table cellspacing=1 cellpadding=3 border=0>"]  # fmt: skip
    for row in rows:
        out.append("<tr align=right>")
        for text, span, header, hidden in row:
            tag = "th" if header else "td"
            attrs = (f' colspan="{span}"' if span > 1 else "") + (' class="hidden"' if hidden else "")
            body = f"<div style='font: 10pt Tahoma'><b>{html.escape(text)}</b></div>" if header else html.escape(text)
            out.append(f"<{tag}{attrs}>{body}</{tag}>")
        out.append("</tr>")
    out.append("</table></div></body></html>")
    return "\n".join(out)


def to_xlsx(rows, path):
    import xlsxwriter

    wb = xlsxwriter.Workbook(str(path))
    ws = wb.add_worksheet("Sheet1")
    for r, row in enumerate(rows):
        c = 0
        for text, span, _header, hidden in row:
            if hidden:
                continue
            if span > 1:
                ws.merge_range(r, c, r, c + span - 1, text)
            else:
                ws.write(r, c, text)
            c += span
    wb.close()


if __name__ == "__main__":
    ts = trades()
    (HERE / "sample_report.html").write_bytes(to_html(grid(ts)).encode("utf-16"))
    to_xlsx(grid(ts), HERE / "sample_report.xlsx")
    (HERE / "deals_only.html").write_bytes(to_html(grid(ts, with_positions=False, with_fee=False)).encode("utf-8"))
    net = sum(x["profit"] + x["commission"] + x["swap"] for x in ts)
    print(f"{len(ts)} trades, net {net:.2f}")
