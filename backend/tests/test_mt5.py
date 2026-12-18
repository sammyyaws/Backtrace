"""MT5 history reports into the journal: parsing (HTML, Excel, deals-only), preview, import, no duplicates."""

from pathlib import Path

import pytest

from apps.instruments.models import Instrument
from apps.journal import mt5
from apps.journal.models import JournalTrade, TradingAccount

FIX = Path(__file__).parent / "fixtures" / "mt5"
URL = "/api/journal/imports/mt5/"


def upload(client, name="sample_report.html", **extra):
    with open(FIX / name, "rb") as f:
        return client.post(URL, {"file": f, "utcOffset": 120, **extra}, format="multipart")


@pytest.fixture
def eurusd(db):
    Instrument.objects.update_or_create(
        id="dukascopy:EURUSD",
        defaults={"symbol": "EURUSD", "provider_symbol": "EURUSD", "name": "EUR/USD", "asset_class": "forex", "exchange": "dukascopy",
                  "provider": "dukascopy", "price_precision": 5, "tick_size": "0.00001", "trading_session": "24x5", "status": "active"},
    )  # fmt: skip


@pytest.mark.parametrize("name", ["sample_report.html", "sample_report.xlsx", "deals_only.html"])
def test_every_layout_reads_the_same_trades(name):
    r = mt5.parse((FIX / name).read_bytes(), name)
    assert len(r.trades) == 18 and r.open_positions == 1
    assert r.account.login == "1520399" and r.account.server == "FTMO-Server" and r.account.kind == "real"
    assert r.account.currency == "USD" and r.account.initial_balance == 100_000
    assert float(sum(t.net for t in r.trades)) == pytest.approx(506.18)
    first = r.trades[0]
    assert first.symbol == "EURUSD" and first.direction == "long" and float(first.volume) == 1.5
    assert (first.stop_loss is None) == (name == "deals_only.html")


def test_symbols_with_broker_suffixes():
    assert "US30" in mt5.symbol_candidates("US30.cash")
    assert mt5.symbol_candidates("XAUUSDm")[1] == "XAUUSD"
    assert "NAS100" in mt5.symbol_candidates("USTEC")
    assert mt5.symbol_candidates("EURUSD.m")[1] == "EURUSD"


def test_not_a_report():
    with pytest.raises(mt5.ReportError):
        mt5.parse(b"<html><body>hello</body></html>", "x.html")
    with pytest.raises(mt5.ReportError):
        mt5.parse(b"just text", "x.txt")


def test_preview_then_import_then_no_duplicates(auth_client, eurusd):
    preview = upload(auth_client, dryRun="1")
    assert preview.status_code == 200, preview.content
    p = preview.json()
    assert p["dryRun"] and p["newTrades"] == 18 and p["duplicates"] == 0 and p["openPositionsSkipped"] == 1
    assert p["account"]["login"] == "1520399" and p["netProfit"] == pytest.approx(506.18)
    assert "XAUUSD" in p["unmatchedSymbols"] and "EURUSD" not in p["unmatchedSymbols"]
    assert JournalTrade.objects.count() == 0

    done = upload(auth_client)
    assert done.status_code == 201, done.content
    assert done.json()["newTrades"] == 18
    account = TradingAccount.objects.get(key="mt5-1520399")
    assert account.type == "live" and account.initial_balance == 100_000 and account.broker == "FTMO S.R.O."

    again = upload(auth_client, "sample_report.xlsx").json()
    assert again["newTrades"] == 0 and again["duplicates"] == 18
    assert JournalTrade.objects.filter(source="imported").count() == 18


def test_imported_trade_figures(auth_client, eurusd):
    upload(auth_client)
    t = JournalTrade.objects.filter(source="imported").order_by("entry_time").first()
    # Server time UTC+2 -> UTC
    assert t.entry_time == mt5.server_time("2026.11.02 09:14:11") - 7200
    assert t.instrument_id == "dukascopy:EURUSD" and t.symbol == "EURUSD" and t.trading_session == "london"
    assert float(t.gross_pnl) == -136.5 and float(t.commission) == 5.25 and float(t.swap) == 1.8
    assert float(t.net_pnl) == pytest.approx(-136.5 - 5.25 - 1.8)
    # Risk from the stop at this trade's own money per point: 0.002 * (136.5 / 0.00091) = 300
    assert float(t.risk_amount) == pytest.approx(300, rel=1e-3)
    assert float(t.r_multiple) == pytest.approx((-136.5 - 5.25 - 1.8) / 300, rel=1e-3)

    # The broker's figures can't be edited; documentation can.
    res = auth_client.patch(f"/api/journal/trades/{t.key}/", {"netPnl": "5"}, format="json")
    assert res.status_code == 400 and "broker" in str(res.json()["detail"])
    assert auth_client.patch(f"/api/journal/trades/{t.key}/", {"entryReason": "Asia sweep"}, format="json").status_code == 200

    # Analytics per account
    o = auth_client.get("/api/journal/analytics/overview/?account=mt5-1520399").json()
    assert o["totalTrades"] == 18 and o["netProfit"] == pytest.approx(506.18)


def test_bad_requests(auth_client, db):
    assert auth_client.post(URL, {}, format="multipart").status_code == 400
    assert upload(auth_client, utcOffset=99999).status_code == 400
    with open(FIX / "make_samples.py", "rb") as f:
        assert auth_client.post(URL, {"file": f}, format="multipart").status_code == 400


@pytest.mark.django_db
def test_signed_in_only(client):
    assert upload(client).status_code == 401
