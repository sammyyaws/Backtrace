"""
The seed catalog, kept in step with src/lib/market/instruments.ts (SEED_INSTRUMENTS). Applied by a data migration and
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
    """An instrument listed before it had a data provider. No longer seeded (providers list the real
    symbols now); kept for tests that need an unavailable instrument."""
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
]
# Forex, indices, commodities and synthetics come from providers (`manage.py sync_symbols`: Deriv).

DEFAULT_INSTRUMENT_ID = "binance:BTCUSDT"


def sync_catalog(Instrument) -> int:  # noqa: N803 - accepts the historical model in migrations
    for order, row in enumerate(CATALOG):
        Instrument.objects.update_or_create(id=row["id"], defaults={**row, "sort_order": order})
    return len(CATALOG)
