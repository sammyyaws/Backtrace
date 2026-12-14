"""
Shared live state (spec §12, §18). The feed worker writes, the API and WebSocket consumers read.

Through the Django cache (Redis in production):
  md:q:{instrument}                       latest quote
  md:c:{instrument}:{provider}:{tf}       the forming bar of a series
  md:feed:{provider}                      feed health (connected, last message, symbols)
  md:worker                               worker heartbeat and what it streams

Subscription registry (who is watching what), in Redis directly because it needs sorted sets:
  md:subs   ZSET of "instrument|timeframe|connection" scored by expiry. Consumers refresh their entries
            while connected, so entries of a crashed server expire on their own and reference counts
            never leak. Without Redis an in-process registry is used (tests, single-process development).
"""

import time

from django.conf import settings
from django.core.cache import cache

from ..schemas import Candle, Quote
from ..timeframes import group_token

SUBSCRIPTION_TTL = 60  # seconds an entry lives without a refresh
QUOTE_TTL = 24 * 3600
CANDLE_TTL = 3600


def quote_key(instrument_id: str) -> str:
    return f"md:q:{instrument_id}"


def candle_key(instrument_id: str, provider: str, timeframe: str) -> str:
    return f"md:c:{instrument_id}:{provider}:{group_token(timeframe)}"


def candle_to_state(c: Candle) -> dict:
    return {**c.as_dict(), "isClosed": c.is_closed}


def candle_from_state(d: dict) -> Candle:
    from decimal import Decimal

    vol = d.get("volume")
    return Candle(
        int(d["time"]),
        Decimal(str(d["open"])),
        Decimal(str(d["high"])),
        Decimal(str(d["low"])),
        Decimal(str(d["close"])),
        None if vol is None else Decimal(str(vol)),
        bool(d.get("isClosed")),
    )


# ---------------------------------------------------------------- quotes and forming bars (sync readers)


def latest_quote(instrument_id: str, max_age: float | None = None) -> Quote | None:
    data = cache.get(quote_key(instrument_id))
    if not data:
        return None
    max_age = settings.MARKET_DATA["QUOTE_FRESH_SECONDS"] if max_age is None else max_age
    if time.time() - data.get("ingestedAt", 0) > max_age:
        return None
    return Quote.from_dict(data)


def active_candle(instrument_id: str, provider: str, timeframe: str, max_age: float = 10.0) -> Candle | None:
    data = cache.get(candle_key(instrument_id, provider, timeframe))
    if not data or time.time() - data.get("at", 0) > max_age:
        return None
    return candle_from_state(data["candle"])


def feed_status(provider: str) -> dict | None:
    return cache.get(f"md:feed:{provider}")


def worker_status() -> dict | None:
    return cache.get("md:worker")


# ---------------------------------------------------------------- writers (async, feed worker)


async def store_quote(quote: Quote) -> None:
    await cache.aset(quote_key(quote.instrument_id), quote.as_dict(), QUOTE_TTL)


async def store_candle(instrument_id: str, provider: str, timeframe: str, candle: Candle) -> None:
    await cache.aset(candle_key(instrument_id, provider, timeframe), {"candle": candle_to_state(candle), "at": time.time()}, CANDLE_TTL)


async def store_feed_status(provider: str, status: dict) -> None:
    await cache.aset(f"md:feed:{provider}", status, 3600)


async def store_worker_status(status: dict) -> None:
    await cache.aset("md:worker", status, 30)


# ---------------------------------------------------------------- subscription registry


class MemoryRegistry:
    def __init__(self):
        self.entries: dict[str, float] = {}

    async def add(self, member: str, ttl: int = SUBSCRIPTION_TTL) -> None:
        self.entries[member] = time.time() + ttl

    async def remove(self, *members: str) -> None:
        for m in members:
            self.entries.pop(m, None)

    async def active(self) -> list[str]:
        now = time.time()
        for m in [m for m, exp in self.entries.items() if exp <= now]:
            self.entries.pop(m, None)
        return list(self.entries)


class RedisRegistry:
    KEY = "md:subs"

    def __init__(self, url: str):
        import redis.asyncio as redis

        self.url = url
        self._redis = redis
        self._clients: dict[int, object] = {}

    def _client(self):
        # redis.asyncio clients are bound to the event loop that created them.
        import asyncio

        loop_id = id(asyncio.get_running_loop())
        client = self._clients.get(loop_id)
        if client is None:
            client = self._clients[loop_id] = self._redis.from_url(self.url)
        return client

    async def add(self, member: str, ttl: int = SUBSCRIPTION_TTL) -> None:
        await self._client().zadd(self.KEY, {member: time.time() + ttl})

    async def remove(self, *members: str) -> None:
        if members:
            await self._client().zrem(self.KEY, *members)

    async def active(self) -> list[str]:
        client = self._client()
        await client.zremrangebyscore(self.KEY, "-inf", time.time())
        return [m.decode() if isinstance(m, bytes) else m for m in await client.zrange(self.KEY, 0, -1)]


_registry = None


def registry():
    global _registry
    if _registry is None:
        _registry = RedisRegistry(settings.REDIS_URL) if settings.REDIS_URL else MemoryRegistry()
    return _registry


def set_registry(value) -> None:
    """Tests: swap the registry."""
    global _registry
    _registry = value


def member(instrument_id: str, timeframe: str, connection: str) -> str:
    return f"{instrument_id}|{timeframe}|{connection}"


async def subscription_counts() -> dict[tuple[str, str], int]:
    """(instrument, timeframe) -> number of watching connections."""
    counts: dict[tuple[str, str], int] = {}
    for m in await registry().active():
        try:
            instrument_id, timeframe, _conn = m.rsplit("|", 2)
        except ValueError:
            continue
        counts[(instrument_id, timeframe)] = counts.get((instrument_id, timeframe), 0) + 1
    return counts
