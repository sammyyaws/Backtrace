"""Binance spot klines (public, no key). https://developers.binance.com/docs/binance-spot-api-docs/rest-api"""

import httpx
from django.conf import settings

from .base import Candle, MarketDataProvider, ProviderError


class BinanceProvider(MarketDataProvider):
    id = "binance"
    native = {
        "1s": "1s",
        "1m": "1m",
        "3m": "3m",
        "5m": "5m",
        "15m": "15m",
        "30m": "30m",
        "1H": "1h",
        "2H": "2h",
        "4H": "4h",
        "1D": "1d",
        "1W": "1w",
        "1M": "1M",
    }
    max_per_request = 1000

    def __init__(self, client: httpx.Client | None = None):
        cfg = settings.MARKET_DATA
        self.base_url = cfg["BINANCE_API_URL"].rstrip("/")
        self.client = client or httpx.Client(timeout=cfg["TIMEOUT_SECONDS"])

    def fetch(self, symbol, interval, *, start, end, limit):
        params: dict[str, str | int] = {"symbol": symbol, "interval": interval, "limit": min(limit, self.max_per_request)}
        if start is not None:
            params["startTime"] = start * 1000
        if end is not None:
            params["endTime"] = end * 1000
        try:
            response = self.client.get(f"{self.base_url}/klines", params=params)
        except httpx.HTTPError as exc:
            raise ProviderError("Binance can't be reached right now.") from exc
        if response.status_code == 400:
            raise ProviderError("Binance doesn't recognise this symbol or range.", status=400)
        if response.status_code == 429 or response.status_code == 418:
            raise ProviderError("Binance is rate limiting requests. Try again shortly.", status=503)
        if response.status_code != 200:
            raise ProviderError(f"Binance answered {response.status_code}.")
        try:
            rows = response.json()
            return [
                Candle(time=int(r[0]) // 1000, open=float(r[1]), high=float(r[2]), low=float(r[3]), close=float(r[4]), volume=float(r[5]))
                for r in rows
            ]
        except (ValueError, TypeError, IndexError, KeyError) as exc:
            raise ProviderError("Binance returned data in an unexpected format.") from exc
