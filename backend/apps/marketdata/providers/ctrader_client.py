"""
A small client for the cTrader Open API (Spotware), using its JSON messages over WebSocket.

Docs: https://help.ctrader.com/open-api/   Messages: https://help.ctrader.com/open-api/messages/

Every connection authenticates the application (client id + secret), then each trading account it
uses (access token of the cTrader ID that granted access). Demo accounts live on the demo host and
live accounts on the live host; the account list can be read from either.

Prices in trendbars are integers in 1/100000 of a unit: low is absolute, open/high/close are deltas
from low. Bar times are minutes since the epoch.
"""

from __future__ import annotations

import contextlib
import itertools
import json
import time

from .base import ProviderError, RateLimited

HOSTS = {"live": "live.ctraderapi.com", "demo": "demo.ctraderapi.com"}
PORT = 5036  # JSON (5035 is Protobuf)
TOKEN_URL = "https://openapi.ctrader.com/apps/token"  # noqa: S105 - a URL, not a secret

# Payload types (ProtoOAPayloadType / ProtoPayloadType)
ERROR_RES = 50
HEARTBEAT = 51
APP_AUTH_REQ, APP_AUTH_RES = 2100, 2101
ACCOUNT_AUTH_REQ, ACCOUNT_AUTH_RES = 2102, 2103
SYMBOLS_LIST_REQ, SYMBOLS_LIST_RES = 2114, 2115
SYMBOL_BY_ID_REQ, SYMBOL_BY_ID_RES = 2116, 2117
TRENDBARS_REQ, TRENDBARS_RES = 2137, 2138
OA_ERROR_RES = 2142
ACCOUNTS_BY_TOKEN_REQ, ACCOUNTS_BY_TOKEN_RES = 2149, 2150
SYMBOL_CATEGORY_REQ, SYMBOL_CATEGORY_RES = 2160, 2161
ASSET_CLASS_LIST_REQ, ASSET_CLASS_LIST_RES = 2153, 2154

# Our timeframes -> ProtoOATrendbarPeriod
PERIODS = {
    "1m": "M1",
    "3m": "M3",
    "5m": "M5",
    "15m": "M15",
    "30m": "M30",
    "1H": "H1",
    "4H": "H4",
    "1D": "D1",
    "1W": "W1",
    "1M": "MN1",
}
PRICE_SCALE = 100_000


def bar_from_trendbar(t: dict) -> dict:
    """A trendbar (relative integer prices) as time/open/high/low/close/volume floats."""
    low = int(t.get("low", 0))
    return {
        "time": int(t["utcTimestampInMinutes"]) * 60,
        "open": (low + int(t.get("deltaOpen", 0))) / PRICE_SCALE,
        "high": (low + int(t.get("deltaHigh", 0))) / PRICE_SCALE,
        "low": low / PRICE_SCALE,
        "close": (low + int(t.get("deltaClose", 0))) / PRICE_SCALE,
        "volume": float(t.get("volume", 0)),
    }


class CTraderError(ProviderError):
    def __init__(self, code: str, description: str = "", status: int = 502):
        self.code = code
        super().__init__(f"cTrader: {code}{': ' + description if description else ''}", status=status)


class CTraderClient:
    """One connection: `with CTraderClient(...) as c: c.accounts()`."""

    def __init__(self, client_id: str, client_secret: str, *, host: str = "live", timeout: float = 20, connector=None):
        if not client_id or not client_secret:
            raise ProviderError("cTrader isn't configured: set CTRADER_CLIENT_ID and CTRADER_CLIENT_SECRET.", status=503)
        self.client_id, self.client_secret = client_id, client_secret
        self.url = f"wss://{HOSTS.get(host, host)}:{PORT}"
        self.timeout = timeout
        self._connector = connector
        self._conn = None
        self._ids = itertools.count(1)
        self._authed_accounts: set[int] = set()

    # ------------------------------------------------------------------ connection

    def __enter__(self):
        self.open()
        return self

    def __exit__(self, *exc):
        self.close()

    def open(self):
        if self._connector is not None:
            self._conn = self._connector(self.url)
        else:
            from websockets.sync.client import connect

            try:
                self._conn = connect(self.url, open_timeout=self.timeout, close_timeout=2, max_size=64 * 2**20)
            except Exception as exc:  # noqa: BLE001 - DNS, TLS, refused
                raise ProviderError(f"cTrader can't be reached ({self.url}): {exc}", status=503) from exc
        self.request(APP_AUTH_REQ, {"clientId": self.client_id, "clientSecret": self.client_secret}, APP_AUTH_RES)

    def close(self):
        if self._conn is not None:
            with contextlib.suppress(Exception):
                self._conn.close()
            self._conn = None

    def request(self, payload_type: int, payload: dict, expect: int) -> dict:
        """Send one message and wait for its reply (matched by clientMsgId); heartbeats are answered."""
        msg_id = f"st{next(self._ids)}"
        self._conn.send(json.dumps({"clientMsgId": msg_id, "payloadType": payload_type, "payload": payload}))
        deadline = time.monotonic() + self.timeout
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ProviderError("cTrader didn't answer in time.", status=504)
            try:
                raw = self._conn.recv(timeout=remaining)
            except TimeoutError as exc:
                raise ProviderError("cTrader didn't answer in time.", status=504) from exc
            except Exception as exc:  # noqa: BLE001 - a dropped socket
                raise ProviderError(f"cTrader closed the connection: {exc}") from exc
            try:
                message = json.loads(raw)
            except ValueError:
                continue
            kind = message.get("payloadType")
            if kind == HEARTBEAT:
                self._conn.send(json.dumps({"payloadType": HEARTBEAT, "payload": {}}))
                continue
            if message.get("clientMsgId") not in (None, msg_id):
                continue
            body = message.get("payload") or {}
            if kind in (ERROR_RES, OA_ERROR_RES):
                code = str(body.get("errorCode", "ERROR"))
                if code in ("REQUEST_FREQUENCY_EXCEEDED", "BLOCKED_PAYLOAD_TYPE"):
                    raise RateLimited(f"cTrader is rate limiting requests ({code}).")
                status = 401 if "TOKEN" in code or "AUTH" in code else 502
                raise CTraderError(code, str(body.get("description", "")), status=status)
            if kind == expect:
                return body

    # ------------------------------------------------------------------ messages

    def accounts(self, access_token: str) -> list[dict]:
        """Trading accounts the access token may use: ctidTraderAccountId, isLive, traderLogin."""
        body = self.request(ACCOUNTS_BY_TOKEN_REQ, {"accessToken": access_token}, ACCOUNTS_BY_TOKEN_RES)
        return body.get("ctidTraderAccount") or []

    def authorize(self, account_id: int, access_token: str) -> None:
        if account_id in self._authed_accounts:
            return
        self.request(ACCOUNT_AUTH_REQ, {"ctidTraderAccountId": account_id, "accessToken": access_token}, ACCOUNT_AUTH_RES)
        self._authed_accounts.add(account_id)

    def symbols(self, account_id: int) -> list[dict]:
        """Light symbols: symbolId, symbolName, enabled, symbolCategoryId, description."""
        return self.request(SYMBOLS_LIST_REQ, {"ctidTraderAccountId": account_id}, SYMBOLS_LIST_RES).get("symbol") or []

    def symbol_details(self, account_id: int, symbol_ids: list[int]) -> list[dict]:
        """Full symbols (digits, pipPosition, lotSize, schedule, ...)."""
        body = self.request(SYMBOL_BY_ID_REQ, {"ctidTraderAccountId": account_id, "symbolId": symbol_ids}, SYMBOL_BY_ID_RES)
        return body.get("symbol") or []

    def categories(self, account_id: int) -> list[dict]:
        return self.request(SYMBOL_CATEGORY_REQ, {"ctidTraderAccountId": account_id}, SYMBOL_CATEGORY_RES).get("symbolCategory") or []

    def asset_classes(self, account_id: int) -> list[dict]:
        return self.request(ASSET_CLASS_LIST_REQ, {"ctidTraderAccountId": account_id}, ASSET_CLASS_LIST_RES).get("assetClass") or []

    def trendbars(
        self, account_id: int, symbol_id: int, timeframe: str, start: int, end: int, count: int | None = None
    ) -> tuple[list[dict], bool]:
        """Bars (oldest first) opening in [start, end] (unix seconds), and whether more exist in the range."""
        payload = {
            "ctidTraderAccountId": account_id,
            "symbolId": symbol_id,
            "period": PERIODS[timeframe],
            "fromTimestamp": int(start) * 1000,
            "toTimestamp": int(end) * 1000,
        }
        if count:
            payload["count"] = int(count)
        body = self.request(TRENDBARS_REQ, payload, TRENDBARS_RES)
        bars = sorted((bar_from_trendbar(t) for t in body.get("trendbar") or []), key=lambda b: b["time"])
        return bars, bool(body.get("hasMore"))


def refresh_tokens(client_id: str, client_secret: str, refresh_token: str, timeout: float = 20) -> dict:
    """New access and refresh tokens (the old ones stop working). Raises ProviderError on failure."""
    import httpx

    try:
        res = httpx.post(
            TOKEN_URL,
            params={"grant_type": "refresh_token", "refresh_token": refresh_token, "client_id": client_id, "client_secret": client_secret},
            timeout=timeout,
        )
        body = res.json()
    except Exception as exc:  # noqa: BLE001
        raise ProviderError(f"cTrader token refresh failed: {exc}") from exc
    if not body.get("accessToken"):
        raise ProviderError(f"cTrader token refresh failed: {body.get('description') or body.get('errorCode') or body}")
    return body
