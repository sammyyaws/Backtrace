"""
FRED / ALFRED (Federal Reserve Bank of St. Louis). Free; needs an API key.
API: https://fred.stlouisfed.org/docs/api/fred/   Terms: https://fred.stlouisfed.org/docs/api/terms_of_use.html

Values come from fred/series/observations with output_type=1 (observations by real-time period), so each
row says when that value became public (`realtime_start`). The first row for a date is the first
publication; later rows are revisions. Schedules come from fred/release/dates, which lists future dates
when include_release_dates_with_no_data=true. FRED gives dates, not times, so the release time is
configuration.

Settings (Source.options, overridden per event by EconomicEvent.source_options):
  series_id        FRED series, e.g. CPIAUCSL                                     (event, required)
  units            FRED transformation: lin, chg, pch, pc1, ...                  (default lin)
  release_id       FRED release; looked up from the series when absent
  release_time     "08:30", local time of the release                            (default 08:30)
  release_tz       IANA zone of release_time                                     (default America/New_York)
  period_lag       how many periods before the release date the figure is for     (default 1)
                   (CPI out on 10 Dec is for November: 1). Weekly events use period_lag_days.
  period_lag_days  weekly events: days from the release date back to the week's date (claims: 5)
  lookback_days    how far back a "latest" run looks, for new values and revisions (default 400)
  history_start    first observation date a backfill fetches                     (default 2000-01-01)
"""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from datetime import time as dtime
from zoneinfo import ZoneInfo

import httpx

from .base import Document, Observation, ScheduledRelease, SourceAdapter, SourceError, SourceNotConfigured

DEFAULT_URL = "https://api.stlouisfed.org/fred/"
DEFAULTS = {
    "units": "lin",
    "release_time": "08:30",
    "release_tz": "America/New_York",
    "period_lag": 1,
    "period_lag_days": 0,
    "lookback_days": 400,
    "history_start": "2000-01-01",
}


def _date(text: str) -> date:
    return date.fromisoformat(text)


def period_for(observation_date: date, frequency: str) -> str:
    """FRED dates a monthly value on the 1st of its month and a quarterly one on the 1st of its quarter."""
    if frequency == "monthly":
        return f"{observation_date.year}-{observation_date.month:02d}"
    if frequency == "quarterly":
        return f"{observation_date.year}-Q{(observation_date.month - 1) // 3 + 1}"
    return observation_date.isoformat()


def period_released_on(release_date: date, frequency: str, lag: int, lag_days: int) -> str:
    """The reference period a release on `release_date` is for."""
    if frequency == "monthly":
        index = release_date.year * 12 + release_date.month - 1 - lag
        return f"{index // 12}-{index % 12 + 1:02d}"
    if frequency == "quarterly":
        index = release_date.year * 4 + (release_date.month - 1) // 3 - lag
        return f"{index // 4}-Q{index % 4 + 1}"
    return (release_date - timedelta(days=lag_days)).isoformat()


class FredAdapter(SourceAdapter):
    adapter = "fred"
    description = "FRED / ALFRED series and release calendars"
    supports_schedule = True
    supports_latest = True
    supports_history = True

    def __init__(self, config, client: httpx.Client | None = None):
        super().__init__(config)
        self.client = client or httpx.Client(timeout=config.timeout)
        self.min_interval = 60.0 / max(config.requests_per_minute, 1)
        self._last_request = 0.0
        self._release_ids: dict[str, int] = {}

    # ------------------------------------------------------------------ settings

    def settings_for(self, event) -> dict:
        return {**DEFAULTS, **self.config.options, **(event.source_options or {})}

    def release_moment(self, day: date, opts: dict) -> datetime:
        hour, minute = (int(x) for x in str(opts["release_time"]).split(":"))
        return datetime.combine(day, dtime(hour, minute), ZoneInfo(opts["release_tz"])).astimezone(UTC)

    # ------------------------------------------------------------------ HTTP

    def _get(self, path: str, **params) -> dict:
        if not self.config.api_key:
            raise SourceNotConfigured("FRED needs an API key: set the environment variable named on the source (FRED_API_KEY).")
        wait = self.min_interval - (time.monotonic() - self._last_request)
        if wait > 0:
            time.sleep(wait)
        url = (self.config.base_url or DEFAULT_URL).rstrip("/") + "/" + path
        try:
            response = self.client.get(url, params={**params, "api_key": self.config.api_key, "file_type": "json"})
        except httpx.HTTPError as exc:
            raise SourceError(f"FRED could not be reached: {exc}") from exc
        finally:
            self._last_request = time.monotonic()
        if response.status_code == 429:
            raise SourceError("FRED rate limit reached; try again in a minute.")
        try:
            body = response.json()
        except ValueError as exc:
            raise SourceError(f"FRED answered {response.status_code} with something that is not JSON.") from exc
        if response.status_code != 200:
            raise SourceError(f"FRED answered {response.status_code}: {body.get('error_message', 'no detail')}")
        return body

    @staticmethod
    def _public_url(path: str, **params) -> str:
        query = "&".join(f"{k}={v}" for k, v in params.items())
        return f"{DEFAULT_URL}{path}?{query}"  # without the key, for the raw record

    # ------------------------------------------------------------------ values

    def _observations(self, event, start: str, end: str | None = None) -> Document:
        opts = self.settings_for(event)
        series = opts.get("series_id")
        if not series:
            raise SourceNotConfigured(f"{event.code} has no series_id in its source options.")
        params = {
            "series_id": series,
            "units": opts["units"],
            "output_type": 1,
            # Real-time period from the first observation date: every value in range carries its true publication date.
            "realtime_start": start,
            "realtime_end": "9999-12-31",
            "observation_start": start,
        }
        if end:
            params["observation_end"] = end
        body = self._get("series/observations", **params)
        return Document(
            external_id=f"observations:{series}:{opts['units']}:{start}:{end or ''}",
            payload={"kind": "observations", "series_id": series, "units": opts["units"], "observations": body.get("observations", [])},
            url=self._public_url("series/observations", **params),
        )

    def _each(self, events, fetch) -> list[Document]:
        """Fetch per event; one event's problem (a wrong series id) is a warning, not a failed run."""
        documents, errors = [], []
        for event in events:
            try:
                documents.append(fetch(event))
            except SourceNotConfigured as exc:
                if not self.config.api_key:
                    raise  # nothing will work without the key
                errors.append(str(exc))
            except SourceError as exc:
                errors.append(f"{event.code}: {exc}")
        if errors and not documents:
            raise SourceError(errors[0] if len(errors) == 1 else f"{errors[0]} (and {len(errors) - 1} more)")
        self.warnings.extend(errors)
        return documents

    def fetch_latest(self, events) -> list[Document]:
        events = [e for e in events if e.frequency != "meeting"]
        today = datetime.now(UTC).date()

        def fetch(event):
            start = today - timedelta(days=int(self.settings_for(event)["lookback_days"]))
            return self._observations(event, start.isoformat())

        return self._each(events, fetch)

    def fetch_history(self, event, start: datetime | None, end: datetime | None) -> list[Document]:
        first = start.date().isoformat() if start else str(self.settings_for(event)["history_start"])
        return [self._observations(event, first, end.date().isoformat() if end else None)]

    # ------------------------------------------------------------------ schedules

    def _release_id(self, event) -> int:
        opts = self.settings_for(event)
        if opts.get("release_id"):
            return int(opts["release_id"])
        series = opts.get("series_id")
        if not series:
            raise SourceNotConfigured(f"{event.code} has no series_id in its source options.")
        if series not in self._release_ids:
            releases = self._get("series/release", series_id=series).get("releases") or []
            if not releases:
                raise SourceError(f"FRED lists no release for series {series}.")
            self._release_ids[series] = int(releases[0]["id"])
        return self._release_ids[series]

    def fetch_schedule(self, events, start: datetime | None, end: datetime | None) -> list[Document]:
        events = [e for e in events if e.frequency != "meeting"]
        by_release: dict[int, list] = defaultdict(list)
        for event in self._each(events, lambda e: (self._release_id(e), e)):
            by_release[event[0]].append(event[1])
        today = datetime.now(UTC).date()
        first = (start.date() if start else today) - timedelta(days=1)
        last = end.date() if end else today + timedelta(days=90)
        documents = []
        for release_id, members in sorted(by_release.items()):
            params = {"release_id": release_id, "include_release_dates_with_no_data": "true", "sort_order": "desc", "limit": 200}
            body = self._get("release/dates", **params)
            dates = sorted(d["date"] for d in body.get("release_dates", []) if first <= _date(d["date"]) <= last)
            series = sorted({self.settings_for(e)["series_id"] for e in members})
            documents.append(
                Document(
                    external_id=f"release-dates:{release_id}:{first}:{last}",
                    payload={"kind": "release_dates", "release_id": release_id, "series_ids": series, "dates": dates},
                    url=self._public_url("release/dates", **params),
                )
            )
        return documents

    # ------------------------------------------------------------------ parsing

    def parse(self, document: Document, events) -> list:
        payload = document.payload
        kind = payload.get("kind")
        if kind == "observations":
            return self._parse_observations(payload, events)
        if kind == "release_dates":
            return self._parse_dates(payload, events)
        raise SourceError(f"Unknown FRED document kind {kind!r}.")

    def _parse_observations(self, payload: dict, events) -> list[Observation]:
        matching = [
            e
            for e in events
            if self.settings_for(e).get("series_id") == payload["series_id"] and self.settings_for(e)["units"] == payload["units"]
        ]
        rows = sorted(payload.get("observations", []), key=lambda r: (r["date"], r["realtime_start"]))
        out = []
        for event in matching:
            opts = self.settings_for(event)
            for row in rows:
                if str(row.get("value", "")).strip() in ("", "."):
                    continue  # FRED's marker for a missing value
                out.append(
                    Observation(
                        event_code=event.code,
                        reference_period=period_for(_date(row["date"]), event.frequency),
                        value=row["value"],
                        vintage_at=self.release_moment(_date(row["realtime_start"]), opts),
                    )
                )
        return out

    def _parse_dates(self, payload: dict, events) -> list[ScheduledRelease]:
        series = set(payload.get("series_ids", []))
        out = []
        for event in events:
            opts = self.settings_for(event)
            if event.frequency == "meeting" or opts.get("series_id") not in series:
                continue
            seen: set[str] = set()
            for text in sorted(payload.get("dates", [])):
                day = _date(text)
                period = period_released_on(day, event.frequency, int(opts["period_lag"]), int(opts["period_lag_days"]))
                if period in seen:
                    continue  # later estimates of the same period (GDP second and third) are revisions, not new releases
                seen.add(period)
                out.append(ScheduledRelease(event.code, period, self.release_moment(day, opts)))
        return out
