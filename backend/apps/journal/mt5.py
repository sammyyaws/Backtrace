"""
MetaTrader 5 history reports (History tab -> Report, saved as HTML or Excel) into journal trades.

The report is one big grid. Sections are rows titled "Positions" (closed positions: open and close in
one row), "Orders", "Deals", "Open Positions", "Working Orders", ... Each section starts with a header
row; columns are found by their header names, never by position, so a different MT5 build or an extra
column (Fee) still reads. Header names that appear twice (Time, Price) are open, then close.

Trades come from the closed Positions section. If a report has none, they are rebuilt from Deals
(in / out per symbol, oldest first). Open positions are left out (they aren't finished trades).

Numbers are what the broker reported: profit, commission, swap in the account currency. Times are the
broker's server time; the caller says its offset from UTC.
"""

import io
import re
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from html.parser import HTMLParser

MAX_BYTES = 20 * 1024 * 1024
SECTIONS = {"positions", "orders", "deals", "open positions", "working orders", "summary", "results", "details"}
DATE_RE = re.compile(r"^\d{4}\.\d{2}\.\d{2}( \d{2}:\d{2}(:\d{2})?)?$")


class ReportError(ValueError):
    """The file isn't an MT5 history report we can read (shown to the trader as is)."""


@dataclass
class Account:
    login: str = ""
    name: str = ""
    company: str = ""
    server: str = ""
    currency: str = "USD"
    kind: str = ""  # real / demo / contest
    initial_balance: Decimal | None = None


@dataclass
class ClosedTrade:
    position: str
    symbol: str
    direction: str  # long / short
    volume: Decimal
    open_time: int  # Unix seconds, still in server time until converted
    open_price: Decimal
    close_time: int
    close_price: Decimal
    stop_loss: Decimal | None
    take_profit: Decimal | None
    commission: Decimal
    swap: Decimal
    fee: Decimal
    profit: Decimal
    comment: str = ""

    @property
    def net(self) -> Decimal:
        return self.profit + self.commission + self.swap + self.fee  # MT5 shows costs as negative numbers


@dataclass
class Report:
    account: Account
    trades: list[ClosedTrade] = field(default_factory=list)
    open_positions: int = 0
    source: str = ""  # positions / deals
    warnings: list[str] = field(default_factory=list)


# ---------------------------------------------------------------- reading the grid


class _Grid(HTMLParser):
    """Rows of cell texts, colspans expanded, hidden cells dropped."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self._row: list[str] | None = None
        self._cell: list[str] | None = None
        self._span = 1
        self._hidden = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []
            try:
                self._span = max(1, min(50, int(a.get("colspan") or 1)))
            except ValueError:
                self._span = 1
            self._hidden = "hidden" in (a.get("class") or "").split() or "display:none" in (a.get("style") or "").replace(" ", "")

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self._cell is not None and self._row is not None:
            if not self._hidden:
                text = " ".join("".join(self._cell).split())
                self._row.extend([text] + [""] * (self._span - 1))
            self._cell = None
        elif tag == "tr" and self._row is not None:
            if any(c for c in self._row):
                self.rows.append(self._row)
            self._row = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)


def _decode(data: bytes) -> str:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    if len(data) > 1 and data[1:2] == b"\x00":  # UTF-16 LE without a BOM
        return data.decode("utf-16-le", errors="replace")
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1")


def html_rows(data: bytes) -> list[list[str]]:
    grid = _Grid()
    grid.feed(_decode(data))
    return grid.rows


def xlsx_rows(data: bytes) -> list[list[str]]:
    from openpyxl import load_workbook

    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    except Exception as e:  # noqa: BLE001 - any unreadable workbook
        raise ReportError("That Excel file can't be read.") from e
    rows = []
    for row in wb.worksheets[0].iter_rows(values_only=True):
        cells = []
        for v in row:
            if v is None:
                cells.append("")
            elif isinstance(v, datetime):
                cells.append(v.strftime("%Y.%m.%d %H:%M:%S"))
            elif isinstance(v, float) and v.is_integer() and abs(v) > 1e6:
                cells.append(str(int(v)))  # tickets read as floats
            else:
                cells.append(" ".join(str(v).split()))
        if any(cells):
            rows.append(cells)
    wb.close()
    return rows


# ---------------------------------------------------------------- values


def number(text: str) -> Decimal | None:
    t = (text or "").replace("\u00a0", "").replace(" ", "").replace(",", "")
    if t in ("", "-", "—"):
        return None
    try:
        return Decimal(t)
    except InvalidOperation:
        return None


def server_time(text: str) -> int | None:
    t = (text or "").strip()
    if not DATE_RE.match(t):
        return None
    fmt = "%Y.%m.%d %H:%M:%S" if t.count(":") == 2 else "%Y.%m.%d %H:%M" if ":" in t else "%Y.%m.%d"
    return int(datetime.strptime(t, fmt).replace(tzinfo=UTC).timestamp())


def _norm(h: str) -> str:
    return re.sub(r"[^a-z/]", "", h.lower())


def _section_of(row: list[str]) -> str | None:
    texts = [c for c in row if c]
    if len(texts) == 1 and texts[0].strip().lower() in SECTIONS:
        return texts[0].strip().lower()
    return None


def _columns(header: list[str]) -> dict[str, list[int]]:
    cols: dict[str, list[int]] = defaultdict(list)
    for i, h in enumerate(header):
        if h:
            cols[_norm(h)].append(i)
    return cols


def _cell(row, cols, name, nth=0) -> str:
    idx = cols.get(name, [])
    if len(idx) <= nth or idx[nth] >= len(row):
        return ""
    return row[idx[nth]]


# ---------------------------------------------------------------- the report


def _account(rows: list[list[str]]) -> Account:
    acc = Account()
    for row in rows[:40]:
        texts = [c for c in row if c]
        if len(texts) < 2:
            continue
        label, value = texts[0].rstrip(":").lower(), texts[1]
        if label == "name":
            acc.name = value[:80]
        elif label == "company":
            acc.company = value[:80]
        elif label == "account":
            # "12345678 (USD, FTMO-Server, real, Hedge)"
            m = re.match(r"^\s*(\d+)\s*(?:\((.*)\))?", value)
            if m:
                acc.login = m.group(1)
                parts = [p.strip() for p in (m.group(2) or "").split(",")]
                if parts and re.fullmatch(r"[A-Z]{3}", parts[0] or ""):
                    acc.currency = parts[0]
                if len(parts) > 1:
                    acc.server = parts[1][:80]
                if len(parts) > 2:
                    acc.kind = parts[2].lower()[:10]
    return acc


def _sections(rows):
    """{section name: (header row, data rows)}; the first occurrence of each."""
    out, current, header, data = {}, None, None, []
    for row in rows:
        name = _section_of(row)
        if name:
            if current and header is not None and current not in out:
                out[current] = (header, data)
            current, header, data = name, None, []
            continue
        if current is None:
            continue
        if header is None:
            if sum(1 for c in row if c) >= 3:
                header = row
            continue
        data.append(row)
    if current and header is not None and current not in out:
        out[current] = (header, data)
    return out


def _from_positions(header, data) -> list[ClosedTrade]:
    cols = _columns(header)
    if len(cols.get("time", [])) < 2 or "position" not in cols:
        return []
    trades = []
    for row in data:
        opened = server_time(_cell(row, cols, "time", 0))
        closed = server_time(_cell(row, cols, "time", 1))
        kind = _cell(row, cols, "type").lower()
        if opened is None or closed is None or kind not in ("buy", "sell"):
            continue
        vol = number(_cell(row, cols, "volume"))
        p_open = number(_cell(row, cols, "price", 0))
        p_close = number(_cell(row, cols, "price", 1))
        profit = number(_cell(row, cols, "profit"))
        if None in (vol, p_open, p_close, profit):
            continue
        sl = number(_cell(row, cols, "s/l"))
        tp = number(_cell(row, cols, "t/p"))
        trades.append(ClosedTrade(
            position=_cell(row, cols, "position") or _cell(row, cols, "ticket"),
            symbol=_cell(row, cols, "symbol"),
            direction="long" if kind == "buy" else "short",
            volume=vol, open_time=opened, open_price=p_open, close_time=closed, close_price=p_close,
            stop_loss=sl if sl else None, take_profit=tp if tp else None,
            commission=number(_cell(row, cols, "commission")) or Decimal(0),
            swap=number(_cell(row, cols, "swap")) or Decimal(0),
            fee=number(_cell(row, cols, "fee")) or Decimal(0),
            profit=profit, comment=_cell(row, cols, "comment")[:200],
        ))  # fmt: skip
    return trades


def _from_deals(header, data, acc: Account) -> list[ClosedTrade]:
    """Rebuilds trades from in / out deals, oldest first per symbol and side (FIFO)."""
    cols = _columns(header)
    open_legs: dict[tuple[str, str], deque] = defaultdict(deque)
    trades = []
    for row in data:
        t = server_time(_cell(row, cols, "time"))
        kind = _cell(row, cols, "type").lower()
        if t is None:
            continue
        if kind == "balance":
            amount = number(_cell(row, cols, "profit"))
            if acc.initial_balance is None and amount and amount > 0:
                acc.initial_balance = amount
            continue
        if kind not in ("buy", "sell"):
            continue
        direction = _cell(row, cols, "direction").lower()
        sym = _cell(row, cols, "symbol")
        vol = number(_cell(row, cols, "volume")) or Decimal(0)
        price = number(_cell(row, cols, "price"))
        costs = {k: number(_cell(row, cols, k)) or Decimal(0) for k in ("commission", "swap", "fee")}
        profit = number(_cell(row, cols, "profit")) or Decimal(0)
        ticket = _cell(row, cols, "deal")
        if direction == "in":
            open_legs[(sym, kind)].append({"time": t, "price": price, "vol": vol, "ticket": ticket, **costs})
            continue
        if direction not in ("out", "inout", "out by"):
            continue
        side = "buy" if kind == "sell" else "sell"  # an out deal closes the opposite side
        queue = open_legs[(sym, side)]
        left, legs = vol, []
        while left > 0 and queue:
            leg = queue[0]
            take = min(left, leg["vol"])
            legs.append((leg, take))
            leg["vol"] -= take
            left -= take
            if leg["vol"] <= 0:
                queue.popleft()
        if not legs:
            continue
        qty = sum(q for _, q in legs)
        entry_cost = sum((Decimal(0) + leg["commission"] for leg, _ in legs), Decimal(0))
        trades.append(ClosedTrade(
            position=legs[0][0]["ticket"], symbol=sym, direction="long" if side == "buy" else "short", volume=qty,
            open_time=legs[0][0]["time"], open_price=sum(leg["price"] * q for leg, q in legs) / qty,
            close_time=t, close_price=price, stop_loss=None, take_profit=None,
            commission=costs["commission"] + entry_cost, swap=costs["swap"], fee=costs["fee"], profit=profit,
        ))  # fmt: skip
    return trades


def _initial_balance(header, data) -> Decimal | None:
    cols = _columns(header)
    for row in data:
        if _cell(row, cols, "type").lower() == "balance":
            amount = number(_cell(row, cols, "profit"))
            if amount and amount > 0:
                return amount
    return None


def parse(data: bytes, filename: str) -> Report:
    if len(data) > MAX_BYTES:
        raise ReportError("The report is over 20 MB.")
    name = filename.lower()
    if name.endswith((".xlsx", ".xlsm")) or data[:2] == b"PK":
        rows = xlsx_rows(data)
    elif name.endswith((".htm", ".html")) or b"<" in data[:400] or data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        rows = html_rows(data)
    else:
        raise ReportError("Upload the report as HTML or Excel (MT5: History tab, right-click, Report).")
    sections = _sections(rows)
    if "positions" not in sections and "deals" not in sections:
        raise ReportError("This doesn't look like an MT5 history report (no Positions or Deals table).")
    report = Report(account=_account(rows))
    if "deals" in sections:
        report.account.initial_balance = _initial_balance(*sections["deals"])
    if "positions" in sections:
        report.trades = _from_positions(*sections["positions"])
        report.source = "positions"
    if not report.trades and "deals" in sections:
        report.trades = _from_deals(*sections["deals"], report.account)
        report.source = "deals"
        report.warnings.append("Trades were rebuilt from deals: stop-loss and take-profit aren't in that table.")
    if "open positions" in sections:
        report.open_positions = sum(1 for r in sections["open positions"][1] if server_time(r[0] if r else ""))
    if not report.account.login:
        report.warnings.append("The account number wasn't found in the report header.")
    return report


# ---------------------------------------------------------------- symbols

ALIASES = {
    "US30": ["US30", "DJI", "DJ30", "WS30", "DOW", "USA30"],
    "NAS100": ["NAS100", "USTEC", "US100", "NDX", "NDX100", "NAS"],
    "SPX500": ["SPX500", "US500", "SPX", "SP500"],
    "GER40": ["GER40", "DE40", "GER30", "DAX40", "DAX", "DE30"],
    "UK100": ["UK100", "FTSE", "FTSE100"],
    "JP225": ["JP225", "JPN225", "NIKKEI", "N225"],
}
SUFFIXES = ("CASH", "PRO", "RAW", "ECN", "STD", "MICRO", "MINI", "I", "M", "Z", "X", "C", "R")


def symbol_candidates(raw: str) -> list[str]:
    """Catalog symbols to try for a broker's symbol (EURUSD.m, XAUUSDm, US30.cash, NAS100+, ...)."""
    s = raw.upper().strip()
    base = re.split(r"[._#+\-!]", s)[0] or s
    out = [s, base]
    for suf in SUFFIXES:
        if base.endswith(suf) and len(base) - len(suf) >= 3:
            out.append(base[: -len(suf)])
    for names in ALIASES.values():
        if any(c in names for c in out):
            out.extend(names)
    seen, result = set(), []
    for c in out:
        if c and c not in seen:
            seen.add(c)
            result.append(c)
    return result


# ---------------------------------------------------------------- into the journal


def _instrument(raw: str, cache: dict):
    from apps.instruments.models import Instrument

    if raw in cache:
        return cache[raw]
    found = None
    for cand in symbol_candidates(raw):
        found = Instrument.objects.filter(symbol=cand, status=Instrument.Status.ACTIVE).order_by("provider").first()
        if found:
            break
    cache[raw] = found
    return found


def import_report(owner, report: Report, utc_offset_minutes: int, *, dry_run: bool = False) -> dict:
    """Adds the report's closed trades to the owner's journal. Trades already imported are skipped."""
    from django.db import transaction

    from apps.core.ids import new_id

    from .models import JournalExecution, JournalTrade, TradingAccount
    from .sync import trading_session_at

    acc = report.account
    login = acc.login or "unknown"
    shift = utc_offset_minutes * 60
    instruments: dict = {}
    existing = set(
        JournalTrade.objects.filter(owner=owner, source=JournalTrade.Source.IMPORTED, external_id__startswith=f"mt5:{login}:").values_list(
            "external_id", flat=True
        )
    )
    new, duplicates, unmatched = [], 0, set()
    for t in report.trades:
        ext = f"mt5:{login}:{t.position}"
        if ext in existing:
            duplicates += 1
            continue
        existing.add(ext)
        inst = _instrument(t.symbol, instruments)
        if inst is None:
            unmatched.add(t.symbol)
        new.append((t, ext, inst))

    summary = {
        "account": {"login": acc.login, "name": acc.name, "company": acc.company, "server": acc.server, "currency": acc.currency,
                    "type": acc.kind, "initialBalance": float(acc.initial_balance) if acc.initial_balance is not None else None},
        "newTrades": len(new),
        "duplicates": duplicates,
        "openPositionsSkipped": report.open_positions,
        "unmatchedSymbols": sorted(unmatched),
        "netProfit": float(sum((t.net for t, _, _ in new), Decimal(0))),
        "from": min((t.open_time - shift for t, _, _ in new), default=None),
        "to": max((t.close_time - shift for t, _, _ in new), default=None),
        "source": report.source,
        "warnings": report.warnings + ([] if acc.currency == "USD" else [
            f"The account is in {acc.currency}: its trades show in their own currency and aren't added to USD figures."
        ]),
    }  # fmt: skip
    if dry_run or not new:
        return summary

    with transaction.atomic():
        account, created = TradingAccount.objects.get_or_create(
            owner=owner, key=f"mt5-{login}"[:64],
            defaults={
                "name": f"MT5 {login}" + (f" · {acc.server}" if acc.server else ""),
                "type": TradingAccount.Type.LIVE if acc.kind == "real" else TradingAccount.Type.DEMO,
                "broker": (acc.company or acc.server)[:80], "currency": acc.currency, "initial_balance": acc.initial_balance,
            },
        )  # fmt: skip
        if not created and account.initial_balance is None and acc.initial_balance is not None:
            account.initial_balance = acc.initial_balance
            account.save(update_fields=["initial_balance", "updated_at"])
        for t, ext, inst in new:
            opened, closed = t.open_time - shift, t.close_time - shift
            sign = 1 if t.direction == "long" else -1
            move = (t.close_price - t.open_price) * sign
            # Money per unit of price for this trade's size, from the broker's own profit: no contract tables.
            per_unit = t.profit / move if move != 0 and t.profit != 0 else None
            risk = abs(t.open_price - t.stop_loss) * per_unit if per_unit and per_unit > 0 and t.stop_loss else None
            trade = JournalTrade.objects.create(
                owner=owner, key=new_id(), account=account, source=JournalTrade.Source.IMPORTED, external_id=ext,
                instrument=inst, symbol=(inst.symbol if inst else t.symbol)[:32], asset_class=inst.asset_class if inst else "",
                direction=t.direction, status=JournalTrade.Status.CLOSED, trading_session=trading_session_at(opened),
                entry_time=opened, exit_time=closed, entry_price=t.open_price, exit_price=t.close_price, quantity=t.volume, entries=1,
                stop_loss=t.stop_loss, take_profit=t.take_profit, risk_amount=risk,
                gross_pnl=t.profit, commission=-t.commission, swap=-t.swap, other_costs=-t.fee, net_pnl=t.net,
                currency=acc.currency, pnl_is_manual=False, tags=["mt5"] + ([t.symbol] if inst and inst.symbol != t.symbol else []),
                entry_reason=t.comment,
            )  # fmt: skip
            JournalExecution.objects.bulk_create([
                JournalExecution(trade=trade, kind="entry", price=t.open_price, quantity=t.volume, time=opened),
                JournalExecution(trade=trade, kind="exit", price=t.close_price, quantity=t.volume, time=closed,
                                 commission=-t.commission, fees=-t.fee),
            ])  # fmt: skip
        summary["accountId"] = account.key
    return summary
