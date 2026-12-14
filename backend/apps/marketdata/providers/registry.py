"""Provider registry. Add a provider here (and give its instruments that provider id) to serve new markets."""

from .base import MarketDataProvider, ProviderError
from .binance import BinanceProvider

_FACTORIES = {"binance": BinanceProvider}
_instances: dict[str, MarketDataProvider] = {}


def get_provider(provider_id: str) -> MarketDataProvider:
    if provider_id not in _FACTORIES:
        raise ProviderError("No market data provider is available for this instrument yet.", status=404)
    if provider_id not in _instances:
        _instances[provider_id] = _FACTORIES[provider_id]()
    return _instances[provider_id]


def register(provider_id: str, factory) -> None:
    """Register (or replace, e.g. in tests) a provider factory."""
    _FACTORIES[provider_id] = factory
    _instances.pop(provider_id, None)
