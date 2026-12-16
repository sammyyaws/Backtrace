"""Data Engine: live feeds, candle aggregation and WebSocket distribution."""

import asyncio
from decimal import Decimal

import pytest
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from channels.testing.websocket import WebsocketCommunicator

from apps.marketdata.live import groups, state
from apps.marketdata.live.aggregator import Aggregator
from apps.marketdata.live.worker import Feed, FeedWorker, Target
from apps.marketdata.models import Candle, DataCoverage, FeedEvent, Provider, ProviderInstrument
from apps.marketdata.providers import registry
from apps.marketdata.providers.mock import MockAdapter
from apps.marketdata.schemas import Candle as Bar
from apps.marketdata.schemas import CandleEvent, QuoteEvent
from apps.marketdata.timeframes import bucket_start
from tests.marketdata_fakes import NOW, make_bar, quote

pytestmark = pytest.mark.django_db
BTC = "binance:BTCUSDT"


@pytest.fixture(autouse=True)
def fresh_registry():
    state.set_registry(state.MemoryRegistry())
    yield
    state.set_registry(None)


def bar(t, o, h, lo, c, v, closed=False):
    return Bar(t, Decimal(o), Decimal(h), Decimal(lo), Decimal(c), Decimal(v), closed)


# ---------------------------------------------------------------- aggregation


def test_aggregator_builds_and_closes_larger_bars():
    agg = Aggregator()
    t0 = 3000 * 300  # a 5m boundary
    forming, closed = agg.update("X", "5m", bar(t0, 10, 11, 9, 10, 1), now=t0 + 10)
    assert closed is None and forming.time == t0 and forming.volume == 1
    agg.update("X", "5m", bar(t0, 10, 12, 9, 11, 2), now=t0 + 50)  # same minute, more volume
    forming, _ = agg.update("X", "5m", bar(t0 + 60, 11, 15, 8, 14, 3), now=t0 + 70)
    assert (forming.open, forming.high, forming.low, forming.close, forming.volume) == (10, 15, 8, 14, 5)
    forming, closed = agg.update("X", "5m", bar(t0 + 300, 14, 14, 13, 13, 1), now=t0 + 301)
    assert closed.time == t0 and closed.is_closed and closed.close == 14 and forming.time == t0 + 300
    assert agg.update("X", "5m", bar(t0 + 120, 1, 1, 1, 1, 1), now=t0 + 302) == (None, None)  # late part of a finished bar


def test_aggregator_seed_with_overlap_does_not_double_count_volume():
    agg = Aggregator()
    day = 20000 * 86400
    seed = (bar(day, 100, 120, 90, 110, 50), (day + 600, Decimal(4)))  # provider's day bar already holds 4 of the current minute
    assert agg.needs_seed("X", "1D", bar(day + 600, 110, 111, 109, 110, 4)) == day
    forming, _ = agg.update("X", "1D", bar(day + 600, 110, 111, 109, 110, 6), now=day + 630, seed=seed)
    assert forming.volume == 52 and forming.open == 100 and forming.high == 120


# ---------------------------------------------------------------- worker event handling


def _worker_with_feed(watched=("1m", "5m")):
    worker = FeedWorker()
    worker.layer = get_channel_layer()
    feed = Feed(worker, "binance")
    worker.routes = {("binance", "BTCUSDT"): Target(BTC, "crypto")}
    worker.assignment = {BTC: "binance"}
    worker.watched = {BTC: set(watched)}
    return worker, feed


def test_worker_stores_closed_bars_updates_cache_and_publishes(fake_binance):
    worker, feed = _worker_with_feed()
    minute = bucket_start(NOW, "1m")

    async def scenario():
        layer = worker.layer
        channel = await layer.new_channel()
        await layer.group_add(groups.candle_group(BTC, "5m"), channel)
        await layer.group_add(groups.quote_group(BTC), channel)
        q = quote("BTCUSDT", "65000")
        await worker.handle(feed, QuoteEvent(q))
        await worker.handle(feed, CandleEvent("BTCUSDT", "1m", make_bar(minute - 60, closed=True), "binance", event_time=NOW))
        await worker.handle(feed, CandleEvent("BTCUSDT", "1m", make_bar(minute, closed=False), "binance", event_time=NOW + 1))
        await worker.handle(
            feed, CandleEvent("BTCUSDT", "1m", make_bar(minute, closed=False), "binance", event_time=NOW - 5)
        )  # out of order
        await worker.handle(feed, CandleEvent("UNKNOWN", "1m", make_bar(minute), "binance"))
        await worker.flush()
        messages = []
        while True:
            try:
                messages.append(await asyncio.wait_for(layer.receive(channel), 0.05))
            except TimeoutError:
                return messages

    messages = async_to_sync(scenario)()
    kinds = [m["type"] + ":" + m.get("event", "") for m in messages]
    assert kinds[0] == "md.quote:" and kinds.count("md.candle:candle_update") == 2
    five = [m for m in messages if m["type"] == "md.candle"][-1]
    assert five["timeframe"] == "5m" and five["candle"]["time"] == bucket_start(NOW, "5m")

    stored = Candle.objects.get(instrument_id=BTC, timeframe="1m")
    assert stored.time == minute - 60 and stored.source == "live" and stored.is_closed
    cov = DataCoverage.objects.get(instrument_id=BTC, timeframe="1m")
    assert cov.ranges == [[minute - 60, minute]] and cov.last_live_at is not None
    assert state.latest_quote(BTC).last == Decimal(65000)
    assert state.active_candle(BTC, "binance", "1m").time == minute
    assert feed.last_closed == {BTC: minute}


def test_reconnect_queues_a_backfill_for_the_missed_minutes(fake_binance):
    worker, feed = _worker_with_feed()
    feed.last_closed = {BTC: bucket_start(NOW, "1m") - 600}
    async_to_sync(feed._queue_missed)()
    from apps.marketdata.models import BackfillJob

    job = BackfillJob.objects.get(reason=BackfillJob.Reason.RECONCILE)
    assert (job.start, job.end, job.timeframe) == (bucket_start(NOW, "1m") - 600, bucket_start(NOW, "1m"), "1m")


# ---------------------------------------------------------------- full worker runs


class FastMock(MockAdapter):
    tick_seconds = 0.05


class Broken(MockAdapter):
    async def connect(self):
        raise ConnectionError("provider unreachable")


def _run_worker(seconds: float, settings=None) -> FeedWorker:
    worker = FeedWorker(poll=0.1)

    async def main():
        task = asyncio.create_task(worker.run())
        await asyncio.sleep(seconds)
        worker.stopping.set()
        await asyncio.wait_for(task, 5)

    async_to_sync(main)()
    return worker


def test_worker_streams_always_on_instruments_with_the_mock_provider(db):
    registry.register("binance", FastMock)
    try:
        _run_worker(0.6)
    finally:
        registry._overrides.clear()
        registry.clear_cache()
    status = state.worker_status()
    assert status["streaming"] == {BTC: "binance", "binance:ETHUSDT": "binance", "binance:SOLUSDT": "binance"}
    assert status["feeds"]["binance"]["messages"] > 0
    assert state.latest_quote(BTC) is not None
    assert FeedEvent.objects.filter(provider_id="binance", kind="connected").exists()
    assert Provider.objects.get(code="binance").status == "connected"


def test_worker_fails_over_to_the_next_provider(db, settings):
    settings.MARKET_DATA = {**settings.MARKET_DATA, "FAILOVER_AFTER_SECONDS": 0}
    ProviderInstrument.objects.exclude(instrument_id=BTC).update(stream_always=False)
    mock = Provider.objects.get(code="mock")
    mock.is_enabled = True
    mock.save()
    ProviderInstrument.objects.create(instrument_id=BTC, provider=mock, provider_symbol="BTCUSDT", priority=50)
    registry.register("binance", Broken)
    registry.register("mock", FastMock)
    try:
        _run_worker(0.8)
    finally:
        registry._overrides.clear()
        registry.clear_cache()
    assert state.worker_status()["streaming"] == {BTC: "mock"}
    failover = FeedEvent.objects.get(kind="failover")
    assert failover.provider_id == "mock" and "binance -> mock" in failover.detail
    assert Provider.objects.get(code="binance").status == "degraded"


# ---------------------------------------------------------------- WebSocket


def _ws():
    from config.asgi import application

    return WebsocketCommunicator(application, "/ws/market-data/", headers=[(b"origin", b"http://localhost:3000")])


def test_websocket_subscribe_receive_and_unsubscribe(db, placeholders):
    async def scenario():
        ws = _ws()
        connected, _ = await ws.connect()
        assert connected
        await ws.send_json_to({"action": "subscribe", "instrument": BTC, "timeframe": "1m"})
        confirmed = await ws.receive_json_from(timeout=2)
        assert confirmed["type"] == "subscription_confirmed" and confirmed["provider"] == "binance" and confirmed["live"] is False
        counts = await state.subscription_counts()
        assert counts == {(BTC, "1m"): 1}

        layer = get_channel_layer()
        await layer.group_send(
            groups.candle_group(BTC, "1m"),
            {
                "type": "md.candle",
                "event": "candle_update",
                "instrument": BTC,
                "timeframe": "1m",
                "provider": "binance",
                "candle": {"time": 60},
            },
        )
        update = await ws.receive_json_from(timeout=2)
        assert update == {"type": "candle_update", "instrument": BTC, "timeframe": "1m", "provider": "binance", "candle": {"time": 60}}
        await layer.group_send(
            groups.candle_group(BTC, "5m"),
            {"type": "md.candle", "event": "candle_update", "instrument": BTC, "timeframe": "5m", "provider": "binance", "candle": {}},
        )
        assert await ws.receive_nothing(timeout=0.2)  # only what was subscribed

        await ws.send_json_to({"action": "subscribe", "instrument": "unassigned:EURUSD", "timeframe": "1m"})
        assert (await ws.receive_json_from())["type"] == "subscription_error"
        await ws.send_json_to({"action": "subscribe", "instrument": BTC, "timeframe": "7m"})
        assert (await ws.receive_json_from())["type"] == "subscription_error"
        await ws.send_json_to({"action": "ping"})
        assert (await ws.receive_json_from())["type"] == "heartbeat"

        await ws.send_json_to({"action": "unsubscribe", "instrument": BTC, "timeframe": "1m"})
        assert (await ws.receive_json_from())["type"] == "unsubscribed"
        assert await state.subscription_counts() == {}
        await ws.disconnect()

    async_to_sync(scenario)()


def test_websocket_cleans_up_on_disconnect_and_rejects_foreign_origins(db):
    async def scenario():
        ws = _ws()
        await ws.connect()
        await ws.send_json_to({"action": "subscribe", "instrument": BTC, "timeframe": "1H"})
        await ws.receive_json_from()
        await ws.disconnect()
        assert await state.subscription_counts() == {}

        from config.asgi import application

        evil = WebsocketCommunicator(application, "/ws/market-data/", headers=[(b"origin", b"https://evil.example")])
        connected, _ = await evil.connect()
        assert not connected

    async_to_sync(scenario)()


def test_many_viewers_share_one_upstream_subscription(db):
    async def scenario():
        sockets = [_ws() for _ in range(5)]
        for ws in sockets:
            await ws.connect()
            await ws.send_json_to({"action": "subscribe", "instrument": BTC, "timeframe": "1m"})
            await ws.receive_json_from()
        counts = await state.subscription_counts()
        for ws in sockets:
            await ws.disconnect()
        return counts

    counts = async_to_sync(scenario)()
    assert counts == {(BTC, "1m"): 5}  # five viewers, one (instrument, timeframe) for the worker to stream


# ---------------------------------------------------------------- trades between candle updates


def test_binance_aggtrade_messages_parse():
    from apps.marketdata.providers.binance import parse_stream_message
    from apps.marketdata.schemas import TradeEvent

    data = {"e": "aggTrade", "E": 1797300000123, "s": "BTCUSDT", "p": "65000.5", "q": "0.25", "T": 1797300000100}
    msg = {"stream": "btcusdt@aggTrade", "data": data}
    event = parse_stream_message(msg, "binance")
    assert isinstance(event, TradeEvent)
    assert (event.symbol, event.price, event.quantity, event.time) == ("BTCUSDT", Decimal("65000.5"), Decimal("0.25"), 1797300000.1)


def _drain(layer, channel):
    async def run():
        out = []
        while True:
            try:
                out.append(await asyncio.wait_for(layer.receive(channel), 0.05))
            except TimeoutError:
                return out

    return run()


def test_trades_move_the_forming_candle_between_candle_updates(fake_binance, monkeypatch):
    from apps.marketdata.live import worker as worker_module
    from apps.marketdata.schemas import TradeEvent

    monkeypatch.setattr(worker_module, "CANDLE_PUBLISH_INTERVAL", 0)  # send every update in this test
    worker, feed = _worker_with_feed(watched=("1m",))
    minute = bucket_start(NOW, "1m")

    def trade(price, qty, at):
        return TradeEvent("BTCUSDT", Decimal(price), Decimal(qty), at, "binance")

    async def scenario():
        layer = worker.layer
        channel = await layer.new_channel()
        await layer.group_add(groups.candle_group(BTC, "1m"), channel)
        # Before any candle from the provider, a trade can't place the bar's open: ignored.
        await worker.handle(feed, trade("100", "1", minute + 1))
        await worker.handle(feed, CandleEvent("BTCUSDT", "1m", bar(minute, 100, 101, 99, 100, 5), "binance", event_time=minute + 2))
        await worker.handle(feed, trade("103", "2", minute + 3))  # new high
        await worker.handle(feed, trade("98", "1", minute + 4))  # new low
        # The provider's next candle update is authoritative and replaces what trades built.
        await worker.handle(feed, CandleEvent("BTCUSDT", "1m", bar(minute, 100, 103, 98, 99, 9), "binance", event_time=minute + 4.5))
        await worker.handle(feed, trade("104", "1", minute + 61))  # first trade of the next minute
        await worker.flush()
        return [m["candle"] for m in await _drain(layer, channel)]

    candles = async_to_sync(scenario)()
    assert [(c["time"], c["high"], c["low"], c["close"], c["volume"]) for c in candles] == [
        (minute, 101, 99, 100, 5),
        (minute, 103, 99, 103, 7),
        (minute, 103, 98, 98, 8),
        (minute, 103, 98, 99, 9),
        (minute + 60, 104, 104, 104, 1),
    ]
    assert candles[-1]["open"] == 104
    assert not Candle.objects.exists()  # nothing built from trades is stored


def test_updates_are_throttled_but_end_on_the_latest_price(fake_binance):
    from apps.marketdata.schemas import TradeEvent

    worker, feed = _worker_with_feed(watched=("1m",))
    minute = bucket_start(NOW, "1m")

    async def scenario():
        layer = worker.layer
        channel = await layer.new_channel()
        await layer.group_add(groups.candle_group(BTC, "1m"), channel)
        await worker.handle(feed, CandleEvent("BTCUSDT", "1m", bar(minute, 100, 101, 99, 100, 5), "binance", event_time=minute))
        for i in range(50):  # a burst of trades within a few milliseconds
            await worker.handle(feed, TradeEvent("BTCUSDT", Decimal(100 + i), Decimal("0.1"), minute + 1 + i / 1000, "binance"))
        immediate = await _drain(layer, channel)
        await worker.flush()
        later = await _drain(layer, channel)
        return immediate, later

    immediate, later = async_to_sync(scenario)()
    assert len(immediate) == 1  # the first update went out at once, the rest were coalesced
    assert len(later) == 1 and later[0]["candle"]["close"] == 149  # and the newest value still arrives
