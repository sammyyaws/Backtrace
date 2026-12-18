"""Trading journal: backtest sync, manual trades and P/L, documentation, screenshots, analytics, reports."""

import io

import pytest
from PIL import Image
from rest_framework.test import APIClient

from apps.journal.models import AuditEntry, JournalTrade

from .conftest import login
from .fake_market import BTC, START, M
from .test_backtesting import API, make, ok, order

J = "/api/journal/"


@pytest.fixture(autouse=True)
def _media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


def png(w=40, h=20) -> io.BytesIO:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (10, 120, 140)).save(buf, "PNG")
    buf.seek(0)
    buf.name = "chart.png"
    return buf


def manual(client, **kw):
    body = {"symbol": "XYZ", "direction": "long", "executions": [], **kw}
    return client.post(J + "trades/", body, format="json")


# -------------------------------------------------------------------- backtest sync


def test_backtest_trades_flow_into_the_journal(auth_client, market):
    sid = make(auth_client, strategy="London breakout")
    ok(order(auth_client, sid, START, "o1", stopLoss="95", takeProfit="120", setup="Breakout"))
    (t,) = ok(auth_client.get(J + "trades/?source=backtest"))["results"]
    assert t["status"] == "open" and t["direction"] == "long" and t["backtestSessionId"] == sid and t["backtestTrade"] == 1
    assert t["strategy"] == "London breakout" and t["setup"] == "Breakout" and t["netPnl"] is None

    market.set(BTC, START + 2 * M, 100, 112, 99, 110)
    ok(auth_client.post(f"{API}{sid}/trades/1/close/", {"at": START + 4 * M}, format="json"))
    t = ok(auth_client.get(J + f"trades/{t['id']}/"))
    assert t["status"] == "closed" and t["netPnl"] == pytest.approx(110 - 100.02)
    assert t["rMultiple"] == pytest.approx((110 - 100.02) / (100.02 - 95))
    assert t["mfe"] == pytest.approx(112 - 100.02) and t["mae"] == pytest.approx(100.02 - 99)
    assert [e["kind"] for e in t["executions"]] == ["entry", "exit"] and t["executions"][0]["fromBacktest"]

    # importing again changes nothing
    assert ok(auth_client.post(J + "imports/backtesting/", {}, format="json"))["trades"] == 1
    assert JournalTrade.objects.filter(source="backtest").count() == 1

    # documentation can be written; the backtest's facts can't be changed
    res = auth_client.patch(J + f"trades/{t['id']}/", {"netPnl": "999"}, format="json")
    assert res.status_code == 400
    t2 = ok(auth_client.patch(J + f"trades/{t['id']}/", {"higherTimeframeBias": "Bullish H4", "confluence": "VWAP"}, format="json"))
    assert t2["higherTimeframeBias"] == "Bullish H4"
    assert auth_client.delete(J + f"trades/{t['id']}/").status_code == 400

    # deleting the session keeps the journal trade (its link goes)
    assert auth_client.delete(f"{API}{sid}/").status_code == 204
    t3 = ok(auth_client.get(J + f"trades/{t['id']}/"))
    assert t3["backtestSessionId"] is None and t3["netPnl"] == pytest.approx(110 - 100.02)


# -------------------------------------------------------------------- manual trades


def test_manual_trade_with_several_entries_and_exits(auth_client, db):
    execs = [
        {"kind": "entry", "price": "10", "quantity": "1", "time": 1000, "commission": "1"},
        {"kind": "entry", "price": "11", "quantity": "1", "time": 1100},
        {"kind": "entry", "price": "12", "quantity": "2", "time": 1200},
        {"kind": "exit", "price": "13", "quantity": "1", "time": 2000},
        {"kind": "exit", "price": "14", "quantity": "3", "time": 2100, "commission": "1"},
    ]
    t = ok(manual(auth_client, executions=execs, stopLoss="9", strategyId=None), 201)
    assert t["entryPrice"] == pytest.approx(11.25) and t["exitPrice"] == pytest.approx(13.75) and t["quantity"] == 4
    assert t["status"] == "closed" and t["entries"] == 3
    assert t["grossPnl"] == pytest.approx(10) and t["netPnl"] == pytest.approx(8)
    assert t["riskAmount"] == pytest.approx(2.25 * 4) and t["rMultiple"] == pytest.approx(8 / 9)
    assert t["source"] == "manual" and not t["pnlIsManual"]

    bad = manual(auth_client, executions=[{"kind": "exit", "price": "1", "quantity": "1", "time": 1}])
    assert bad.status_code == 400


def test_open_then_close_and_audit(auth_client, db):
    t = ok(manual(auth_client, direction="short", executions=[{"kind": "entry", "price": "50", "quantity": "2", "time": 1000}]), 201)
    assert t["status"] == "open" and t["netPnl"] is None
    t = ok(auth_client.post(J + f"trades/{t['id']}/close/", {"price": "45", "time": 3000}, format="json"))
    assert t["status"] == "closed" and t["netPnl"] == pytest.approx(10) and t["exitTime"] == 3000
    assert t["rMultiple"] is None  # no stop, no risk: not made up
    assert AuditEntry.objects.filter(trade__key=t["id"]).exists()
    assert ok(auth_client.get(J + f"trades/{t['id']}/audit/"))[0]["changes"]["status"] == ["open", "closed"]


def test_typed_in_result(auth_client, db):
    res = manual(auth_client, pnlIsManual=True, status="closed")
    assert res.status_code == 400 and "netPnl" in res.json()
    t = ok(manual(auth_client, pnlIsManual=True, status="closed", netPnl="-40", riskAmount="20", entryTime=5000), 201)
    assert t["netPnl"] == -40 and t["rMultiple"] == -2 and t["pnlIsManual"]
    assert manual(auth_client, source="backtest").status_code == 400


# -------------------------------------------------------------------- documentation


def test_emotions_mistakes_review_and_notes(auth_client, db):
    t = ok(manual(auth_client, pnlIsManual=True, status="closed", netPnl="50", entryTime=5000), 201)
    tid = t["id"]
    ok(
        auth_client.post(
            J + f"trades/{tid}/emotions/",
            {"name": "Greedy", "phase": "during", "intensity": 4, "description": "Held too long"},
            format="json",
        ),
        201,
    )
    assert (
        auth_client.post(J + f"trades/{tid}/emotions/", {"name": "Calm", "phase": "before", "intensity": 9}, format="json").status_code
        == 400
    )
    cats = ok(auth_client.get(J + "mistake-categories/"))
    late = next(c for c in cats if c["name"] == "Late exit")
    assert late["isDefault"] and late["group"] == "management"
    ok(
        auth_client.post(
            J + f"trades/{tid}/mistakes/", {"categoryId": late["id"], "severity": "major", "lesson": "Respect TP"}, format="json"
        ),
        201,
    )
    custom = ok(auth_client.post(J + "mistake-categories/", {"name": "Traded the news", "group": "strategy"}, format="json"), 201)
    assert not custom["isDefault"]

    # rating is the trader's, not P/L: a winning trade can be rated poorly
    r = ok(
        auth_client.put(
            J + f"trades/{tid}/review/", {"entryRating": 2, "exitRating": 1, "followedPlan": False, "lessons": "Wait"}, format="json"
        )
    )
    assert r["score"] == 1.5
    assert auth_client.put(J + f"trades/{tid}/review/", {"overallRating": 6}, format="json").status_code == 400

    ok(auth_client.post(J + "notes/", {"tradeId": tid, "content": "## Why\n- liquidity sweep", "category": "entry"}, format="json"), 201)
    detail = ok(auth_client.get(J + f"trades/{tid}/"))
    assert [e["name"] for e in detail["emotions"]] == ["Greedy"] and detail["mistakes"][0]["category"] == "Late exit"
    assert detail["review"]["followedPlan"] is False and detail["notes"][0]["category"] == "entry" and detail["rating"] == 1.5

    # filters by emotion and mistake
    assert ok(auth_client.get(J + "trades/?emotion=Greedy"))["count"] == 1
    assert ok(auth_client.get(J + f"trades/?mistake={late['id']}"))["count"] == 1
    assert ok(auth_client.get(J + "trades/?emotion=Calm"))["count"] == 0


def test_session_notes_with_replay_time(auth_client, market):
    sid = make(auth_client)
    ok(
        auth_client.post(
            J + "notes/",
            {"backtestSessionId": sid, "content": "Range forming", "replayTime": START + 600, "category": "structure"},
            format="json",
        ),
        201,
    )
    ok(auth_client.post(J + "notes/", {"backtestSessionId": sid, "content": "Earlier", "replayTime": START + 60}, format="json"), 201)
    notes = ok(auth_client.get(J + f"notes/?backtestSession={sid}"))
    assert [n["content"] for n in notes] == ["Earlier", "Range forming"]
    assert ok(auth_client.get(J + "notes/?general=1")) == []


def test_screenshots_are_private_and_annotated(auth_client, make_user, market):
    sid = make(auth_client)
    ok(order(auth_client, sid, START, "o1"))
    tid = ok(auth_client.get(J + "trades/"))["results"][0]["id"]
    body = {
        "image": png(),
        "tradeId": tid,
        "backtestSessionId": sid,
        "stage": "entry",
        "chartTime": START,
        "instrumentId": BTC,
        "timeframe": "1H",
    }
    res = auth_client.post(J + "screenshots/", body, format="multipart")
    shot = ok(res, 201)
    assert shot["width"] == 40 and shot["height"] == 20 and shot["tradeId"] == tid
    img = auth_client.get(f"{J}screenshots/{shot['id']}/image/")
    assert img.status_code == 200 and img["Content-Type"] == "image/png"

    ann = [{"type": "entry_zone", "x": 0.2, "y": 0.3, "w": 0.1, "h": 2, "label": "OB"}]
    s2 = ok(auth_client.patch(J + f"screenshots/{shot['id']}/", {"annotations": ann}, format="json"))
    assert s2["annotations"][0]["h"] == 1.0 and s2["annotations"][0]["label"] == "OB"
    assert auth_client.patch(J + f"screenshots/{shot['id']}/", {"annotations": [{"type": "rocket"}]}, format="json").status_code == 400

    # Annotations sent with the upload (multipart, as JSON text)
    body = {"image": png(), "annotations": '[{"type": "stop_zone", "x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}]', "stage": "exit"}
    with_marks = ok(auth_client.post(J + "screenshots/", body, format="multipart"), 201)
    assert with_marks["annotations"][0]["type"] == "stop_zone" and with_marks["stage"] == "exit"

    not_image = io.BytesIO(b"hello")
    not_image.name = "x.png"
    assert auth_client.post(J + "screenshots/", {"image": not_image}, format="multipart").status_code == 400
    assert ok(auth_client.get(J + f"screenshots/?backtestSession={sid}"))[0]["id"] == shot["id"]

    other = make_user(email="o@example.com", name="O")
    c = APIClient()
    login(c, other.email)
    assert c.get(f"{J}screenshots/{shot['id']}/image/").status_code == 404
    assert c.get(J + f"trades/{tid}/").status_code == 404
    assert c.get(J + "trades/").json()["count"] == 0
    assert auth_client.delete(J + f"screenshots/{shot['id']}/").status_code == 204


# -------------------------------------------------------------------- labels, days, sessions


def test_strategies_setups_daily_and_market_sessions(auth_client, db):
    s = ok(
        auth_client.post(J + "strategies/", {"name": "ORB", "entryRules": "Break of the range", "timeframes": ["5m"]}, format="json"), 201
    )
    assert auth_client.post(J + "strategies/", {"name": "orb"}, format="json").status_code == 400
    setup = ok(auth_client.post(J + "setups/", {"name": "Retest", "strategyId": s["id"]}, format="json"), 201)
    t1 = ok(
        manual(auth_client, pnlIsManual=True, status="closed", netPnl="30", strategyId=s["id"], setupId=setup["id"], entryTime=86_400), 201
    )
    ok(manual(auth_client, pnlIsManual=True, status="closed", netPnl="-10", strategyId=s["id"], entryTime=2 * 86_400), 201)
    perf = ok(auth_client.get(J + f"strategies/{s['id']}/"))["performance"]
    assert perf["totalTrades"] == 2 and perf["winRate"] == 50 and perf["netProfit"] == 20

    d = ok(auth_client.post(J + "daily/", {"date": "2026-12-01", "marketOutlook": "Risk-off", "followedPlan": True}, format="json"), 201)
    assert auth_client.post(J + "daily/", {"date": "2026-12-01"}, format="json").status_code == 400
    ok(auth_client.post(J + "notes/", {"dailyId": d["id"], "content": "CPI at 13:30"}, format="json"), 201)

    ms = ok(
        auth_client.post(
            J + "sessions/", {"date": "2026-12-01", "name": "London", "type": "london", "tradeIds": [t1["id"]]}, format="json"
        ),
        201,
    )
    assert ms["tradeIds"] == [t1["id"]]
    assert ok(auth_client.get(J + f"sessions/{ms['id']}/"))["performance"]["netProfit"] == 30
    assert auth_client.post(J + "sessions/", {"date": "2026-12-01", "name": "X", "tradeIds": ["nope"]}, format="json").status_code == 400

    # deleting a trade keeps the strategy
    assert auth_client.delete(J + f"trades/{t1['id']}/").status_code == 204
    assert ok(auth_client.get(J + f"strategies/{s['id']}/"))["name"] == "ORB"


# -------------------------------------------------------------------- analytics and reports


def _sample(client):
    s = ok(client.post(J + "strategies/", {"name": "Trend"}, format="json"), 201)
    rows = [(100, 50, "london"), (-50, 50, "new_york"), (-30, None, "london"), (80, 40, "asian")]
    keys = []
    for i, (net, risk, session) in enumerate(rows):
        when = 1_765_000_000 + i * 86_400
        fields = {"riskAmount": risk, "tradingSession": session, "strategyId": s["id"], "entryTime": when, "exitTime": when + 3600}
        t = ok(manual(client, pnlIsManual=True, status="closed", netPnl=str(net), **fields), 201)
        keys.append(t["id"])
    client.post(J + f"trades/{keys[1]}/emotions/", {"name": "Fearful", "phase": "before"}, format="json")
    ok(manual(client, pnlIsManual=True, status="closed", netPnl="999", currency="EUR", entryTime=1_765_000_000), 201)
    return keys


def test_analytics(auth_client, db):
    _sample(auth_client)
    o = ok(auth_client.get(J + "analytics/overview/"))
    assert o["totalTrades"] == 4 and o["otherCurrencyTrades"] == 1  # EUR left out, not added
    assert o["netProfit"] == 100 and o["winRate"] == 50 and o["profitFactor"] == pytest.approx(180 / 80)
    assert o["maxDrawdown"] == -80 and o["averageRMultiple"] == pytest.approx((2 - 1 + 2) / 3)
    curve = ok(auth_client.get(J + "analytics/equity-curve/"))
    assert [p["cumulative"] for p in curve] == [100, 50, 20, 100]
    by = {r["key"]: r for r in ok(auth_client.get(J + "analytics/breakdown/?by=session"))}
    assert by["london"]["totalTrades"] == 2 and by["london"]["netProfit"] == 70
    assert auth_client.get(J + "analytics/breakdown/?by=moon").status_code == 400
    assert ok(auth_client.get(J + "analytics/emotions/"))[0] == {
        "emotion": "Fearful", "phase": "before", "count": 1, "averageIntensity": 3, "winRate": 0, "netProfit": -50, "averagePnl": -50,
    }  # fmt: skip
    cal = ok(auth_client.get(J + "analytics/calendar/"))
    assert len(cal) == 4 and cal[0]["netProfit"] == 100 and cal[0]["trades"] == 1
    assert ok(auth_client.get(J + "analytics/overview/?result=loss"))["totalTrades"] == 2
    assert ok(auth_client.get(J + "analytics/risk/"))["lossesBeyondOneR"] == 0


def test_reports(auth_client, db):
    _sample(auth_client)
    csv_ = auth_client.get(J + "reports/export/?type=csv")
    assert csv_.status_code == 200 and csv_.content.decode().splitlines()[0].startswith("Trade,Source,Symbol")
    assert len(csv_.content.decode().splitlines()) == 6
    xlsx = auth_client.get(J + "reports/export/?type=xlsx&session=london")
    assert xlsx.status_code == 200 and xlsx.content[:2] == b"PK"
    pdf = auth_client.get(J + "reports/export/?type=pdf&title=December")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and "attachment" in pdf["Content-Disposition"]
    assert auth_client.get(J + "reports/export/?type=doc").status_code == 400


# -------------------------------------------------------------------- backtesting extras


def test_equity_curve_and_comparison(auth_client, market):
    a = make(auth_client, name="A")
    b = make(auth_client, name="B")
    ok(order(auth_client, a, START, "o1"))
    market.set(BTC, START + 2 * M, 100, 110, 100, 110)
    ok(auth_client.post(f"{API}{a}/advance/", {"to": START + 3 * 3600}, format="json"))
    curve = ok(auth_client.get(f"{API}{a}/equity-curve/"))
    assert curve[0]["equity"] == pytest.approx(10_000 - 0.02) and curve[-1]["equity"] == pytest.approx(10_000 + 110 - 100.02, abs=0.01)
    assert curve[-1]["balance"] == 10_000
    rows = ok(auth_client.get(f"/api/backtesting/compare/?ids={a},{b}"))
    assert [r["name"] for r in rows] == ["A", "B"] and "profitFactor" in rows[0]
    assert auth_client.get(f"/api/backtesting/compare/?ids={a}").status_code == 400
