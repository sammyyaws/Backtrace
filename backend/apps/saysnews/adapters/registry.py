"""
Adapter registry. Adapters (code) are registered here by id; sources (configuration) are Source rows
in the admin that name an adapter id.

  build(source)                      a fresh adapter for a Source row
  register_adapter(id, cls)          add an adapter (or replace one in tests)
"""

from django.conf import settings

from .base import SourceAdapter, SourceError, config_for

ADAPTERS: dict[str, type[SourceAdapter]] = {
    # Phase 2 registers the first real adapters here, e.g. "fred": FredAdapter.
}


def register_adapter(adapter_id: str, cls: type[SourceAdapter]) -> None:
    ADAPTERS[adapter_id] = cls


def unregister_adapter(adapter_id: str) -> None:
    ADAPTERS.pop(adapter_id, None)


def adapter_choices() -> list[tuple[str, str]]:
    return [(k, f"{k}: {ADAPTERS[k].description}" if ADAPTERS[k].description else k) for k in sorted(ADAPTERS)]


def build(source) -> SourceAdapter:
    cls = ADAPTERS.get(source.adapter)
    if cls is None:
        raise SourceError(f"No adapter called {source.adapter!r} is installed.")
    return cls(config_for(source, settings.SAYSNEWS["HTTP_TIMEOUT_SECONDS"]))
