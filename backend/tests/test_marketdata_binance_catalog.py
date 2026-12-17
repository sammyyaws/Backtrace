"""Binance's symbol list for the catalog (most traded USDT spot pairs)."""

import httpx
import pytest

from apps.marketdata.providers.binance import BinanceAdapter, precision_of

EXCHANGE_INFO = {
    "symbols": [
        {
            "symbol": "BTCUSDT",
            "baseAsset": "BTC",
            "quoteAsset": "USDT",
            "status": "TRADING",
            "filters": [{"filterType": "PRICE_FILTER", "tickSize": "0.01000000"}],
        },
        {
            "symbol": "PEPEUSDT",
            "baseAsset": "PEPE",
            "quoteAsset": "USDT",
            "status": "TRADING",
            "filters": [{"filterType": "PRICE_FILTER", "tickSize": "0.00000001"}],
        },
        {
            "symbol": "JUPUSDT",
            "baseAsset": "JUP",
            "quoteAsset": "USDT",
            "status": "TRADING",
            "filters": [{"filterType": "PRICE_FILTER", "tickSize": "0.00010000"}],
        },
        {"symbol": "USDCUSDT", "baseAsset": "USDC", "quoteAsset": "USDT", "status": "TRADING", "filters": []},  # stablecoin: out
        {"symbol": "ETHBTC", "baseAsset": "ETH", "quoteAsset": "BTC", "status": "TRADING", "filters": []},  # not USDT: out
        {"symbol": "OLDUSDT", "baseAsset": "OLD", "quoteAsset": "USDT", "status": "BREAK", "filters": []},  # not trading: out
    ]
}
TICKERS = [
    {"symbol": "BTCUSDT", "quoteVolume": "900"},
    {"symbol": "PEPEUSDT", "quoteVolume": "50"},
    {"symbol": "JUPUSDT", "quoteVolume": "70"},
]


def adapter():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/exchangeInfo"):
            return httpx.Response(200, json=EXCHANGE_INFO)
        if request.url.path.endswith("/ticker/24hr"):
            return httpx.Response(200, json=TICKERS)
        return httpx.Response(404)

    a = BinanceAdapter()
    a.client = httpx.Client(transport=httpx.MockTransport(handler))
    return a


def test_most_traded_usdt_pairs_first(settings):
    rows = adapter().list_instruments()
    assert [r["provider_symbol"] for r in rows] == ["BTCUSDT", "JUPUSDT", "PEPEUSDT"]
    btc, _, pepe = rows
    assert btc["symbol"] == "BTCUSD" and btc["price_precision"] == 2 and btc["asset_class"] == "crypto"
    assert pepe["price_precision"] == 8

    settings.MARKET_DATA = {**settings.MARKET_DATA, "BINANCE_MAX_SYMBOLS": 2}
    assert len(adapter().list_instruments()) == 2


@pytest.mark.parametrize(("tick", "decimals"), [("0.01000000", 2), ("1.00000000", 0), ("0.00000001", 8), (None, 2), ("x", 2)])
def test_precision_from_tick_size(tick, decimals):
    assert precision_of(tick) == decimals
