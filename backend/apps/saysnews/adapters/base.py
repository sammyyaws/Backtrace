"""
Source adapter contract (SaysNews SRS v1.1 §4.3).

An adapter knows one source format. It fetches documents and parses them; it never touches the database.
The pipeline (pipeline.py) keeps every fetched document as a RawPayload before parsing it, so a parser
fix can rebuild records from what was already fetched (`manage.py reprocess_saysnews`).

    fetch_schedule(events, start, end) -> [Document]     release calendars
    fetch_latest(events)               -> [Document]     the newest published values
    fetch_history(event, start, end)   -> [Document]     past values (backfill)
    parse(document, events)            -> [ScheduledRelease | Observation]

`events` are EconomicEvent rows whose `source` is this adapter's source; their `source_options` say what
to ask for (a series id, a transformation). Adding a source that uses an existing format is a Source row
plus event rows in the admin. Only a new format needs a new adapter: subclass SourceAdapter in its own
module and register it in registry.py.
"""

from __future__ import annotations

import os
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal


class SourceError(Exception):
    """The source failed or returned something unusable."""


class SourceNotConfigured(SourceError):
    """A setting the adapter needs (an API key, a series id) is missing."""


@dataclass
class SourceConfig:
    """What an adapter gets from its Source row."""

    code: str
    base_url: str = ""
    options: dict = field(default_factory=dict)
    api_key: str = ""
    timeout: float = 10.0
    requests_per_minute: int = 60


@dataclass
class Document:
    """One fetched document, kept as a RawPayload. `payload` must be JSON-serialisable; for XML or HTML,
    wrap the text: {"text": "..."}."""

    external_id: str
    payload: dict | list
    url: str = ""
    published_at: datetime | None = None


@dataclass
class ScheduledRelease:
    event_code: str
    reference_period: str
    scheduled_at: datetime
    cancelled: bool = False


@dataclass
class Observation:
    """A published value. `value` may be a number or the source's text; normalise.py cleans it.
    `vintage_at` is when this value became public (first release or a revision), if the source says."""

    event_code: str
    reference_period: str
    value: Decimal | str | float | int | None
    text: str = ""
    vintage_at: datetime | None = None


Parsed = ScheduledRelease | Observation


class SourceAdapter:
    #: Adapter id used in Source.adapter.
    adapter: str = ""
    #: Shown in the admin.
    description: str = ""
    #: What the adapter can do.
    supports_schedule: bool = False
    supports_latest: bool = True
    supports_history: bool = False

    def __init__(self, config: SourceConfig):
        self.config = config
        #: Problems that did not stop the run (one event misconfigured); the pipeline marks the source degraded.
        self.warnings: list[str] = []

    def fetch_schedule(self, events: Iterable, start: datetime, end: datetime) -> list[Document]:
        raise SourceError(f"{self.adapter} does not publish a release calendar.")

    def fetch_latest(self, events: Iterable) -> list[Document]:
        raise SourceError(f"{self.adapter} cannot fetch latest values.")

    def fetch_history(self, event, start: datetime, end: datetime) -> list[Document]:
        raise SourceError(f"{self.adapter} cannot fetch history.")

    def parse(self, document: Document, events: Iterable) -> list[Parsed]:
        raise NotImplementedError


def config_for(source, timeout: float) -> SourceConfig:
    """The adapter's view of a Source row. The API key is read from the environment variable the row names."""
    return SourceConfig(
        code=source.code,
        base_url=source.base_url,
        options=dict(source.options or {}),
        api_key=os.environ.get(source.auth_env, "") if source.auth_env else "",
        timeout=timeout,
        requests_per_minute=source.requests_per_minute,
    )
