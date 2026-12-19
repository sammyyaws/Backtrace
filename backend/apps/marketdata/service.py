"""
Chart reads, repository first (spec §9.4, §25).

1. Pick the provider listing (requested, or the best healthy one by priority).
2. Work out which stored timeframe serves the request (the timeframe itself, or a smaller one that is
   aggregated: 45m from 15m, 3H from 1H, 5s from 1s).
3. Check coverage. Small missing ranges are fetched and stored now; large ones are returned partially
   (`partial: true`) and queued as a background backfill, so stored bars are never held back waiting
   for a provider.
4. Read the bars from the repository, add the forming bar (from the live feed when it's running),
   aggregate if needed, trim to `limit`.

Timeframes that aren't stored (seconds, by default), and providers whose licence forbids storage, are
read straight through from the provider and cached briefly, as before.
"""

import hashlib
import time as _time
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings
from django.core.cache import cache

from apps.instruments.models import Instrument

from . import ranges, repository
from .ingest import fetch_range
from .live import state
from .models import BackfillJob
from .providers.base import Candle, ProviderError
from .providers.registry import get_adapter, listings_for, native_timeframes
from .timeframes import TIMEFRAMES, bucket_start, next_bucket, plan, seconds, stored_timeframes
from .validation import clean

# Kept for imports elsewhere; the rule lives in timeframes.plan now.
DERIVED = {"5s": ("1s", 5), "15s": ("1s", 15), "30s": ("1s", 30), "3m": ("1m", 3), "45m": ("15m", 3), "2H": ("1H", 2), "3H": ("1H", 3)}


def max_candles() -> int:
    return settings.MARKET_DATA["MAX_CANDLES"]


def cache_seconds(timeframe: str) -> int:
    """Short for fast timeframes (the last bar is still forming), longer for slow ones."""
    return max(1, min(60, TIMEFRAMES[timeframe] // 10))


def aggregate(candles: list[Candle], timeframe_or_seconds) -> list[Candle]:
    """
    Merge bars into bars of a larger timeframe, on the same UTC boundaries as the frontend
    (src/lib/market/aggregate.ts): epoch-aligned intraday, Monday weeks, calendar months.
    A merged bar is closed only when its last part is closed and its period has ended.
    """
    if isinstance(timeframe_or_seconds, int):
        step = timeframe_or_seconds

        def bucket(t):
            return t - t % step
    else:
        tf = timeframe_or_seconds

        def bucket(t):
            return bucket_start(t, tf)

    out: list[Candle] = []
    for c in candles:
        b = bucket(c.time)
        if out and out[-1].time == b:
            last = out[-1]
            volume = None if last.volume is None and c.volume is None else (last.volume or 0) + (c.volume or 0)
            out[-1] = Candle(b, last.open, max(last.high, c.high), min(last.low, c.low), c.close, volume, c.is_closed)
        else:
            out.append(Candle(b, c.open, c.high, c.low, c.close, c.volume, c.is_closed))
    return out


def select_listing(instrument: Instrument, timeframe: str, provider_code: str | None = None, *, staff: bool = False):
    """The listing (instrument at a provider) that will serve this request, plus its adapter and plan."""
    if instrument.status != Instrument.Status.ACTIVE:
        raise ProviderError("Data for this instrument isn't available yet.", status=404)
    candidates = listings_for(instrument, need="historical", provider_code=provider_code)
    if not staff:
        candidates = [lst for lst in candidates if lst.provider.allow_public_display]
    if not candidates:
        if provider_code:
            raise ProviderError(f"{provider_code} doesn't provide data for this instrument.", status=404)
        raise ProviderError("No market data provider is available for this instrument yet.", status=404)
    unsupported = None
    for listing in candidates:
        adapter = get_adapter(listing.provider)
        native = native_timeframes(listing, adapter)
        stored = native & set(stored_timeframes()) if listing.provider.allow_storage else set()
        # Prefer the repository (a stored timeframe), else whatever the provider serves directly.
        how = plan(timeframe, stored) or plan(timeframe, native)
        if how:
            return listing, adapter, how
        unsupported = listing
    raise ProviderError(f"The {timeframe} timeframe isn't available for {unsupported.instrument.symbol}.", status=400)


def _window(timeframe: str, source_tf: str, factor: int, start, end, limit, now) -> tuple[int, int]:
    """Bar-open-time window [a, b] to read in the source timeframe. Bars open at or after `start`."""
    span = limit * factor * seconds(source_tf)
    if start is not None:
        a = start if bucket_start(start, timeframe) == start else next_bucket(start, timeframe)
        b = min(end if end is not None else a + span, now)
    else:
        b = min(end if end is not None else now, now)
        a = bucket_start(max(0, b - span), timeframe)
    return a, b


def get_candles(
    instrument: Instrument,
    timeframe: str,
    *,
    start: int | None = None,
    end: int | None = None,
    limit: int = 500,
    provider: str | None = None,
    staff: bool = False,
    now: int | None = None,
) -> dict:
    listing, adapter, (source_tf, factor) = select_listing(instrument, timeframe, provider, staff=staff)
    now = int(now if now is not None else _time.time())
    a, b = _window(timeframe, source_tf, factor, start, end, limit, now)
    historical = b < bucket_start(now, timeframe)  # the window ends before the forming bar: immutable
    key = (
        "md:candles:"
        + hashlib.sha1(
            f"{listing.instrument_id}|{listing.provider_id}|{timeframe}|{start}|{end}|{limit}".encode(), usedforsecurity=False
        ).hexdigest()
    )
    if (hit := cache.get(key)) is not None:
        return hit

    meta = {"partial": False, "backfill": None, "source": "repository"}
    use_repository = listing.provider.allow_storage and source_tf in stored_timeframes()
    if use_repository:
        bars = _from_repository(listing, adapter, source_tf, a, b, now, meta, forward=start is not None)
    else:
        meta["source"] = "provider"
        wanted = limit * factor + factor
        if wanted > adapter.max_per_request and source_tf in INTRADAY:
            raw = _fetch_pages(adapter, listing.provider_symbol, source_tf, a, b, newest_first=start is None, bucket=timeframe)
        else:
            raw = adapter.get_historical_data(
                listing.provider_symbol,
                source_tf,
                start=a if start is not None else None,
                end=b,
                limit=min(wanted, adapter.max_per_request),
            )
        bars = [c.with_closed(next_bucket(c.time, source_tf) <= now) for c in clean(raw)]

    if source_tf != timeframe:
        bars = aggregate(bars, timeframe)
    bars = bars[:limit] if start is not None and end is None else bars[-limit:]

    data = {
        "instrument": instrument.id,
        "timeframe": timeframe,
        "provider": listing.provider_id,
        "simulated": adapter.simulated,
        "candles": [c.as_dict() for c in bars],
        **meta,
    }
    # Partial (the rest is still downloading): cached briefly, so asking again soon gets more.
    ttl = 3 if meta["partial"] else 3600 if historical else cache_seconds(timeframe)
    cache.set(key, data, ttl)
    return data


INTRADAY = frozenset(tf for tf in TIMEFRAMES if tf.endswith(("s", "m", "H")))
_PAGE_WORKERS = 4


def _fetch_pages(adapter, symbol: str, tf: str, a: int, b: int, *, newest_first: bool, bucket: str) -> list[Candle]:
    """
    Bars in [a, b] when that's more than one provider request, e.g. 1000 30s bars from 30,000 1s bars that
    aren't stored. Split into windows of one request each, fetched a few at a time; at most
    MARKET_DATA["PASSTHROUGH_MAX_PAGES"] windows, keeping the newest (or, for a forward read, the oldest).
    """
    step = seconds(tf)
    span = adapter.max_per_request * step
    windows = []
    if newest_first:
        hi = b
        while hi >= a:
            windows.append((max(a, hi - span + step), hi))
            hi -= span
    else:
        lo = a
        while lo <= b:
            windows.append((lo, min(b, lo + span - step)))
            lo += span
    max_pages = settings.MARKET_DATA["PASSTHROUGH_MAX_PAGES"]
    windows = windows[: min(max_pages, getattr(adapter, "passthrough_max_pages", max_pages))]
    # Cut short by the cap: keep only whole `bucket` bars, so the edge bar isn't built from part of its data.
    lo, hi = min(w[0] for w in windows), max(w[1] for w in windows)
    if lo > a and bucket_start(lo, bucket) != lo:
        lo = next_bucket(lo, bucket)
    if hi < b:
        hi = bucket_start(hi + step, bucket) - step

    def fetch(window):
        lo, hi = window
        return adapter.get_historical_data(symbol, tf, start=lo, end=hi, limit=adapter.max_per_request)

    with ThreadPoolExecutor(max_workers=min(_PAGE_WORKERS, len(windows))) as pool:
        pages = list(pool.map(fetch, windows))
    by_time = {c.time: c for page in pages for c in page if lo <= c.time <= hi}
    return [by_time[t] for t in sorted(by_time)]


def _from_repository(listing, adapter, tf: str, a: int, b: int, now: int, meta: dict, *, forward: bool = False) -> list[Candle]:
    instrument_id, provider = listing.instrument_id, listing.provider_id
    step = seconds(tf)
    forming = bucket_start(now, tf)
    want_end = min(next_bucket(b, tf), forming)  # closed bars only; the forming bar is handled below
    covered, earliest = repository.covered_ranges(instrument_id, provider, tf)
    lo = max(a, earliest) if earliest else a
    missing = ranges.missing(lo, want_end, covered) if want_end > lo else []

    if missing:
        sync_budget = settings.MARKET_DATA["SYNC_FETCH_MAX_BARS"] * step
        if ranges.total(missing) <= sync_budget:
            for m_a, m_b in missing:
                fetch_range(listing, adapter, tf, m_a, m_b, now=now)
        else:
            # Fetch the part the chart shows first now and queue the rest: the newest bars, or, for a read
            # from a start date (replay, backtesting), the oldest ones, so the bars at that date arrive.
            now_part, later, budget = [], [], sync_budget
            for m_a, m_b in missing if forward else reversed(missing):
                take = min(budget, m_b - m_a)
                if take > 0:
                    now_part.append([m_a, m_a + take] if forward else [m_b - take, m_b])
                    budget -= take
                if forward and m_a + take < m_b:
                    later.append([m_a + take, m_b])
                elif not forward and m_b - take > m_a:
                    later.append([m_a, m_b - take])
            for m_a, m_b in now_part:
                fetch_range(listing, adapter, tf, m_a, m_b, now=now)
            from .jobs import enqueue

            jobs = [enqueue(listing, tf, m_a, m_b, reason=BackfillJob.Reason.READ_THROUGH, priority=10) for m_a, m_b in later]
            meta["partial"] = True
            meta["backfill"] = next((j.pk for j in jobs if j), None)

    bars = repository.load(instrument_id, provider, tf, a, b)
    if b >= forming:
        if current := _forming_bar(listing, adapter, tf, now):
            bars = [c for c in bars if c.time < current.time] + [current]
    return bars


def _forming_bar(listing, adapter, tf: str, now: int) -> Candle | None:
    """The bar still in progress: from the live feed when it's streaming this series, else the provider."""
    live = state.active_candle(listing.instrument_id, listing.provider_id, tf)
    if live is not None and live.time == bucket_start(now, tf):
        return live
    key = f"md:forming:{listing.instrument_id}:{listing.provider_id}:{tf}"
    if (hit := cache.get(key)) is not None:
        return state.candle_from_state(hit) if hit else None
    start = bucket_start(now, tf)
    try:
        raw = adapter.get_historical_data(listing.provider_symbol, tf, start=start, end=now, limit=1)
    except ProviderError:
        return None
    bars = [c for c in clean(raw) if c.time == start]
    current = bars[0].with_closed(False) if bars else None
    cache.set(key, state.candle_to_state(current) if current else {}, cache_seconds(tf))
    if current is not None and listing.provider.allow_storage:
        repository.upsert(listing.instrument_id, listing.provider_id, tf, [current])
    return current


def latest_candle(instrument: Instrument, timeframe: str, provider: str | None = None, staff: bool = False) -> dict:
    data = get_candles(instrument, timeframe, limit=1, provider=provider, staff=staff)
    return {**data, "candle": data["candles"][-1] if data["candles"] else None}


# ---------------------------------------------------------------- quotes


def get_quotes(instruments: list[Instrument], *, staff: bool = False) -> dict[str, dict]:
    """Latest quote per instrument: from the live feed when fresh, else the provider (cached 5s).
    Instruments without data are simply absent (the UI shows "no data", never a made-up price)."""
    out: dict[str, dict] = {}
    pending: dict[str, list] = {}
    for inst in instruments:
        if inst.status != Instrument.Status.ACTIVE:
            continue
        if (q := state.latest_quote(inst.id)) is not None:
            out[inst.id] = q.as_dict()
            continue
        for listing in listings_for(inst, need="historical"):
            if staff or listing.provider.allow_public_display:
                pending.setdefault(listing.provider_id, []).append(listing)
                break
    for provider_code, listings in pending.items():
        key = "md:quotes:" + provider_code + ":" + ",".join(sorted(lst.provider_symbol for lst in listings))
        quotes = cache.get(key)
        if quotes is None:
            adapter = get_adapter(listings[0].provider)
            try:
                raw = adapter.get_latest_quotes([lst.provider_symbol for lst in listings])
            except ProviderError:
                raw = {}
            quotes = {}
            for lst in listings:
                q = raw.get(lst.provider_symbol)
                if q is not None and q.price is not None:
                    data = q.as_dict()
                    data.update(instrumentId=lst.instrument_id, marketType=lst.instrument.asset_class, ingestedAt=_time.time())
                    quotes[lst.instrument_id] = data
            cache.set(key, quotes, 5)
        out.update(quotes)
    return out
