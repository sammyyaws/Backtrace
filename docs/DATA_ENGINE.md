# SaysTicks Data Engine

How market data gets into SaysTicks, where it is kept, and how it reaches charts. Code:
`backend/apps/marketdata/`. The requirements this implements are the Data Engine SRS; the
[differences](#how-this-differs-from-the-spec) section lists where the build departs from it and why.

**The principle:** SaysTicks keeps its own normalized history. Providers are sources, not storage.
A chart reads from the repository first; anything missing is fetched once, stored, and never asked
for again. Live data is stored as it streams, so the repository grows while the platform runs.

```
Providers (Binance, Mock, ... )
   │  adapters: providers/*.py, one common contract, canonical types out
   ▼
Ingestion ── REST history: ingest.fetch_range (pages, rate limits, retries via jobs)
          └─ live streams: live/worker.py (one connection per provider, shared by all viewers)
   ▼
Normalization + validation (validation.py: Decimal prices, UTC seconds, OHLC rules, duplicates, outliers)
   ▼
├── Historical repository   marketdata_candle (PostgreSQL), repository.py
├── Coverage registry       DataCoverage: what is held, gaps, freshness, backfill + quality status
├── Live state              Redis: latest quotes, forming bars, feed health, who is watching what
├── Candle aggregation      service.aggregate (reads), live/aggregator.py (live), jobs.roll_up (stored)
└── Distribution
     ├── REST   /api/market-data/...
     └── WebSocket  /ws/market-data/  (Django Channels over Redis)
   ▼
Chart, watchlists, and later indicators / backtesting / alerts (none of them talk to providers)
```

## Processes

| Process | Command | Does |
| --- | --- | --- |
| API | `uvicorn config.asgi:application` | REST + WebSockets (ASGI) |
| Feed worker | `python manage.py run_feeds` | Live provider connections, stores closed bars, publishes updates |
| Celery worker | `celery -A config worker` | Backfills, preloads |
| Celery beat | `celery -A config beat` | Schedules preload planning, roll-ups, gap scans, retention |
| PostgreSQL | | Repository and registry |
| Redis | | Cache, live state, channel layer, Celery broker |

`docker compose up --build` starts all of them. Without Redis the API still serves history (in-process
cache) but there is no live feed, and queued history jobs wait for `python manage.py run_jobs --loop`.

## Providers

A **provider** is a row in Admin › Market data › Providers: adapter, URLs, encrypted credentials,
capabilities, request and subscription limits, priority, licensing flags and health. An **adapter**
is the code that speaks the provider's API (`providers/binance.py`, `providers/mock.py`).
A **listing** (`ProviderInstrument`) says "provider X calls instrument Y by symbol Z", so one
instrument can have several providers without being duplicated.

Seeded: `binance` (enabled, crypto), `deriv` (enabled: synthetic indices, plus forex, stock indices
and commodities), `dukascopy` (enabled, history only: forex, stock indices, metals, oil) and `mock` (disabled; deterministic simulated data for development and tests, always
marked `simulated: true`). Every instrument whose `provider` field names a registered provider gets a
listing automatically.

### Dukascopy (deep history)

`providers/dukascopy.py` reads Dukascopy Bank's public historical datafeed: LZMA-compressed `.bi5`
candle files per day (1m bars), month (1H) and year (1D), BID side, prices in points scaled by each
instrument's decimal factor (the `INSTRUMENTS` table). Forex goes back to 2003, the stock indices to
2011-2014. There is no live data. A period's file appears once the period is over, so the current
month's hours and the current year's days are rolled up from the finer files, and today's minutes
arrive tomorrow: adapters can define `coverage_until(now)`, and the ingest never records anything
after it as fetched. Other timeframes (5m, 4H, 1W, ...) are aggregated by the engine as usual. Its candles
need a signed-in account (`MARKET_DATA_BACKTEST_ONLY_PROVIDERS`): it is meant for backtesting
sessions, and keeping it off the open chart API keeps casual browsing off its request budget. Fetched
bars are stored, so replaying the same range again doesn't download it again.

### Deriv and symbol catalogs

`providers/deriv.py` talks to Deriv's public WebSocket (no login: `DERIV_APP_ID` identifies the app;
`DERIV_API_TOKEN` is kept for account features later and is not sent for prices). History is
`ticks_history` with `style: candles` (1m–4H and 1D native, the rest aggregated); live data is one
subscribed 1m candle stream per symbol, whose updates arrive on every tick. Deriv has no 24h ticker,
so quotes compare today's daily bar with yesterday's close. Seconds charts (1s, and 5s/15s/30s from it)
are built from Deriv's ticks: history reads at most 6 windows of 5000 s per chart (recent hours), live
data comes from a tick subscription. History windows are never wider than one Deriv reply (Deriv sends
the newest `count` bars of a window), and closed bars in which nothing traded (Deriv's daily pause on
stock indices) are left out. Because each window is cut to 5000 bars, the adapter reports that reach
(`request_span`): a reply with fewer bars (a closed market, dropped pause bars) only means that window
is done, and the engine goes on to the next window instead of marking the rest of the range fetched.
Migration `0008` clears Deriv's coverage records from before this fix so missing parts are fetched again.

Adapters that can list what they offer implement `list_instruments()`. Binance lists its most traded
USDT spot pairs (24h quote volume, `BINANCE_MAX_SYMBOLS`, default 200; stablecoin pairs left out). `python manage.py sync_symbols`
(all such providers, or `--provider deriv`) turns that into Instruments `"<provider>:<symbol>"`
(e.g. `deriv:R_75`, `deriv:frxEURUSD`) with listings, so they appear in search at once. It runs when
the API container starts and daily from Celery beat; symbols a provider drops become `unavailable`
(never deleted). `DERIV_MARKETS` chooses which Deriv markets are brought in (crypto comes from
Binance). Search hides an `unassigned:` placeholder once a provider lists the same symbol.

**Adapter contract** (`providers/base.py`): `get_historical_data`, `get_latest_quote(s)`, `connect`,
`disconnect`, `subscribe`, `unsubscribe`, `stream`. Adapters return canonical `Candle`, `Quote`,
`CandleEvent`, `QuoteEvent` objects; nothing else sees provider JSON.

### Adding a provider (e.g. a forex source)

1. `providers/<name>.py`: subclass `ProviderAdapter`, map its timeframes in `native`, implement the
   methods it supports, translate responses to canonical types.
2. Register the class in `ADAPTERS` in `providers/registry.py`.
3. Admin: add a Provider row (adapter, URLs, credentials as JSON, limits, priority, licensing).
4. Admin: add listings (instrument + provider symbol). For an instrument that is still
   `unassigned`, also set its status to `active`.
5. Optionally add preload targets.

Nothing in ingestion, storage, the API or the WebSocket layer changes.

**Licensing.** Each provider records what its terms allow: `license_verified`, `allow_storage`
(off: pass-through only, nothing stored), `allow_public_display` (off: staff only), `allow_redistribution`
(required for exports), `retention_days`, attribution. Storing data does not grant the right to resell
it; exports refuse providers without `allow_redistribution` unless marked internal.

## The repository

`marketdata_candle`, one row per bar: instrument, provider, timeframe, time (bar open, Unix seconds UTC),
open/high/low/close (NUMERIC), volume, `is_closed`, `source` (`native` from provider history, `live`
from a stream, `rollup` built from our 1m bars), created/updated times.

- Primary key `(instrument, provider, timeframe, time)`: the uniqueness rule, and the index for range
  reads. A BRIN index on `time` serves retention scans. `time` is in the key, so the table can be
  partitioned by time (or moved to TimescaleDB) later without a model change.
- Writes are batched upserts. A closed bar is never replaced by a forming one; a closed bar can be
  corrected by a later closed value; identical rewrites are skipped.
- Every bar keeps its provider. Bars from different providers are never merged into one series.

**Stored timeframes:** 1m, 5m, 15m, 30m, 1H, 4H, 1D, 1W, 1M (`MARKET_DATA_STORED_TIMEFRAMES`). The
rest are built when read: 3m from 1m, 45m from 15m, 2H/3H from 1H. 5m-4H are also rolled up from
stored 1m bars wherever 1m covers the period, so they rarely need separate requests. Daily and longer
bars are fetched natively, because providers' daily sessions differ (forex closes at 17:00 New York).
Second timeframes are passed through from the provider and cached, not stored (high volume); add `1s`
to the stored list and set `MARKET_DATA_RETENTION_DAYS=1s=7` to keep them for a week.

**Retention:** nothing is deleted for being old. Only `MARKET_DATA_RETENTION_DAYS` rules and a
provider's licence `retention_days` delete bars.

## Coverage registry

`DataCoverage`, per instrument, provider and timeframe: the covered time ranges, first/last time, bar
count, where the provider's history starts (`earliest_available`), internal gaps, last ingestion /
live / backfill times, backfill status and quality status.

A range is "covered" once the provider has been asked for it, whether or not it returned bars. That is
how closures (weekends, holidays) stop looking like missing data: they are covered, just empty. When a
provider's history begins later than asked (a newly listed coin), `earliest_available` records it so
nothing older is requested again.

## Reading history (chart requests)

`service.get_candles`:

1. Choose the listing: the requested provider, or the best by health then priority (failover).
2. Choose the source: the timeframe itself if stored, else a stored smaller one to aggregate.
3. Compare the window with coverage. Up to `SYNC_FETCH_MAX_BARS` (3,000) missing bars are fetched
   and stored before answering. Beyond that, the part nearest the requested end is fetched now, the
   rest is queued (`partial: true`, `backfill: <job id>`), and stored bars are returned at once.
4. Read the bars, add the forming bar (from the live feed when it's streaming, else the provider,
   cached for a few seconds), aggregate, trim to `limit`.

Responses are cached: an hour for ranges that are entirely in the past, seconds otherwise.

## Background work

All of it goes through `BackfillJob` rows (queued / running / done / failed / cancelled), so it is
visible and controllable in the admin and `GET /api/market-data/backfills/`.

| Work | When | What |
| --- | --- | --- |
| Preload | every 15 min | Fills each `PreloadTarget` window (instrument or asset class, timeframe, days). `grow_backwards` keeps extending older history until the provider has none. |
| Read-through | on request | Large ranges a chart asked for. Highest priority. |
| Reconcile | after a feed reconnects | The 1m bars missed while disconnected. |
| Gap scan | hourly | Unfetched holes inside covered spans are queued. Missing bars inside fetched ranges during trading hours are recorded as quality issues (the provider has none), not refetched. Closures are recognised from the instrument's trading session (`24x7`, `24x5`, `exchange`). |
| Roll-up | every 5 min | Builds 5m-4H bars from stored 1m bars. |
| Retention | daily | Applies retention rules only. |
| Coverage recount | hourly | Exact bar counts. |

Jobs are claimed atomically (no double runs), paged, rate-limited per provider (`requests_per_minute`,
shared through Redis), retried with exponential backoff (rate limits don't count as attempts), resumable
from their cursor, and split into chunks of `JOB_MAX_BARS`. Jobs left running by a dead worker are
re-queued after 30 minutes.

Seeded preload universe (crypto): 1m 30 days, 5m 90 days, 15m 180 days, 1H 2 years, 4H 3 years,
1D 5 years, 1W/1M 10 years. Edit it in Admin › Preload targets.

## Live data

`manage.py run_feeds` runs one asyncio process:

- **What it streams:** listings marked `stream_always` (continuous collection, seeded on for crypto)
  plus everything someone is watching. Watching is tracked in a Redis sorted set that WebSocket
  consumers refresh every 20 s, so entries of a crashed server expire on their own.
- **One connection per provider**, shared by every viewer; subscriptions are added and removed on the
  open connection as viewers come and go. Five viewers of BTCUSD 1m cost one upstream subscription.
- **Per event:** resolve symbol → instrument, validate (bad prices, crossed books, broken bars and
  out-of-order updates are dropped and counted as quality issues), update the latest quote and forming
  bar in Redis, publish to subscribers, and buffer closed bars, which are stored every 2 s with their
  coverage.
- **Larger timeframes** are aggregated from the 1m (or 1s) stream. A bar that began before we started
  watching is seeded from history once.
- **Health:** a feed with no message for `STALE_FEED_SECONDS` (30) is stale; disconnections reconnect
  with backoff (1 s → 60 s); after 5 minutes a provider is `down`. Every change is a `FeedEvent`.
- **Failover:** when a provider stays degraded past `FAILOVER_AFTER_SECONDS` (60) and an instrument has
  another live listing, the instrument moves to it. Subscribers get a `feed_status` message naming the
  new provider, because prices from two providers are not the same series. The failed provider is
  retried after 5 minutes.

## REST API

All under `/api/market-data/`. Times are Unix seconds (UTC).

| Method | Path | Access | |
| --- | --- | --- | --- |
| GET | `{symbol}/candles/` | public | History, the existing frontend contract. `timeframe`, `start`, `end`, `before`, `after`, `limit` (≤1000), `provider` |
| GET | `candles/?instrument=` | public | Same, instrument as a parameter |
| GET | `candles/latest/` | public | The forming bar |
| GET | `quotes/?instruments=a,b` | public | Latest quotes (`{quotes: {id: quote}}`) |
| GET | `quotes/{symbol}/` | public | One quote |
| GET | `timeframes/` | public | All timeframes, which are stored, what the others are built from |
| GET | `providers/` | public | Providers and capabilities (staff also see limits and licensing) |
| GET | `providers/status/` | public | Health, whether the feed worker is running |
| GET | `availability/`, `availability/{symbol}/` | public | Per instrument: `historical` (`stored` / `on_demand` / `none`), `live`, `streaming`, timeframes, coverage |
| GET | `feeds/status/` | staff | Feed worker: connections, what is streamed and watched |
| GET | `coverage/` | staff | The full registry (ranges, gaps) |
| GET/POST | `backfills/` | staff | Job list and counts / queue `{instrument, timeframe, days \| start,end \| extend}` |
| GET | `quality/` | staff | Data quality issues |
| GET | `storage/` | staff | Table and database size, bars per timeframe |

Candle response (unchanged fields first, new ones after):

```json
{"instrument": "binance:BTCUSDT", "timeframe": "1H",
 "candles": [{"time": 1797260400, "open": 64000.1, "high": 64100, "low": 63950, "close": 64050.5, "volume": 812.3}],
 "provider": "binance", "simulated": false, "partial": false, "backfill": null, "source": "repository"}
```

Quotes are a superset of the frontend's `Quote`: `last, change, changePercent, high, low, volume` plus
`bid, ask, mid, spread, provider, time, ingestedAt, marketType`. Missing values are `null`.

## WebSocket

`ws(s)://<api host>/ws/market-data/`. Load history over REST first, then subscribe.

```json
→ {"action": "subscribe", "instrument": "binance:BTCUSDT", "timeframe": "1m"}
← {"type": "subscription_confirmed", "instrument": "...", "timeframe": "1m", "provider": "binance", "simulated": false, "quote": {...}, "candle": {...}}
← {"type": "quote", "instrument": "...", "quote": {...}}
← {"type": "candle_update", "instrument": "...", "timeframe": "1m", "provider": "binance", "candle": {...}}
← {"type": "candle_closed", ... }         the final value of a bar: replace, then start the next one
← {"type": "feed_status", "instrument": "...", "provider": "...", "status": "degraded", "detail": "..."}
← {"type": "heartbeat", "time": 1797264200.1}     every 20 s, and the reply to {"action": "ping"}
← {"type": "subscription_error", "detail": "..."}
→ {"action": "unsubscribe", "instrument": "binance:BTCUSDT", "timeframe": "1m"}
```

- Any timeframe can be subscribed; several per connection (up to `WS_MAX_SUBSCRIPTIONS`, 20).
- `candle.time` matches the REST bars, so the chart can `update()` the last bar or append.
- If `subscription_confirmed` has `"live": false`, the feed worker isn't running.
- On `feed_status` with a different provider, reload history for that provider before applying updates.
- The login cookie is read when present; anonymous viewers are allowed unless
  `MARKET_DATA_WS_REQUIRE_AUTH` is on. Origins must be in `FRONTEND_ORIGINS` or `ALLOWED_HOSTS`.
- Next.js rewrites don't proxy WebSockets: the frontend connects to the API host directly
  (e.g. `NEXT_PUBLIC_WS_URL=ws://localhost:8000/ws/market-data/`). Cookies for `localhost` are sent to
  any port, so logins carry over in development.

## Administration

Admin › Market data: providers (credentials are write-only and encrypted; enable/disable; health),
listings (also inline on each instrument), coverage (actions: backfill gaps, extend history 1 or 5
years back, recount), backfill jobs (add a manual backfill by date range; retry; cancel), preload targets
(queue now), feed events, data quality issues (mark resolved).

Commands: `run_feeds`, `run_jobs [--loop]`, `preload [--run]`,
`backfill <instrument> <timeframe> --days N | --start --end | --extend DAYS [--run]`, `scan_gaps`,
`export_candles <instrument> <timeframe> --provider P [--output file.csv] [--internal]`.

## Settings

| Variable | Default | |
| --- | --- | --- |
| `REDIS_URL` | — | Needed for live data and Celery |
| `MARKET_DATA_CREDENTIALS_KEY` | derived from the secret key | Fernet key for provider credentials. Set it in production. |
| `MARKET_DATA_STORED_TIMEFRAMES` | `1m,5m,15m,30m,1H,4H,1D,1W,1M` | |
| `MARKET_DATA_ROLLUP_TIMEFRAMES` | `5m,15m,30m,1H,4H` | Built from 1m |
| `MARKET_DATA_MAX_CANDLES` | 5000 | Most bars one chart request returns |
| `MARKET_DATA_SYNC_FETCH_MAX_BARS` | 6000 | Most bars a chart request waits for |
| `MARKET_DATA_JOB_MAX_BARS` | 50000 | Bars per job |
| `MARKET_DATA_RETENTION_DAYS` | — | e.g. `1s=7` |
| `MARKET_DATA_STALE_SECONDS` / `MARKET_DATA_FAILOVER_SECONDS` | 30 / 60 | |
| `MARKET_DATA_WS_MAX_SUBSCRIPTIONS` / `MARKET_DATA_WS_REQUIRE_AUTH` | 20 / false | |
| `BINANCE_API_URL` / `BINANCE_WS_URL` | Binance global | Some regions need other endpoints |
| `DERIV_APP_ID` / `DERIV_API_TOKEN` | — | From developers.deriv.com. The token isn't used for prices. |
| `DERIV_WS_URL` | `wss://api.derivws.com/trading/v1/options/ws/public` | `{app_id}` is replaced by the app id |
| `DUKASCOPY_URL` | `https://datafeed.dukascopy.com/datafeed` | Dukascopy's historical datafeed |
| `DERIV_MARKETS` | synthetics, forex, indices, commodities | Deriv markets brought into the catalog |

## How this differs from the spec

Changes made to fit the existing project or to close gaps in the spec:

| Spec | Built | Why |
| --- | --- | --- |
| Timeframes `1h, 4h, 1d, 1w` | `1H, 4H, 1D, 1W` (and seconds, 3m, 45m, 2H, 3H) | The frontend's ids; `1m` minute vs `1M` month. Changing them would break saved charts. |
| One BackTrace instrument id per market | Existing provider-qualified ids kept (`binance:BTCUSDT`); extra providers attach via listings | Watchlists, workspaces and the frontend reference these ids. |
| `GET /candles/?instrument=` | Added, and `GET {symbol}/candles/` kept | The frontend contract (SRS §8.7). |
| `GET /history/` | Covered by `availability/{symbol}/` and `coverage/` | Same data. |
| Field `timestamp` | `time` (Unix seconds) | Matches the frontend and the chart library. |
| Storage "optional until requested" forbidden | Stored on request *and* continuously (live + preload) | As the spec asks; request-time storage also makes the repository useful before preloads finish. |
| Coverage as start/end/count | Exact covered ranges per series | Start/end can't tell a weekend from a missing week; ranges can. |
| Missing intervals | Two kinds: unfetched (backfilled) vs. provider has nothing (recorded, not refetched) | Otherwise holidays and quiet markets would be refetched forever. |
| Gunicorn (WSGI) | Uvicorn (ASGI) | WebSockets. |
| Not in spec | `simulated` flag on every response | SRS §6.3: simulated data must never pass for real. |
| Not in spec | `partial`/`backfill` in responses | So the chart knows to ask again rather than show a silent hole. |
| Not in spec | Licensing flags enforced (storage, display, export) | Spec says verify licensing; this makes the answer act. |
| Not in spec | Late, out-of-order and corrected bars handled explicitly | Spec §9.5 asks for it without a mechanism. |

## Not done yet

- **cTrader (Pepperstone) adapter** for forex and index CFDs, once the Open API application is approved.
  Until then Deriv serves forex and indices.
- **Frontend switch-over.** The chart still calls Binance directly. Point `loadCandles` / `loadQuotes`
  at `/api/market-data/` and add a WebSocket client for live updates (protocol above).
- **Exchange holiday calendars** for `exchange` sessions.
- **Tick storage.** The schema has `supports_ticks`; no tick table yet (wait for a backtesting need).
- **Partitioning.** Ready (time is in the key); worth doing past tens of millions of rows.
- **Licensing review** for Binance and Deriv before public launch, recorded on their Provider rows.


## cTrader (Spotware Open API)

`providers/ctrader.py` (with `ctrader_client.py`, JSON over WebSocket on port 5036). For now prices come
from one cTrader account set in `backend/.env` (`CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`,
`CTRADER_ACCESS_TOKEN`, `CTRADER_REFRESH_TOKEN`, optional `CTRADER_ACCOUNT_ID`); each user connecting their
own account comes later. `sync_symbols` adds the broker's forex, metals, energy, indices and crypto as
`ctrader:<symbol>` (single stocks with `CTRADER_STOCKS=true`).

- History: trendbars (bid) on 1m, 5m, 15m, 30m and 1H, years back (1m to at least 2015 on a demo
  account). Each request is cut to `SPANS[tf]` (cTrader silently drops the older part of a too-long
  range); `probe_ctrader --spans` checks those windows. 4H and 1D are built from 1H, because cTrader's
  daily bars open at the broker's day start, not 00:00 UTC.
- Live: spot events (bid/ask) and the forming 1m bar per subscribed symbol.
- Allowed in backtesting (`BACKTESTING_PROVIDERS`, default `dukascopy,ctrader`).
- `probe_ctrader` checks the set-up and history depth; `--refresh` renews the tokens (about 30 days).
