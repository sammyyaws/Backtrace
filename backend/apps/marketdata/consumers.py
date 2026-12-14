"""
WebSocket distribution (spec §15):  ws(s)://<api>/ws/market-data/

The socket only distributes: it never queries history (the chart loads bars over REST first, then
subscribes for updates).

Client -> server (JSON):
  {"action": "subscribe",   "instrument": "binance:BTCUSDT", "timeframe": "1m"}
  {"action": "unsubscribe", "instrument": "binance:BTCUSDT", "timeframe": "1m"}
  {"action": "ping"}

Server -> client:
  {"type": "subscription_confirmed", "instrument", "timeframe", "provider", "simulated", "quote"?, "candle"?}
  {"type": "subscription_error", "instrument"?, "timeframe"?, "detail"}
  {"type": "quote", "instrument", "quote": {...}}
  {"type": "candle_update", "instrument", "timeframe", "provider", "candle": {time, open, high, low, close, volume}}
  {"type": "candle_closed", ... same ...}        the final value of a bar
  {"type": "feed_status", "instrument", "provider", "status", "detail"}
  {"type": "heartbeat", "time"}                  every 20 s; also the reply to "ping"

Anyone may connect (charts are public) unless MARKET_DATA_WS_REQUIRE_AUTH is on; the login cookie is
read when present. Origins are checked against FRONTEND_ORIGINS / ALLOWED_HOSTS.
"""

import asyncio
import contextlib
import time
import uuid

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.conf import settings

from apps.instruments.models import Instrument

from .live import groups, state
from .providers.registry import get_adapter, listings_for
from .timeframes import TIMEFRAMES

HEARTBEAT_SECONDS = 20
MAX_MESSAGES_PER_SECOND = 20


@database_sync_to_async
def _resolve(instrument_id: str, user):
    inst = Instrument.objects.filter(id=instrument_id).first()
    if inst is None:
        return None, "Unknown instrument."
    if inst.status != Instrument.Status.ACTIVE:
        return None, "Data for this instrument isn't available yet."
    staff = bool(user and user.is_authenticated and user.is_staff)
    options = [lst for lst in listings_for(inst, need="live") if staff or lst.provider.allow_public_display]
    if not options:
        return None, "Live data isn't available for this instrument."
    best = options[0]
    return {"instrument": inst.id, "provider": best.provider_id, "simulated": get_adapter(best.provider).simulated}, None


class MarketDataConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        user = self.scope.get("user")
        if settings.MARKET_DATA["WS_REQUIRE_AUTH"] and not (user and user.is_authenticated):
            await self.close(code=4401)
            return
        self.connection_id = uuid.uuid4().hex
        self.subscriptions: dict[tuple[str, str], str] = {}  # (instrument, timeframe) -> registry member
        self.quote_groups: set[str] = set()
        self.window = (0.0, 0)
        await self.accept()
        self.heartbeat_task = asyncio.create_task(self._heartbeat())

    async def disconnect(self, code):
        task = getattr(self, "heartbeat_task", None)
        if task:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
        for instrument_id, timeframe in list(getattr(self, "subscriptions", {})):
            await self._unsubscribe(instrument_id, timeframe, quiet=True)

    async def _heartbeat(self):
        while True:
            await asyncio.sleep(HEARTBEAT_SECONDS)
            for member in self.subscriptions.values():
                await state.registry().add(member)  # keep our entries alive in the shared registry
            await self.send_json({"type": "heartbeat", "time": time.time()})

    def _rate_ok(self) -> bool:
        start, count = self.window
        now = time.monotonic()
        if now - start >= 1:
            self.window = (now, 1)
            return True
        self.window = (start, count + 1)
        return count + 1 <= MAX_MESSAGES_PER_SECOND

    async def receive_json(self, content, **kwargs):
        if not self._rate_ok():
            await self.send_json({"type": "subscription_error", "detail": "Too many messages. Slow down."})
            return
        if not isinstance(content, dict):
            await self.send_json({"type": "subscription_error", "detail": "Send a JSON object."})
            return
        action = content.get("action")
        if action == "ping":
            await self.send_json({"type": "heartbeat", "time": time.time()})
            return
        instrument_id, timeframe = content.get("instrument"), content.get("timeframe")
        if action not in ("subscribe", "unsubscribe"):
            await self.send_json({"type": "subscription_error", "detail": "action must be subscribe, unsubscribe or ping."})
            return
        if not isinstance(instrument_id, str) or len(instrument_id) > 64 or timeframe not in TIMEFRAMES:
            await self.send_json(
                {
                    "type": "subscription_error",
                    "instrument": instrument_id,
                    "timeframe": timeframe,
                    "detail": "Give an instrument id and a supported timeframe.",
                }
            )
            return
        if action == "subscribe":
            await self._subscribe(instrument_id, timeframe)
        else:
            await self._unsubscribe(instrument_id, timeframe)

    async def _subscribe(self, instrument_id: str, timeframe: str):
        key = (instrument_id, timeframe)
        if key in self.subscriptions:
            await self.send_json({"type": "subscription_confirmed", "instrument": instrument_id, "timeframe": timeframe})
            return
        if len(self.subscriptions) >= settings.MARKET_DATA["WS_MAX_SUBSCRIPTIONS"]:
            await self._error(
                instrument_id, timeframe, f"At most {settings.MARKET_DATA['WS_MAX_SUBSCRIPTIONS']} subscriptions per connection."
            )
            return
        info, problem = await _resolve(instrument_id, self.scope.get("user"))
        if problem:
            await self._error(instrument_id, timeframe, problem)
            return
        member = state.member(instrument_id, timeframe, self.connection_id)
        await state.registry().add(member)
        self.subscriptions[key] = member
        qgroup = groups.quote_group(instrument_id)
        if qgroup not in self.quote_groups:
            await self.channel_layer.group_add(qgroup, self.channel_name)
            self.quote_groups.add(qgroup)
        await self.channel_layer.group_add(groups.candle_group(instrument_id, timeframe), self.channel_name)
        message = {"type": "subscription_confirmed", "instrument": instrument_id, "timeframe": timeframe, **info}
        quote = await database_sync_to_async(state.latest_quote)(instrument_id)
        if quote is not None:
            message["quote"] = quote.as_dict()
        candle = await database_sync_to_async(state.active_candle)(instrument_id, info["provider"], timeframe, 120)
        if candle is not None:
            message["candle"] = candle.as_dict()
        if await database_sync_to_async(state.worker_status)() is None:
            message["live"] = False
            message["detail"] = "The live feed isn't running; updates will start when it does."
        await self.send_json(message)

    async def _unsubscribe(self, instrument_id: str, timeframe: str, quiet: bool = False):
        member = self.subscriptions.pop((instrument_id, timeframe), None)
        if member is None:
            if not quiet:
                await self._error(instrument_id, timeframe, "Not subscribed.")
            return
        await state.registry().remove(member)
        await self.channel_layer.group_discard(groups.candle_group(instrument_id, timeframe), self.channel_name)
        if not any(i == instrument_id for i, _ in self.subscriptions):
            qgroup = groups.quote_group(instrument_id)
            await self.channel_layer.group_discard(qgroup, self.channel_name)
            self.quote_groups.discard(qgroup)
        if not quiet:
            await self.send_json({"type": "unsubscribed", "instrument": instrument_id, "timeframe": timeframe})

    async def _error(self, instrument_id, timeframe, detail):
        await self.send_json({"type": "subscription_error", "instrument": instrument_id, "timeframe": timeframe, "detail": detail})

    # ---------------------------------------------------------- channel-layer events from the feed worker

    async def md_quote(self, event):
        quote = event["quote"]
        await self.send_json({"type": "quote", "instrument": quote["instrumentId"], "quote": quote})

    async def md_candle(self, event):
        await self.send_json(
            {
                "type": event["event"],
                "instrument": event["instrument"],
                "timeframe": event["timeframe"],
                "provider": event["provider"],
                "candle": event["candle"],
            }
        )

    async def md_status(self, event):
        await self.send_json({"type": "feed_status", **{k: v for k, v in event.items() if k != "type"}})
