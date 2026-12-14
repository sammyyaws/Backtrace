"""
The seed catalog, kept in step with src/lib/market/instruments.ts. Applied by a data migration and
by `manage.py sync_instruments` (safe to run again: updates existing rows, adds new ones).
"""


def _crypto(symbol: str, name: str, precision: int = 2) -> dict:
    return {
        "id": f"binance:{symbol}",
        "symbol": symbol.removesuffix("USDT") + "USD",
        "provider_symbol": symbol,
        "name": name,
        "asset_class": "crypto",
        "exchange": "Binance",
        "provider": "binance",
        "price_precision": precision,
        "tick_size": f"{10**-precision:.{precision}f}",
        "trading_session": "24x7",
        "status": "active",
    }


def _pending(symbol: str, name: str, asset_class: str, precision: int) -> dict:
    return {
        "id": f"unassigned:{symbol}",
        "symbol": symbol,
        "provider_symbol": symbol,
        "name": name,
        "asset_class": asset_class,
        "exchange": "—",
        "provider": "unassigned",
        "price_precision": precision,
        "tick_size": f"{10**-precision:.{precision}f}",
        "trading_session": "24x5" if asset_class == "forex" else "exchange",
        "status": "unavailable",
    }


CATALOG = [
    _crypto("BTCUSDT", "Bitcoin / Tether"),
    _crypto("ETHUSDT", "Ethereum / Tether"),
    _crypto("SOLUSDT", "Solana / Tether"),
    _pending("XAUUSD", "Gold / US Dollar", "commodity", 2),
    _pending("EURUSD", "Euro / US Dollar", "forex", 5),
    _pending("GBPUSD", "British Pound / US Dollar", "forex", 5),
    _pending("USDJPY", "US Dollar / Japanese Yen", "forex", 3),
    _pending("AUDUSD", "Australian Dollar / US Dollar", "forex", 5),
    _pending("NAS100", "Nasdaq 100", "index", 2),
    _pending("US30", "Dow Jones 30", "index", 2),
    _pending("SPX500", "S&P 500", "index", 2),
]

DEFAULT_INSTRUMENT_ID = "binance:BTCUSDT"


def sync_catalog(Instrument) -> int:  # noqa: N803 - accepts the historical model in migrations
    for order, row in enumerate(CATALOG):
        Instrument.objects.update_or_create(id=row["id"], defaults={**row, "sort_order": order})
    return len(CATALOG)
