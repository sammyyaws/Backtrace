"""
Provider registry (spec §4.1, §16).

Adapters (code) are registered here by adapter id. Providers (configuration: URLs, credentials,
limits, priority, licensing, health) are Provider rows managed in the admin, and point at an adapter.
Instruments reach providers through ProviderInstrument mappings.

  get_adapter("binance")             the adapter instance for a Provider row
  listings_for(instrument, ...)      eligible (listing, provider) pairs, best first
"""

import threading

from django.conf import settings

from ..models import Provider, ProviderInstrument
from .base import ProviderAdapter, ProviderConfig, ProviderError
from .binance import BinanceAdapter
from .ctrader import CTraderAdapter
from .deriv import DerivAdapter
from .dukascopy import DukascopyAdapter
from .mock import MockAdapter

ADAPTERS: dict[str, type[ProviderAdapter]] = {
    "binance": BinanceAdapter,
    "ctrader": CTraderAdapter,
    "deriv": DerivAdapter,
    "dukascopy": DukascopyAdapter,
    "mock": MockAdapter,
}

_overrides: dict[str, object] = {}  # provider code -> factory (tests, or a custom build)
_instances: dict[tuple[str, str], ProviderAdapter] = {}
_lock = threading.Lock()


def register(code: str, factory) -> None:
    """Use `factory(config)` (or `factory()`) for provider `code`, replacing the configured adapter."""
    _overrides[code] = factory
    clear_cache()


def register_adapter(adapter_id: str, cls: type[ProviderAdapter]) -> None:
    ADAPTERS[adapter_id] = cls
    clear_cache()


def clear_cache() -> None:
    with _lock:
        _instances.clear()


def adapter_choices() -> list[tuple[str, str]]:
    return [(k, k) for k in sorted(ADAPTERS)]


def _config(provider: Provider) -> ProviderConfig:
    return ProviderConfig(
        code=provider.code,
        rest_url=provider.rest_url,
        ws_url=provider.ws_url,
        credentials=provider.credentials,
        timeout=settings.MARKET_DATA["TIMEOUT_SECONDS"],
    )


def build(provider: Provider) -> ProviderAdapter:
    """A fresh adapter (the live worker wants its own connection per feed)."""
    factory = _overrides.get(provider.code) or ADAPTERS.get(provider.adapter)
    if factory is None:
        raise ProviderError(f"No adapter called {provider.adapter!r} is installed.", status=500)
    try:
        return factory(_config(provider))
    except TypeError:
        return factory()  # simple factories in tests take no config


def get_adapter(provider: Provider | str) -> ProviderAdapter:
    """Shared adapter for REST work. Rebuilt when the Provider row changes."""
    if isinstance(provider, str):
        provider = Provider.objects.filter(code=provider).first()
        if provider is None:
            raise ProviderError("No market data provider is available for this instrument yet.", status=404)
    key = (provider.code, provider.updated_at.isoformat() if provider.updated_at else "")
    with _lock:
        adapter = _instances.get(key)
        if adapter is None:
            for old in [k for k in _instances if k[0] == provider.code]:
                _instances.pop(old)
            adapter = _instances[key] = build(provider)
    return adapter


def native_timeframes(listing: ProviderInstrument, adapter: ProviderAdapter) -> set[str]:
    tfs = set(adapter.native)
    if listing.provider.timeframes:
        tfs &= set(listing.provider.timeframes)
    if listing.timeframes:
        tfs &= set(listing.timeframes)
    return tfs


def listings_for(instrument, *, need: str = "historical", provider_code: str | None = None, include_down: bool = False):
    """
    Active mappings of an instrument to enabled providers that can serve `need` ("historical" or
    "live"), best first: healthy before degraded, then the mapping's priority, then the provider's.
    """
    qs = ProviderInstrument.objects.select_related("provider").filter(instrument=instrument, is_active=True, provider__is_enabled=True)
    if provider_code:
        qs = qs.filter(provider_id=provider_code)
    qs = qs.filter(provider__supports_live=True) if need == "live" else qs.filter(provider__supports_historical=True)
    health = {Provider.Status.CONNECTED: 0, Provider.Status.UNKNOWN: 0, Provider.Status.DEGRADED: 1, Provider.Status.DOWN: 2}
    rows = [lst for lst in qs if include_down or lst.provider.status != Provider.Status.DOWN or provider_code]
    return sorted(rows, key=lambda lst: (health.get(lst.provider.status, 3), lst.priority, lst.provider.priority))
