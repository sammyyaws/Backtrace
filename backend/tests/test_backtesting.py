"""Backtesting: sessions (account required, private), the execution engine, statistics."""

import time
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.backtesting import engine
from apps.backtesting.models import MAX_SYMBOLS, BacktestPosition, BacktestSession
from apps.instruments.models import Instrument

from .conftest import login

BTC, ETH, USDJPY = "binance:BTCUSDT", "binance:ETHUSDT", "dukascopy:USDJPY"
START = 1_700_000_040  # 2023-11-14, on a minute
M = 60
API = "/api/backtesting/sessions/"


class FakeMarket:
    """1m bars: a flat price per instrument, with chosen bars overridden. Daily bars for has_history."""

    def __init__(self):
        self.base = {BTC: Decimal(100), ETH: Decimal(2000), USDJPY: Decimal(150)}
        self.bars: dict[tuple[str, int], tuple] = {}
        self.empty: set[str] = set()

    def set(self, instrument_id, t, o, h, low, c):
        self.bars[(instrument_id, t)] = tuple(Decimal(str(x)) for x in (o, h, low, c))

    def bar(self, iid, t):
        if (iid, t) in self.bars:
            o, h, low, c = self.bars[(iid, t)]
        else:
            # flat at the close of the latest overridden bar before t, else the base price
            prior = [k[1] for k in self.bars if k[0] == iid and k[1] < t]
            p = self.bars[(iid, max(prior))][3] if prior else self.base[iid]
            o = h = low = c = p
        return {"time": t, "open": float(o), "high": float(h), "low": float(low), "close": float(c)}

    def get_candles(self, instrument, timeframe, *, start=None, end=None, limit=500, **_):
        iid = instrument.id
        if iid in self.empty:
            return {"candles": [], "partial": False}
        step = {"1m": M, "1D": 86_400}[timeframe]
        end = end if end is not None else int(time.time())
        start = start if start is not None else end - (limit - 1) * step
        times = range(start - start % step, end + 1, step)
        return {"candles": [self.bar(iid, t) for t in times if t >= START - 30 * 86_400][-limit:], "partial": False}


@pytest.fixture
def market(monkeypatch, db):
    for iid, symbol, cls, tick in [
        (BTC, "BTCUSD", "crypto", "0.01"),
        (ETH, "ETHUSD", "crypto", "0.01"),
        (USDJPY, "USDJPY", "forex", "0.001"),
    ]:
        Instrument.objects.update_or_create(
            id=iid,
            defaults={
                "symbol": symbol, "provider_symbol": iid.split(":")[1], "name": symbol, "asset_class": cls,
                "exchange": iid.split(":")[0], "provider": iid.split(":")[0], "price_precision": 3, "tick_size": tick,
                "trading_session": "24x7", "status": "active",
            },
        )  # fmt: skip
    fake = FakeMarket()
    monkeypatch.setattr(engine.market, "get_candles", fake.get_candles)
    monkeypatch.setattr(engine.market, "max_candles", lambda: 5000)
    return fake


def new_session(client, **overrides):
    body = {"name": "London breakouts", "symbols": [{"instrumentId": BTC, "timeframe": "1H"}, {"instrumentId": ETH}], "startTime": START}
    return client.post(API, {**body, **overrides}, format="json")


def make(client, **kw):
    res = new_session(client, **kw)
    assert res.status_code == 201, res.content
    return res.json()["id"]


def order(client, sid, at, oid, **kw):
    body = {"id": oid, "at": at, "instrumentId": BTC, "type": "market", "side": "buy", "quantity": "1", **kw}
    return client.post(f"{API}{sid}/orders/", body, format="json")


def ok(res, code=200):
    assert res.status_code == code, res.content
    return res.json()


# -------------------------------------------------------------------- sessions


@pytest.mark.django_db
def test_an_account_is_required(client):
    assert client.get(API).status_code == 401
    assert new_session(client).status_code == 401


def test_create_list_and_settings(auth_client, market):
    s = ok(new_session(auth_client, step="15m", startingBalance=25000, leverage=50, description="Range days"), 201)
    assert s["status"] == "draft" and s["currentTime"] == START and s["processedUntil"] == START
    assert s["symbols"] == [
        {"instrumentId": BTC, "timeframe": "1H", "spread": None},
        {"instrumentId": ETH, "timeframe": "1H", "spread": None},
    ]
    assert s["startingBalance"] == 25000 and s["balance"] == 25000 and s["leverage"] == 50 and s["currency"] == "USD"
    sid = s["id"]
    assert [x["id"] for x in ok(auth_client.get(API))] == [sid]

    # the clock only moves forward through advance; saving it can only step back
    assert ok(auth_client.patch(f"{API}{sid}/", {"currentTime": START + 86_400}, format="json"))["currentTime"] == START
    ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 86_400}, format="json"))
    s = ok(auth_client.get(f"{API}{sid}/"))
    assert s["currentTime"] == s["processedUntil"] == START + 86_400 and s["status"] == "in_progress"
    assert ok(auth_client.patch(f"{API}{sid}/", {"currentTime": START + 3600}, format="json"))["currentTime"] == START + 3600

    assert ok(auth_client.post(f"{API}{sid}/pause/"))["status"] == "paused"
    assert ok(auth_client.post(f"{API}{sid}/open/"))["status"] == "in_progress"
    assert ok(auth_client.post(f"{API}{sid}/archive/"))["status"] == "archived"
    assert ok(auth_client.get(API)) == [] and len(ok(auth_client.get(API + "?archived=1"))) == 1
    assert auth_client.delete(f"{API}{sid}/").status_code == 204


def test_validation(auth_client, market):
    def errors(**kw):
        res = new_session(auth_client, **kw)
        assert res.status_code == 400, res.content
        return res.json()

    assert "symbols" in errors(symbols=[])
    assert "symbols" in errors(symbols=[{"instrumentId": "nowhere:X"}])
    assert "symbols" in errors(symbols=[{"instrumentId": BTC}, {"instrumentId": BTC}])
    assert "symbols" in errors(symbols=[{"instrumentId": BTC}] * (MAX_SYMBOLS + 1))
    assert "startTime" in errors(startTime=int(time.time()) + 3600)
    assert "startTime" in errors(startTime=100)
    assert "endTime" in errors(endTime=START - 1)
    assert "step" in errors(step="7m")
    assert "speed" in errors(speed="7")
    assert "name" in errors(name="  ")
    assert "currency" in errors(currency="EUR")
    market.empty.add(ETH)
    assert "No history" in errors()["startTime"][0]


def test_sessions_are_private(auth_client, make_user, market):
    sid = make(auth_client)
    other = make_user(email="other@example.com", name="Other")
    c = APIClient()
    login(c, other.email)
    assert c.get(API).json() == []
    for res in (
        c.get(f"{API}{sid}/"),
        c.patch(f"{API}{sid}/", {"name": "mine"}, format="json"),
        c.get(f"{API}{sid}/state/"),
        order(c, sid, START, "x1"),
        c.delete(f"{API}{sid}/"),
    ):
        assert res.status_code == 404
    assert BacktestSession.objects.get(key=sid).name == "London breakouts"


# -------------------------------------------------------------------- fills


def test_market_order_fills_at_the_ask_and_tracks_pnl(auth_client, market):
    sid = make(auth_client, commissionPerLot="1.5")
    st = ok(order(auth_client, sid, START, "o1", quantity="2"))
    (p,) = st["positions"]
    # bid 100, crypto spread 0.02% -> ask 100.02
    assert p["trade"] == 1 and p["side"] == "buy" and p["entryPrice"] == pytest.approx(100.02) and p["remaining"] == 2
    assert st["account"]["balance"] == pytest.approx(10_000 - 3)  # commission 1.5 x 2 lots
    assert p["unrealizedPnl"] == pytest.approx(-0.04)
    assert st["events"][0]["kind"] == "filled"

    # price moves up; unrealized follows at the clock only
    market.set(BTC, START + 5 * M, 100, 110, 100, 110)
    st = ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 10 * M}, format="json"))
    assert st["positions"][0]["unrealizedPnl"] == pytest.approx((110 - 100.02) * 2)
    assert st["account"]["equity"] == pytest.approx(9997 + (110 - 100.02) * 2)

    st = ok(auth_client.post(f"{API}{sid}/trades/1/close/", {"at": START + 10 * M}, format="json"))
    assert st["positions"] == []
    assert st["account"]["balance"] == pytest.approx(10_000 - 6 + (110 - 100.02) * 2)


def test_stop_loss_take_profit_gaps_and_ambiguous_bars(auth_client, market):
    sid = make(auth_client)
    ok(order(auth_client, sid, START, "a", stopLoss="95", takeProfit="120"))  # 1
    ok(order(auth_client, sid, START, "b", stopLoss="95", takeProfit="120"))  # 2 (hedging: several per symbol)
    ok(order(auth_client, sid, START, "c", side="sell", stopLoss="130", takeProfit="90"))  # 3
    # a bar that gaps down through 95: longs stop out at the open (93), not at 95
    market.set(BTC, START + 3 * M, 93, 94, 92, 93)
    st = ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 4 * M}, format="json"))
    assert [e["kind"] for e in st["events"]] == ["stop_loss", "stop_loss"]
    assert [p["trade"] for p in st["positions"]] == [3]
    trades = {t["trade"]: t for t in ok(auth_client.get(f"{API}{sid}/trades/"))}
    assert trades[1]["exitPrice"] == 93 and trades[1]["closedAt"] == START + 4 * M
    assert trades[1]["netPnl"] == pytest.approx(93 - 100.02)
    assert trades[1]["rMultiple"] == pytest.approx((93 - 100.02) / (100.02 - 95))

    # a bar reaching both the short's stop (130, on the ask) and target (90): the stop is taken
    market.set(BTC, START + 6 * M, 100, 131, 85, 100)
    st = ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 7 * M}, format="json"))
    assert st["events"][0]["kind"] == "stop_loss" and st["positions"] == []
    assert trades[3]["entryPrice"] == 100  # sells fill at the bid
    t3 = {t["trade"]: t for t in ok(auth_client.get(f"{API}{sid}/trades/"))}[3]
    assert t3["exitPrice"] == pytest.approx(130)


def test_pending_orders_trigger_only_when_reached(auth_client, market):
    sid = make(auth_client, slippageTicks=2)
    # buy limit below the ask, sell stop below the bid
    ok(order(auth_client, sid, START, "lim", type="limit", price="98", takeProfit="105"))
    ok(order(auth_client, sid, START, "stp", type="stop", side="sell", price="97"))
    st = ok(auth_client.get(f"{API}{sid}/state/"))
    assert {o["id"] for o in st["orders"]} == {"lim", "stp"} and st["positions"] == []

    # wrong sides are refused
    assert order(auth_client, sid, START, "bad1", type="limit", price="101").status_code == 400
    assert order(auth_client, sid, START, "bad2", type="stop", price="99").status_code == 400

    # bid low 97.97 -> ask low 97.99 reaches the 98 limit; bid low also reaches the 97 sell stop? no
    market.set(BTC, START + 2 * M, 99, 99, 97.97, 98.5)
    st = ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 5 * M}, format="json"))
    assert [e["kind"] for e in st["events"]] == ["filled"]
    (p,) = st["positions"]
    assert p["entryPrice"] == 98 and p["takeProfit"] == 105

    # the sell stop fills at 97 minus 2 ticks of slippage
    market.set(BTC, START + 8 * M, 98, 98, 96, 96.5)
    st = ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 9 * M}, format="json"))
    sell = next(p for p in st["positions"] if p["side"] == "sell")
    assert sell["entryPrice"] == pytest.approx(96.98) and st["orders"] == []

    # cancel and modify
    ok(order(auth_client, sid, START + 9 * M, "lim2", type="limit", price="90"))
    ok(auth_client.patch(f"{API}{sid}/orders/lim2/", {"at": START + 9 * M, "price": "91"}, format="json"))
    st = ok(auth_client.delete(f"{API}{sid}/orders/lim2/?at={START + 9 * M}"))
    assert st["orders"] == []


def test_partial_close_add_and_modify(auth_client, market):
    sid = make(auth_client)
    ok(order(auth_client, sid, START, "o1", quantity="3", stopLoss="90"))
    market.set(BTC, START + M, 100, 110, 100, 110)
    at = START + 2 * M
    st = ok(auth_client.post(f"{API}{sid}/trades/1/close/", {"at": at, "quantity": "1", "requestId": "c1"}, format="json"))
    assert st["positions"][0]["remaining"] == 2
    # repeating the request closes nothing more
    st = ok(auth_client.post(f"{API}{sid}/trades/1/close/", {"at": at, "quantity": "1", "requestId": "c1"}, format="json"))
    assert st["positions"][0]["remaining"] == 2
    assert auth_client.post(f"{API}{sid}/trades/1/close/", {"at": at, "quantity": "5"}, format="json").status_code == 400

    # add to the trade: the average entry moves
    st = ok(order(auth_client, sid, at, "add", quantity="2", addTo=1))
    (p,) = st["positions"]
    assert p["remaining"] == 4 and p["entryPrice"] == pytest.approx((100.02 * 2 + 110.02 * 2) / 4)

    # move the stop: must stay below the bid
    assert auth_client.patch(f"{API}{sid}/trades/1/", {"at": at, "stopLoss": "111"}, format="json").status_code == 400
    st = ok(auth_client.patch(f"{API}{sid}/trades/1/", {"at": at, "stopLoss": "105", "setup": "Breakout"}, format="json"))
    assert st["positions"][0]["stopLoss"] == 105

    trade = ok(auth_client.get(f"{API}{sid}/trades/"))[0]
    assert [e["kind"] for e in trade["executions"]] == ["entry", "exit", "entry"]
    assert trade["setup"] == "Breakout" and trade["initialStopLoss"] == 90


def test_repeated_order_requests_fill_once(auth_client, market):
    sid = make(auth_client)
    ok(order(auth_client, sid, START, "same"))
    ok(order(auth_client, sid, START, "same"))
    assert BacktestPosition.objects.filter(session__key=sid).count() == 1


def test_no_trading_on_candles_already_seen(auth_client, market):
    sid = make(auth_client)
    ok(auth_client.post(f"{API}{sid}/advance/", {"to": START + 3600}, format="json"))
    ok(auth_client.patch(f"{API}{sid}/", {"currentTime": START}, format="json"))  # step back to review
    res = order(auth_client, sid, START, "late")
    assert res.status_code == 400 and "looking back" in res.json()["detail"]
    res = auth_client.post(f"{API}{sid}/advance/", {"to": START + 60}, format="json")
    assert res.status_code == 400


def test_margin_and_sizes(auth_client, market):
    sid = make(auth_client, leverage=1)
    res = order(auth_client, sid, START, "big", quantity="200")  # $20,004 at 1:1 on $10,000
    assert res.status_code == 400 and "margin" in res.json()["detail"]
    assert order(auth_client, sid, START, "tiny", quantity="0.00001").status_code == 400
    ok(order(auth_client, sid, START, "fits", quantity="50"))


def test_pnl_in_another_currency_is_converted(auth_client, market):
    sid = make(auth_client, symbols=[{"instrumentId": USDJPY, "spread": "0"}])
    ok(order(auth_client, sid, START, "fx", instrumentId=USDJPY, quantity="1"))
    market.set(USDJPY, START + M, 150, 150.15, 150, 150.15)
    st = ok(auth_client.post(f"{API}{sid}/trades/1/close/", {"at": START + 2 * M}, format="json"))
    # 0.15 JPY x 100,000 = 15,000 JPY = $100 at 150.15
    assert st["account"]["balance"] == pytest.approx(10_000 + 15_000 / 150.15)


# -------------------------------------------------------------------- results


def test_statistics_and_completion(auth_client, market):
    sid = make(auth_client)
    t = START
    for i, exit_price in enumerate([110, 95, 90, 120]):
        ok(order(auth_client, sid, t, f"o{i}", stopLoss="80"))
        market.set(BTC, t + M, exit_price, exit_price, exit_price, exit_price)
        t += 2 * M
        ok(auth_client.post(f"{API}{sid}/trades/{i + 1}/close/", {"at": t}, format="json"))
        market.set(BTC, t, 100, 100, 100, 100)
        t += M

    s = ok(auth_client.get(f"{API}{sid}/statistics/"))
    nets = [110 - 100.02, 95 - 100.02, 90 - 100.02, 120 - 100.02]
    assert s["totalTrades"] == 4 and s["winningTrades"] == 2 and s["losingTrades"] == 2 and s["winRate"] == 50
    assert s["netProfit"] == pytest.approx(sum(nets))
    assert s["profitFactor"] == pytest.approx((nets[0] + nets[3]) / -(nets[1] + nets[2]))
    assert s["maxConsecutiveLosses"] == 2 and s["maxConsecutiveWins"] == 1
    assert s["maxDrawdown"] == pytest.approx(nets[1] + nets[2])
    assert s["largestWin"] == pytest.approx(nets[3]) and s["largestLoss"] == pytest.approx(nets[2])

    curve = ok(auth_client.get(f"{API}{sid}/balance-curve/"))
    assert curve[0]["balance"] == 10_000 and curve[-1]["balance"] == pytest.approx(10_000 + sum(nets))

    # completing closes what's open and makes the session read-only
    ok(order(auth_client, sid, t, "open-at-end"))
    ok(order(auth_client, sid, t, "pending", type="limit", price="50"))
    st = ok(auth_client.post(f"{API}{sid}/complete/"))
    assert st["session"]["status"] == "completed" and st["positions"] == [] and st["orders"] == []
    assert order(auth_client, sid, t, "after").status_code == 400
    assert auth_client.patch(f"{API}{sid}/", {"leverage": 5}, format="json").status_code == 400
    assert ok(auth_client.post(f"{API}{sid}/reopen/"))["status"] == "paused"


def test_quote_for_the_order_ticket(auth_client, market):
    sid = make(auth_client)
    q = ok(auth_client.get(f"{API}{sid}/quote/?instrumentId={BTC}"))
    assert q["bid"] == 100 and q["ask"] == pytest.approx(100.02) and q["contractSize"] == 1 and q["quoteCurrency"] == "USD"
    assert auth_client.get(f"{API}{sid}/quote/?instrumentId=binance:NOPE").status_code == 400
