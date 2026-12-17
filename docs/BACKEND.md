# SaysTicks backend

Django 6 + Django REST Framework + PostgreSQL 16, in `backend/`. Setup is in
[backend/README.md](../backend/README.md); this page explains how it works.

Interactive API docs (OpenAPI): `http://localhost:8000/api/docs/` while the server runs.

## Layout

| App | What it owns |
| --- | --- |
| `apps/accounts` | User (email login), cookie JWT auth, password change, account deletion, per-user preferences |
| `apps/instruments` | Instrument catalog (seeded from `catalog.py`, same list as `src/lib/market/instruments.ts`) |
| `apps/watchlists` | Watchlists and their ordered instruments |
| `apps/workspaces` | Workspaces, charts, indicators, drawings; snapshot load/save; bulk drawing sync |
| `apps/backtesting` | Backtesting sessions, simulated orders, trades and fills, statistics ([BACKTESTING.md](BACKTESTING.md)) |
| `apps/journal` | Trading journal: trades, notes, screenshots, emotions, mistakes, reviews, analytics, reports ([JOURNAL.md](JOURNAL.md)) |
| `apps/marketdata` | The Data Engine: providers, historical repository, coverage, background jobs, live feeds, WebSockets ([DATA_ENGINE.md](DATA_ENGINE.md)) |
| `apps/core` | Shared pieces: ids, JSON validation, CSRF check, error format, trailing-slash middleware, health |

## How the frontend talks to it

The Next.js site forwards `/api/*` to Django (`rewrites` in `next.config.ts`, enabled by
`BACKEND_URL`). Calls are therefore same-origin: cookies are first-party and no CORS is involved.
Next removes trailing slashes, so Django accepts API URLs with or without one
(`apps/core/middleware.py`).

## Authentication

JWT, as the SRS asks (§2.1, §5.4), carried in **httpOnly cookies** so page scripts can never read
the tokens.

| Cookie | Holds | Sent to | Lifetime |
| --- | --- | --- | --- |
| `bt_access` | access JWT | `/api/` | 15 minutes (`ACCESS_TOKEN_MINUTES`) |
| `bt_refresh` | refresh JWT | `/api/auth/` only | 30 days with "keep me logged in" (`REFRESH_TOKEN_DAYS`), otherwise 1 day and ends with the browser session |
| `csrftoken` | Django CSRF token | readable by the page | — |

- **CSRF.** Because the browser attaches the cookies automatically, every request that changes data
  must send the `csrftoken` value in the `X-CSRFToken` header (double submit). Login and register
  check it too (prevents login CSRF). `src/lib/auth/api.ts` does this for you.
  `FRONTEND_ORIGINS` must list the site's exact origin, or Django rejects the request.
- **Refresh rotation.** `POST /api/auth/token/refresh/` issues new tokens and blacklists the old
  refresh token, so a stolen refresh token stops working after one use.
- **401 means "refresh and retry".** An expired access cookie makes protected endpoints answer 401;
  public endpoints (instruments, candles) keep working as anonymous.
- **Password change** revokes every refresh token of the user (logs out other devices) and gives the
  current device fresh ones.
- **Rate limits.** Login/register/password: 10 per minute per IP (`THROTTLE_AUTH`). General limits
  in `REST_FRAMEWORK.DEFAULT_THROTTLE_RATES`.
- Requests may instead use `Authorization: Bearer <access>` (for scripts/tools); those skip CSRF.

## Data model

```
User ── Preferences (theme, timezone, drawing_prefs, indicator_prefs, active_workspace)
  ├── Watchlist ── WatchlistItem ── Instrument
  └── Workspace (appearance, price_action, active_watchlist, version)
        ├── Chart (instrument, timeframe, chart type, scale, indicator layout) ── Indicator
        └── Drawing
```

- **Rows mirror frontend types field for field** (`Drawing`, `IndicatorInstance`, `ChartState`,
  `WatchlistRecord`), and the API uses the frontend's camelCase names, so objects pass through
  without translation.
- **Ids come from the frontend.** The app is local-first and creates objects offline with nanoid ids.
  The server keeps them in a `key` column, unique **per owner** (every user has a watchlist called
  `default`) or per workspace for drawings and indicators. The API shows `key` as `id`.
  Objects created through the API without an id get a 21-character one.
- **JSON parts** (drawing styles and props, indicator params and styles, appearance, price action
  settings) are stored as JSONB. The server checks their type and size; the frontend's sanitisers
  own the fine detail, so new drawing tools or indicators don't need a backend change.
- **`version`** on a workspace goes up on every change to it or anything in it. Write responses
  carry it in the `X-Workspace-Version` header.
- **Privacy.** Every query filters by owner first; another user's object is "not found" (404).
  Deleting an account deletes all its data.

### Limits

| | Limit | Matches |
| --- | --- | --- |
| Workspaces per user | 100 | — |
| Drawings per workspace | 5,000 | `DRAWING_LIMIT` in `src/lib/drawing/sanitize.ts` |
| Indicators per chart | 500 | `MAX_INDICATORS` in `src/lib/indicators/configuration/instances.ts` |
| Watchlists per user / instruments per list | 50 / 500 | — |
| Request body | 10 MB | — |

## Endpoints

All under `/api/`. Private endpoints need a login; public ones are marked.

### Auth and account (SRS §8.1)

| Method | Path | |
| --- | --- | --- |
| GET | `auth/csrf/` | Set the CSRF cookie. Public |
| POST | `auth/register/` | `{name, email, password}`, logs in. Public |
| POST | `auth/login/` | `{email, password, remember}`. Public |
| POST | `auth/token/refresh/` | New tokens from the refresh cookie |
| POST | `auth/logout/` | Revoke and clear cookies |
| GET / PATCH / DELETE | `auth/me/` | Current user / change name / delete account (`{password}`) |
| POST | `auth/password/` | `{current_password, new_password}` |
| GET / PATCH | `preferences/` | Theme, timezone, drawing and indicator preferences, active workspace |

Errors keep DRF's shapes, which the forms map onto fields: `{"field": ["message"]}` for validation,
`{"detail": "message"}` for everything else.

### Instruments (SRS §8.2), public

`GET instruments/` (filters `asset_class`, `status`) · `GET instruments/search/?q=gold` ·
`GET instruments/{id}/` (id like `binance:BTCUSDT`)

Update the catalog: edit `apps/instruments/catalog.py`, then `python manage.py sync_instruments`.

### Watchlists (SRS §8.3)

`GET/POST watchlists/` · `GET/PATCH/DELETE watchlists/{id}/` (PATCH `instrumentIds` replaces the
list in that order) · `POST watchlists/{id}/items/` `{instrumentId}` ·
`DELETE watchlists/{id}/items/{item_id}/`

### Workspaces (SRS §8.4)

| Method | Path | |
| --- | --- | --- |
| GET / POST | `workspaces/` | List (metadata) / create `{id?, name}` |
| GET / PATCH / DELETE | `workspaces/{ws}/` | Name, position, appearance, priceAction, activeWatchlistId |
| POST | `workspaces/{ws}/open/` | Remember as the workspace to open next |
| POST | `workspaces/{ws}/duplicate/` | Copy everything `{name?}` |
| GET | `workspaces/{ws}/snapshot/` | Everything, in the frontend's `WorkspaceSnapshot` shape |
| PUT | `workspaces/{ws}/snapshot/` | `{baseVersion?, snapshot}` replaces everything |

**Snapshot** is the sync primitive: the frontend already autosaves a whole `WorkspaceSnapshot`
locally, and the same object can be PUT as is. With `baseVersion`, a save from a device that is
behind gets **409** `{detail, version}` instead of overwriting another device's work.

### Drawings (SRS §8.5)

`GET workspaces/{ws}/drawings/?instrument=…` · `POST workspaces/{ws}/drawings/` ·
`GET/PATCH/DELETE workspaces/{ws}/drawings/{id}/` ·
`POST workspaces/{ws}/drawings/bulk-sync/`

Bulk sync body: `{upsert: [Drawing], delete: [id], order?: [id], force?: false}`. It's all-or-nothing
(one transaction). Conflicts are resolved per drawing, **last write wins by the frontend's
`updatedAt`**: an incoming drawing older than the stored one is skipped and the stored copy is
returned in `conflicts` (unless `force`). Response: `{upserted, deleted, conflicts, version}`.
2,000 drawings sync in well under a second locally.

### Charts and indicators (SRS §8.6)

`GET workspaces/{ws}/charts/` · `GET/PATCH workspaces/{ws}/charts/{chart}/` (chart `main` exists
for every workspace) · `GET/POST workspaces/{ws}/charts/{chart}/indicators/` ·
`GET/PATCH/DELETE workspaces/{ws}/charts/{chart}/indicators/{id}/`

### Market data (SRS §8.7)

The Data Engine: history is served from SaysTicks's own repository (fetched and stored on first use,
preloaded and backfilled in the background, collected continuously from live feeds), plus quotes,
coverage, provider health and a WebSocket for live updates. Full reference: [DATA_ENGINE.md](DATA_ENGINE.md).

`GET market-data/{symbol}/candles/?timeframe=1H&start=&end=&before=&after=&limit=500&provider=` (public)

- `symbol`: instrument id (`binance:BTCUSDT`) or plain symbol (`BTCUSD`).
- `start` / `end`: Unix seconds (UTC). `limit`: up to 1,000.
- Answer: `{instrument, timeframe, candles: [{time, open, high, low, close, volume}], provider, simulated,
  partial, backfill, source}`, oldest first. The first four keys are unchanged from before.
- Also: `candles/`, `candles/latest/`, `quotes/`, `timeframes/`, `providers/`, `providers/status/`,
  `availability/` (public); `feeds/status/`, `coverage/`, `backfills/`, `quality/`, `storage/` (staff).
- Live: `ws://<api>/ws/market-data/`.

### Backtesting

`/api/backtesting/sessions/...` (signed in, own sessions only): sessions, state, advance, orders, trades,
statistics. See [BACKTESTING.md](BACKTESTING.md).

### Journal

`/api/journal/...` (signed in, own records only). See [JOURNAL.md](JOURNAL.md).

### Other

`GET health/` (public) · `GET schema/` · `GET docs/` · `/admin/`

## Differences from the SRS endpoint sketch

- Drawing and indicator detail routes sit under their workspace
  (`workspaces/{ws}/drawings/{id}/`, not `drawings/{id}/`), because their ids are frontend ids that are
  unique within a workspace, not globally. Same for `charts/{chart}/indicators/`.
- Added: `auth/csrf/`, `auth/password/`, `preferences/`, `workspaces/{ws}/snapshot/`, `open/`,
  `duplicate/`, `charts/`, `health/`.
- Redis, Celery and Channels (SRS §2.1) arrived with the Data Engine. The API runs under Uvicorn (ASGI)
  for WebSockets; the feed worker and Celery are separate processes (see docker-compose.yml).

## Cloud sync (frontend)

The frontend's `CloudSync` (`src/store/persistence/CloudSync.ts` on `main`) uses: `auth/me`,
`workspaces/` (list, create, rename, delete), `workspaces/{ws}/snapshot/` (GET, and PUT with
`baseVersion`; a 409 makes the device keep its copy as a new workspace), `watchlists/` and
`preferences/`. Every call retries once after `auth/token/refresh/` on 401.

## Not done yet

- The chart still fetches candles from Binance directly; switching it to `market-data/` (and adding the
  WebSocket client) is a change in `src/lib/market/providers`. See DATA_ENGINE.md › Not done yet.
- Email verification and password reset need an email service.
