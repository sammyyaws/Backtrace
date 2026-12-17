"""
Provider symbol catalogs: bring every symbol a provider offers into the instrument catalog.

    python manage.py sync_symbols                 every provider whose adapter can list its symbols
    python manage.py sync_symbols --provider deriv

Adapters that can list their symbols implement `list_instruments()`, returning Instrument fields
(provider_symbol, symbol, name, asset_class, market, price_precision, tick_size, trading_session,
suspended). Each one becomes an Instrument "<provider>:<provider_symbol>" with a ProviderInstrument
mapping, so the search bars find it and charts load it straight away. Safe to run again: rows are
updated, new symbols added, and symbols the provider no longer lists are marked unavailable (never
deleted, so watchlists that hold them keep working). Runs daily from Celery beat.
"""

import logging
from dataclasses import dataclass, field

from django.conf import settings
from django.db import transaction

from apps.instruments.models import Instrument

from .models import Provider, ProviderInstrument
from .providers import registry

logger = logging.getLogger("saysticks.marketdata.symbols")

# Catalog order: after the seed instruments, grouped by asset class.
CLASS_ORDER = {"synthetic": 0, "forex": 1, "index": 2, "commodity": 3, "stock": 4, "crypto": 5}
SORT_BASE = 1000


@dataclass
class SyncResult:
    provider: str
    created: int = 0
    updated: int = 0
    unavailable: int = 0
    skipped_markets: set[str] = field(default_factory=set)

    @property
    def total(self) -> int:
        return self.created + self.updated

    def __str__(self) -> str:
        text = f"{self.provider}: {self.total} symbols ({self.created} new), {self.unavailable} no longer listed"
        if self.skipped_markets:
            text += f"; markets left out: {', '.join(sorted(self.skipped_markets))}"
        return text


def listable_providers() -> list[Provider]:
    out = []
    for provider in Provider.objects.filter(is_enabled=True):
        adapter_cls = registry.ADAPTERS.get(provider.adapter)
        if adapter_cls is not None and hasattr(adapter_cls, "list_instruments"):
            out.append(provider)
    return out


def allowed_markets(code: str) -> set[str] | None:
    markets = settings.MARKET_DATA.get(f"{code.upper()}_MARKETS")
    return set(markets) if markets else None


def sync_provider(provider: Provider | str) -> SyncResult:
    if isinstance(provider, str):
        provider = Provider.objects.get(code=provider)
    adapter = registry.get_adapter(provider)
    rows = adapter.list_instruments()
    result = SyncResult(provider.code)
    markets = allowed_markets(provider.code)

    wanted = []
    for row in rows:
        if markets is not None and row.get("market") and row["market"] not in markets:
            result.skipped_markets.add(row["market"])
            continue
        wanted.append(row)
    # By asset class, then the provider's own ranking when it gives one (Binance: by volume), else name.
    wanted.sort(key=lambda r: (CLASS_ORDER.get(r["asset_class"], 9), r.get("rank", 0), r["name"].lower()))

    seen: set[str] = set()
    with transaction.atomic():
        for order, row in enumerate(wanted):
            instrument_id = f"{provider.code}:{row['provider_symbol']}"
            seen.add(instrument_id)
            defaults = {
                "symbol": row["symbol"][:32],
                "provider_symbol": row["provider_symbol"][:32],
                "name": row["name"][:120],
                "asset_class": row["asset_class"],
                "exchange": provider.name[:64],
                "provider": provider.code,
                "price_precision": row["price_precision"],
                "tick_size": row["tick_size"],
                "trading_session": row["trading_session"],
                "status": Instrument.Status.UNAVAILABLE if row.get("suspended") else Instrument.Status.ACTIVE,
                "sort_order": SORT_BASE + CLASS_ORDER.get(row["asset_class"], 9) * 1000 + order,
            }
            instrument, created = Instrument.objects.update_or_create(id=instrument_id, defaults=defaults)
            if created:
                result.created += 1
            else:
                result.updated += 1
            ProviderInstrument.objects.update_or_create(
                instrument=instrument,
                provider=provider,
                defaults={"provider_symbol": row["provider_symbol"], "is_active": not row.get("suspended")},
            )

        gone = Instrument.objects.filter(provider=provider.code).exclude(id__in=seen)
        result.unavailable = gone.exclude(status=Instrument.Status.UNAVAILABLE).update(status=Instrument.Status.UNAVAILABLE)
        ProviderInstrument.objects.filter(provider=provider, instrument_id__in=gone.values("id")).update(is_active=False)

    logger.info("%s", result)
    return result


def sync_all() -> list[SyncResult]:
    results = []
    for provider in listable_providers():
        try:
            results.append(sync_provider(provider))
        except Exception:
            logger.exception("Symbol sync failed for %s", provider.code)
    return results
