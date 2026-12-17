"""
Contract specifications for simulated trading, worked out from the instrument registry (asset class and
symbol), so no instrument list is hard-coded here.

    forex      1 lot = 100,000 units of the base currency, P/L in the quote currency
    metals     XAU 100 oz, XAG 5,000 oz; other commodities 100 units
    indices    1 lot = 1 x the index, P/L in the index's currency (US: USD, DE40: EUR, ...)
    crypto     1 lot = 1 coin, P/L in the quote (USDT counted as USD)
    synthetic  1 lot = 1 x the index, USD

P/L in another currency is converted to the account currency (USD) at the rate at that moment, from a
XXXUSD or USDXXX pair in the catalog.
"""

from dataclasses import dataclass
from decimal import Decimal

from apps.instruments.models import Instrument

USD_LIKE = {"USD", "USDT", "USDC", "BUSD", "FDUSD"}
CRYPTO_QUOTES = ("USDT", "USDC", "FDUSD", "BUSD", "USD", "BTC", "ETH")
INDEX_CURRENCY = [
    (("GER", "DE40", "DE30", "DAX", "FRA", "FR40", "EU50", "ESTX", "STOXX", "ESP", "IT40", "NED", "AEX"), "EUR"),
    (("UK100", "FTSE", "GBR"), "GBP"),
    (("JP225", "JPN", "NIKKEI", "N225"), "JPY"),
    (("AUS", "AU200"), "AUD"),
    (("HK", "HSI", "CHN"), "HKD"),
    (("SWI", "CH20", "SMI"), "CHF"),
]


@dataclass(frozen=True)
class Contract:
    size: Decimal  # units per lot
    min_lot: Decimal
    lot_step: Decimal
    quote: str  # currency P/L is made in
    default_spread: Decimal | None  # in price; None: a share of the price (see spread_for)
    relative_spread: Decimal  # used when default_spread is None


def _forex_pip(quote: str) -> Decimal:
    return Decimal("0.01") if quote == "JPY" else Decimal("0.0001")


def contract_for(instrument: Instrument) -> Contract:
    symbol = instrument.symbol.upper().replace("/", "")
    cls = instrument.asset_class
    if cls == Instrument.AssetClass.FOREX and len(symbol) >= 6:
        quote = symbol[3:6]
        return Contract(Decimal(100_000), Decimal("0.01"), Decimal("0.01"), quote, _forex_pip(quote), Decimal(0))
    if cls == Instrument.AssetClass.CRYPTO:
        quote = next((q for q in CRYPTO_QUOTES if symbol.endswith(q) and len(symbol) > len(q)), "USD")
        return Contract(Decimal(1), Decimal("0.0001"), Decimal("0.0001"), quote, None, Decimal("0.0002"))
    if cls == Instrument.AssetClass.COMMODITY:
        quote = symbol[-3:] if symbol[-3:].isalpha() and len(symbol) > 3 else "USD"
        if symbol.startswith("XAU"):
            return Contract(Decimal(100), Decimal("0.01"), Decimal("0.01"), quote, Decimal("0.30"), Decimal(0))
        if symbol.startswith("XAG"):
            return Contract(Decimal(5_000), Decimal("0.01"), Decimal("0.01"), quote, Decimal("0.03"), Decimal(0))
        return Contract(Decimal(100), Decimal("0.01"), Decimal("0.01"), quote, None, Decimal("0.0005"))
    if cls == Instrument.AssetClass.INDEX:
        quote = next((cur for prefixes, cur in INDEX_CURRENCY if symbol.startswith(prefixes)), "USD")
        return Contract(Decimal(1), Decimal("0.01"), Decimal("0.01"), quote, None, Decimal("0.0001"))
    # synthetic and anything else: 1 unit per lot, USD
    return Contract(Decimal(1), Decimal("0.01"), Decimal("0.01"), "USD", None, Decimal("0.0002"))


def spread_for(contract: Contract, price: Decimal, override: Decimal | None, tick: Decimal) -> Decimal:
    """The spread in price: the session's setting for the symbol, or the instrument's typical one."""
    if override is not None:
        return override
    if contract.default_spread is not None:
        return contract.default_spread
    raw = price * contract.relative_spread
    return max(tick, (raw / tick).to_integral_value() * tick) if tick > 0 else raw


def conversion_pairs(quote: str) -> list[tuple[str, bool]]:
    """Symbols that convert `quote` to USD, and whether the rate is the pair's price (True) or 1/price."""
    return [(f"{quote}USD", True), (f"USD{quote}", False)]


def find_rate_instrument(quote: str, prefer_provider: str) -> tuple[Instrument, bool] | None:
    for symbol, direct in conversion_pairs(quote):
        candidates = list(Instrument.objects.filter(symbol=symbol, status=Instrument.Status.ACTIVE))
        if candidates:
            candidates.sort(key=lambda i: i.provider != prefer_provider)
            return candidates[0], direct
    return None


def round_lots(quantity: Decimal, contract: Contract) -> Decimal:
    steps = (quantity / contract.lot_step).to_integral_value(rounding="ROUND_DOWN")
    return steps * contract.lot_step
