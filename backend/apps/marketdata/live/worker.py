"""
Live market data engine (spec §5.1, §8.1, §12, §16): one long-lived asyncio process,
`manage.py run_feeds`, independent of web servers and Celery.

- Streams what someone is watching (the subscription registry, filled by WebSocket consumers) plus
  every listing marked `stream_always` (continuous collection, whether or not anyone is watching).
- One connection per provider, shared by every viewer: the number of users never changes the number
  of upstream connections or subscriptions.
- Every event: resolve symbol -> instrument, validate, update the latest quote / forming bar in Redis,
  store closed bars in the repository (coverage grows as it runs), publish to subscribers.
- Trades move the forming bar between the provider's candle updates (Binance sends those only every
  2 s), so charts update tick by tick. The provider's candles stay authoritative: each one replaces what
  the trades built, and only real closed candles are stored. Updates to each chart are sent at most
  every CANDLE_PUBLISH_INTERVAL seconds, always ending on the latest value.
- Reconnects with backoff, detects stale feeds, marks providers degraded, queues a backfill of
  whatever was missed while disconnected, and moves instruments to the next eligible provider when one
  stays down (never silently: subscribers get a feed_status message naming the new provider).
"""

import asyncio
import contextlib
import logging
import time
from collections import defaultdict
from dataclasses import dataclass, field, replace

from asgiref.sync import sync_to_async
from channels.layers import get_channel_layer
from django.conf import settings

from .. import quality, repository
from ..models import BackfillJob, Candle, DataQualityIssue, FeedEvent, Provider, ProviderInstrument
from ..providers import registry
from ..schemas import Candle as Bar
from ..schemas import CandleEvent, QuoteEvent, TradeEvent
from ..timeframes import TIMEFRAMES, bucket_start, next_bucket, seconds, stored_timeframes
from ..validation import candle_problem, clean, quote_problem
from . import groups, state
from .aggregator import Aggregator

logger = logging.getLogger("backtrace.marketdata.feeds")

CANDLE_PUBLISH_INTERVAL = 0.2  # seconds between candle updates sent for one chart (instrument + timeframe)


@dataclass
class Target:
    instrument_id: str
    asset_class: str
    intervals: set[str] = field(default_factory=lambda: {"1m"})


@dataclass
class ListingInfo:
    instrument_id: str
    asset_class: str
    provider: str
    symbol: str
    priority: int
    provider_priority: int
    max_subscriptions: int


# ---------------------------------------------------------------- database helpers (run in threads)


def _live_listings(instrument_ids: set[str]) -> tuple[dict[str, list[ListingInfo]], set[str]]:
    """Live-capable listings for the given instruments, plus the instruments marked stream_always."""
    qs = ProviderInstrument.objects.select_related("provider", "instrument").filter(
        is_active=True, provider__is_enabled=True, provider__supports_live=True, instrument__status="active"
    )
    always = set(qs.filter(stream_always=True).values_list("instrument_id", flat=True))
    out: dict[str, list[ListingInfo]] = defaultdict(list)
    for lst in qs.filter(instrument_id__in=instrument_ids | always):
        out[lst.instrument_id].append(
            ListingInfo(
                lst.instrument_id,
                lst.instrument.asset_class,
                lst.provider_id,
                lst.provider_symbol,
                lst.priority,
                lst.provider.priority,
                lst.provider.max_subscriptions,
            )  # fmt: skip
        )
    return out, always


def _record_event(provider: str, kind: str, detail: str = "", instrument_id: str | None = None, status: str | None = None):
    FeedEvent.objects.create(provider_id=provider, kind=kind, detail=detail[:500], instrument_id=instrument_id)
    if status:
        p = Provider.objects.filter(code=provider).first()
        if p:
            p.set_status(status, detail)


def _persist(provider: str, timeframe: str, bars: dict[str, list]) -> None:
    for instrument_id, candles in bars.items():
        candles = sorted({c.time: c for c in candles}.values(), key=lambda c: c.time)
        result = repository.upsert(instrument_id, provider, timeframe, candles, source=Candle.Source.LIVE)
        spans = [[c.time, next_bucket(c.time, timeframe)] for c in candles]
        repository.update_coverage(instrument_id, provider, timeframe, add=spans, count_delta=result.inserted, live=True)


def _queue_reconcile(provider: str, gaps: dict[str, tuple[int, int]]) -> None:
    from ..jobs import enqueue

    for instrument_id, (a, b) in gaps.items():
        listing = (
            ProviderInstrument.objects.select_related("provider", "instrument")
            .filter(provider_id=provider, instrument_id=instrument_id)
            .first()
        )
        if listing and listing.provider.allow_storage:
            enqueue(listing, "1m", a, b, reason=BackfillJob.Reason.RECONCILE, priority=5)


def _seed(provider: str, symbol: str, timeframe: str, base: str, bucket: int, upto: int, part):
    """History of a bar's period before we started watching it: (prefix candle, overlap) or (None, None)."""
    from .. import ratelimit
    from ..service import aggregate

    p = Provider.objects.get(code=provider)
    adapter = registry.get_adapter(p)
    count = (upto - bucket) // seconds(base)
    try:
        ratelimit.acquire(p)
        if count <= adapter.max_per_request:
            bars = [
                c
                for c in clean(adapter.get_historical_data(symbol, base, start=bucket, end=upto - 1, limit=count))
                if bucket <= c.time < upto
            ]
            built = aggregate(bars, timeframe)
            return (built[0].with_closed(False) if built else None), None
        if timeframe in adapter.native:
            bars = [c for c in clean(adapter.get_historical_data(symbol, timeframe, start=bucket, end=upto, limit=1)) if c.time == bucket]
            if bars:
                return bars[0].with_closed(False), (part.time, part.volume or 0)
    except Exception as exc:  # noqa: BLE001 - a missing prefix only makes one forming bar partial
        logger.warning("Couldn't seed %s %s %s: %s", provider, symbol, timeframe, exc)
    return None, None


# ---------------------------------------------------------------- one provider connection


class Feed:
    def __init__(self, worker: "FeedWorker", provider: str):
        self.worker = worker
        self.provider = provider
        self.targets: dict[str, Target] = {}  # provider symbol -> target
        self.subscribed: dict[str, set[str]] = {}  # what the connection currently carries
        self.dirty = asyncio.Event()
        self.status = Provider.Status.UNKNOWN
        self.status_since = time.monotonic()
        self.last_message = 0.0
        self.messages = 0
        self.connected_once = False
        self.task: asyncio.Task | None = None
        self.adapter = None
        self.last_closed: dict[str, int] = {}  # instrument -> end of the last closed 1m bar seen

    def set_targets(self, targets: dict[str, Target]) -> None:
        if {s: t.intervals for s, t in targets.items()} != {s: t.intervals for s, t in self.targets.items()}:
            self.targets = targets
            self.dirty.set()
        else:
            self.targets = targets

    def start(self) -> None:
        self.task = asyncio.create_task(self.run(), name=f"feed:{self.provider}")

    async def stop(self) -> None:
        if self.task:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self.task
        if self.adapter:
            with contextlib.suppress(Exception):
                await self.adapter.disconnect()

    async def _set_status(self, status: str, kind: str, detail: str = "") -> None:
        if status == self.status and kind not in (FeedEvent.Kind.ERROR,):
            return
        self.status, self.status_since = status, time.monotonic()
        await sync_to_async(_record_event)(self.provider, kind, detail, status=status)
        await self.worker.publish_status(self)

    async def _apply_targets(self) -> None:
        self.dirty.clear()
        want = {s: set(t.intervals) for s, t in self.targets.items()}
        gone = [s for s in self.subscribed if s not in want]
        if gone:
            await self.adapter.unsubscribe(gone)
            for s in gone:
                self.subscribed.pop(s, None)
        by_intervals: dict[frozenset, list[str]] = defaultdict(list)
        for s, ivs in want.items():
            have = self.subscribed.get(s, set())
            if ivs - have:
                by_intervals[frozenset(ivs)].append(s)
            dropped = have - ivs
            if dropped and hasattr(self.adapter, "unsubscribe_interval"):
                for iv in dropped:
                    await self.adapter.unsubscribe_interval([s], iv)
                self.subscribed[s] = have - dropped
        for ivs, symbols in by_intervals.items():
            await self.adapter.subscribe(symbols, sorted(ivs))
            for s in symbols:
                self.subscribed[s] = set(ivs)

    async def run(self) -> None:
        backoff = 1.0
        stale_after = settings.MARKET_DATA["STALE_FEED_SECONDS"]
        while True:
            reader = None
            try:
                provider = await sync_to_async(Provider.objects.get)(code=self.provider)
                self.adapter = registry.build(provider)
                await self.adapter.connect()
                self.subscribed = {}
                await self._apply_targets()
                if self.connected_once:
                    await self._queue_missed()
                self.connected_once = True
                self.last_message = time.monotonic()
                await self._set_status(Provider.Status.CONNECTED, FeedEvent.Kind.CONNECTED, "Streaming")
                backoff = 1.0
                queue: asyncio.Queue = asyncio.Queue(maxsize=10000)
                reader = asyncio.create_task(self._read(queue))
                while True:
                    if self.dirty.is_set():
                        await self._apply_targets()
                    try:
                        item = await asyncio.wait_for(queue.get(), timeout=1.0)
                    except TimeoutError:
                        if self.targets and time.monotonic() - self.last_message > stale_after:
                            raise StaleFeed(f"No data for {stale_after}s") from None
                        continue
                    if isinstance(item, BaseException):
                        raise item
                    self.last_message = time.monotonic()
                    self.messages += 1
                    await self.worker.handle(self, item)
            except asyncio.CancelledError:
                raise
            except StaleFeed as exc:
                await self._set_status(Provider.Status.DEGRADED, FeedEvent.Kind.STALE, str(exc))
            except Exception as exc:  # noqa: BLE001 - any failure means: reconnect
                logger.warning("Feed %s failed: %s", self.provider, exc)
                await self._set_status(Provider.Status.DEGRADED, FeedEvent.Kind.DISCONNECTED, f"{type(exc).__name__}: {exc}")
            finally:
                if reader:
                    reader.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await reader
                if self.adapter:
                    with contextlib.suppress(Exception):
                        await self.adapter.disconnect()
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, 60.0)
            if time.monotonic() - self.status_since > 5 * 60 and self.status == Provider.Status.DEGRADED:
                await self._set_status(Provider.Status.DOWN, FeedEvent.Kind.DEGRADED, "Unavailable for 5 minutes")

    async def _read(self, queue: asyncio.Queue) -> None:
        try:
            async for event in self.adapter.stream():
                await queue.put(event)
            await queue.put(ConnectionError("Stream ended"))
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001 - handed to the main loop
            await queue.put(exc)

    async def _queue_missed(self) -> None:
        """After a reconnect, fetch the 1m bars we missed while disconnected (spec §16 step 5)."""
        now = int(time.time())
        end = bucket_start(now, "1m")
        gaps = {inst: (start, end) for inst, start in self.last_closed.items() if end > start}
        if gaps:
            await sync_to_async(_queue_reconcile)(self.provider, gaps)

    def health(self) -> dict:
        return {
            "provider": self.provider,
            "status": self.status,
            "symbols": sorted(self.targets),
            "lastMessageAgo": round(time.monotonic() - self.last_message, 1) if self.last_message else None,
            "messages": self.messages,
        }


class StaleFeed(Exception):
    pass


# ---------------------------------------------------------------- the manager


class FeedWorker:
    def __init__(self, poll: float = 2.0):
        self.poll = poll
        self.feeds: dict[str, Feed] = {}
        self.aggregator = Aggregator()
        self.layer = None
        self.routes: dict[tuple[str, str], Target] = {}  # (provider, symbol) -> target
        self.assignment: dict[str, str] = {}  # instrument -> provider streaming it
        self.watched: dict[str, set[str]] = {}  # instrument -> timeframes with subscribers
        self.avoid: dict[str, float] = {}  # provider -> monotonic time until which failover avoids it
        self.buffer: dict[tuple[str, str], dict[str, list]] = defaultdict(lambda: defaultdict(list))
        self.last_seen: dict[tuple[str, str], tuple[int, float]] = {}
        self.last_quote_publish: dict[str, float] = {}
        self.forming: dict[tuple[str, str], Bar] = {}  # (instrument, base interval) -> the bar in progress
        self.last_candle_publish: dict[str, float] = {}  # channel group -> monotonic time of last update
        self.pending_updates: dict[str, dict] = {}  # channel group -> newest update not sent yet
        self.dropped: dict[tuple[str, str], int] = defaultdict(int)
        self.stopping = asyncio.Event()

    async def run(self) -> None:
        self.layer = get_channel_layer()
        logger.info("Feed worker started")
        pending_task = asyncio.create_task(self._send_pending_loop())
        try:
            while not self.stopping.is_set():
                try:
                    await self.reconcile()
                    await self.flush()
                    await self.heartbeat()
                except Exception:  # noqa: BLE001 - keep the worker alive
                    logger.exception("Feed worker cycle failed")
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self.stopping.wait(), timeout=self.poll)
        finally:
            pending_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await pending_task
            for feed in list(self.feeds.values()):
                await feed.stop()
            await self.flush()

    # -------------------------------------------------------- subscriptions and provider selection

    def _healthy(self, provider: str) -> bool:
        feed = self.feeds.get(provider)
        failover_after = settings.MARKET_DATA["FAILOVER_AFTER_SECONDS"]
        if self.avoid.get(provider, 0) > time.monotonic():
            return False
        if feed is None:
            return True
        if feed.status in (Provider.Status.DEGRADED, Provider.Status.DOWN):
            return time.monotonic() - feed.status_since < failover_after
        return True

    async def reconcile(self) -> None:
        counts = await state.subscription_counts()
        watched: dict[str, set[str]] = defaultdict(set)
        for (instrument_id, tf), n in counts.items():
            if n > 0 and tf in TIMEFRAMES:
                watched[instrument_id].add(tf)
        listings, always = await sync_to_async(_live_listings)(set(watched))
        wanted = set(watched) | always

        plan: dict[str, dict[str, Target]] = defaultdict(dict)
        load: dict[str, int] = defaultdict(int)
        new_assignment: dict[str, str] = {}
        for instrument_id in sorted(wanted):
            options = sorted(listings.get(instrument_id, []), key=lambda x: (x.priority, x.provider_priority))
            if not options:
                continue
            healthy = [o for o in options if self._healthy(o.provider) and load[o.provider] < o.max_subscriptions]
            choice = healthy[0] if healthy else next((o for o in options if o.provider == self.assignment.get(instrument_id)), options[0])
            previous = self.assignment.get(instrument_id)
            if previous and previous != choice.provider:
                if previous in self.feeds and not self._healthy(previous):
                    self.avoid[previous] = time.monotonic() + 300
                await sync_to_async(_record_event)(
                    choice.provider, FeedEvent.Kind.FAILOVER, f"{instrument_id}: {previous} -> {choice.provider}", instrument_id
                )
                await self._send_status(instrument_id, choice.provider, f"Live data now from {choice.provider} (was {previous}).")
                self.aggregator.drop(instrument_id)
            new_assignment[instrument_id] = choice.provider
            intervals = {"1m"} | ({"1s"} if any(tf.endswith("s") for tf in watched.get(instrument_id, ())) else set())
            plan[choice.provider][choice.symbol] = Target(instrument_id, choice.asset_class, intervals)
            load[choice.provider] += 1

        self.assignment = new_assignment
        self.watched = dict(watched)
        self.routes = {(p, s): t for p, targets in plan.items() for s, t in targets.items()}
        for provider, targets in plan.items():
            feed = self.feeds.get(provider)
            if feed is None:
                feed = self.feeds[provider] = Feed(self, provider)
                feed.set_targets(targets)
                feed.start()
            else:
                feed.set_targets(targets)
        for provider in [p for p in self.feeds if p not in plan]:
            await self.feeds.pop(provider).stop()

    # -------------------------------------------------------- events

    async def handle(self, feed: Feed, event) -> None:
        if isinstance(event, QuoteEvent):
            await self._on_quote(feed, event)
        elif isinstance(event, CandleEvent):
            await self._on_candle(feed, event)
        elif isinstance(event, TradeEvent):
            await self._on_trade(feed, event)

    async def _on_trade(self, feed: Feed, event: TradeEvent) -> None:
        """Move the forming 1m (and 1s) bar with a trade, between the provider's candle updates."""
        target = self.routes.get((feed.provider, event.symbol))
        if target is None or not event.price.is_finite() or event.price <= 0 or event.quantity < 0:
            return
        p, q, t = event.price, event.quantity, int(event.time)
        for interval in ("1s", "1m"):
            key = (target.instrument_id, interval)
            current = self.forming.get(key)
            if current is None:
                continue  # wait for the provider's own candle, which gives the bar's real open
            bucket = t - t % seconds(interval)
            if bucket == current.time:
                vol = None if current.volume is None else current.volume + q
                bar = Bar(bucket, current.open, max(current.high, p), min(current.low, p), p, vol, False)
            elif bucket > current.time:
                bar = Bar(bucket, p, p, p, p, q, False)  # first trade of a new bar: its open
            else:
                continue  # a late trade for an earlier bar; the provider's closed candle settles it
            self.forming[key] = bar
            await self._on_candle(feed, CandleEvent(event.symbol, interval, bar, feed.provider, event_time=event.time), from_trade=True)

    async def _on_quote(self, feed: Feed, event: QuoteEvent) -> None:
        target = self.routes.get((feed.provider, event.quote.symbol))
        if target is None:
            return
        problem = quote_problem(event.quote)
        if problem:
            self.dropped[(target.instrument_id, f"quote:{problem}")] += 1
            return
        quote = replace(event.quote, instrument_id=target.instrument_id, market_type=target.asset_class, ingested_at=time.time())
        await state.store_quote(quote)
        now = time.monotonic()
        if now - self.last_quote_publish.get(target.instrument_id, 0) >= 0.25:
            self.last_quote_publish[target.instrument_id] = now
            await self.layer.group_send(groups.quote_group(target.instrument_id), {"type": "md.quote", "quote": quote.as_dict()})

    async def _on_candle(self, feed: Feed, event: CandleEvent, from_trade: bool = False) -> None:
        target = self.routes.get((feed.provider, event.symbol))
        if target is None:
            return
        part = event.candle
        instrument_id = target.instrument_id
        if problem := candle_problem(part):
            self.dropped[(instrument_id, f"candle:{problem}")] += 1
            return
        key = (instrument_id, event.timeframe)
        if not from_trade:
            last = self.last_seen.get(key)
            if last is not None:
                if part.time < last[0] and not part.is_closed:
                    return  # stale update of an old bar
                if part.time == last[0] and not part.is_closed and event.event_time and event.event_time < last[1]:
                    return  # out of order
            if last is None or part.time >= last[0]:
                self.last_seen[key] = (part.time, event.event_time)
            # The provider's candle is authoritative for its bar; trades continue from it.
            current = self.forming.get(key)
            if current is None or part.time >= current.time:
                self.forming[key] = part

        now = time.time()
        await state.store_candle(instrument_id, feed.provider, event.timeframe, part)
        if part.is_closed:
            if event.timeframe in stored_timeframes():
                self.buffer[(feed.provider, event.timeframe)][instrument_id].append(part)
            if event.timeframe == "1m":
                feed.last_closed[instrument_id] = next_bucket(part.time, "1m")

        for tf in self.watched.get(instrument_id, ()):
            if groups.base_interval(tf) != event.timeframe:
                continue
            if tf == event.timeframe:
                bar, closed = part, (part if part.is_closed else None)
            else:
                seed = None
                bucket = self.aggregator.needs_seed(instrument_id, tf, part)
                if bucket is not None:
                    seed = await sync_to_async(_seed)(feed.provider, event.symbol, tf, event.timeframe, bucket, part.time, part)
                bar, closed = self.aggregator.update(instrument_id, tf, part, now, seed=seed)
                if bar is not None:
                    await state.store_candle(instrument_id, feed.provider, tf, bar)
            group = groups.candle_group(instrument_id, tf)
            base = {"instrument": instrument_id, "timeframe": tf, "provider": feed.provider}
            if closed is not None:
                self.pending_updates.pop(group, None)  # superseded
                await self.layer.group_send(group, {"type": "md.candle", "event": "candle_closed", **base, "candle": closed.as_dict()})
            if bar is not None and not (tf == event.timeframe and part.is_closed):
                await self._send_update(group, {"type": "md.candle", "event": "candle_update", **base, "candle": bar.as_dict()})

    async def _send_update(self, group: str, message: dict) -> None:
        """Send now, or keep it as the group's pending update if one went out less than the interval ago."""
        now = time.monotonic()
        if now - self.last_candle_publish.get(group, 0) >= CANDLE_PUBLISH_INTERVAL:
            self.last_candle_publish[group] = now
            self.pending_updates.pop(group, None)
            await self.layer.group_send(group, message)
        else:
            self.pending_updates[group] = message

    async def send_pending(self) -> None:
        now = time.monotonic()
        for group in [g for g in self.pending_updates if now - self.last_candle_publish.get(g, 0) >= CANDLE_PUBLISH_INTERVAL]:
            message = self.pending_updates.pop(group)
            self.last_candle_publish[group] = now
            await self.layer.group_send(group, message)

    async def _send_pending_loop(self) -> None:
        while True:
            await asyncio.sleep(CANDLE_PUBLISH_INTERVAL / 2)
            try:
                await self.send_pending()
            except Exception:  # noqa: BLE001 - keep the loop alive
                logger.exception("Couldn't send pending candle updates")

    async def _send_status(self, instrument_id: str, provider: str, detail: str, status: str = "connected") -> None:
        if self.layer is None:
            return
        await self.layer.group_send(
            groups.quote_group(instrument_id),
            {"type": "md.status", "instrument": instrument_id, "provider": provider, "status": status, "detail": detail},
        )

    async def publish_status(self, feed: Feed) -> None:
        for target in feed.targets.values():
            await self._send_status(target.instrument_id, feed.provider, f"{feed.provider}: {feed.status}", feed.status)

    # -------------------------------------------------------- persistence and health

    async def flush(self) -> None:
        if self.pending_updates and self.layer is not None:
            for group, message in list(self.pending_updates.items()):
                await self.layer.group_send(group, message)
            self.pending_updates.clear()
        buffered, self.buffer = self.buffer, defaultdict(lambda: defaultdict(list))
        for (provider, timeframe), bars in buffered.items():
            try:
                await sync_to_async(_persist)(provider, timeframe, bars)
            except Exception:  # noqa: BLE001 - keep streaming; gap scans will refill what wasn't stored
                logger.exception("Couldn't store live bars for %s %s", provider, timeframe)
        dropped, self.dropped = self.dropped, defaultdict(int)
        for (instrument_id, what), count in dropped.items():
            provider = self.assignment.get(instrument_id)
            if provider:
                kind = DataQualityIssue.Kind.QUOTE if what.startswith("quote") else DataQualityIssue.Kind.INVALID
                await sync_to_async(quality.record)(instrument_id, provider, kind, detail=f"Live events rejected: {what}", count=count)

    async def heartbeat(self) -> None:
        feeds = {code: feed.health() for code, feed in self.feeds.items()}
        for code, health in feeds.items():
            await state.store_feed_status(code, {**health, "at": time.time()})
        await state.store_worker_status(
            {
                "at": time.time(),
                "feeds": feeds,
                "streaming": dict(sorted(self.assignment.items())),
                "watched": {k: sorted(v) for k, v in sorted(self.watched.items())},
            }
        )
