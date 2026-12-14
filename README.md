# Backtrace

A free, web-based financial charting and technical analysis platform, built as an open alternative to TradingView. It has no artificial limits on drawings, indicators or workspaces.

See [`docs/SRS.md`](docs/SRS.md) for the full Software Requirements Specification and [`docs/EXTENDING.md`](docs/EXTENDING.md) for where to add new features.

## Stack

| Area | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router), TypeScript, Tailwind CSS 4 |
| State | Redux Toolkit, RTK Query |
| Charts | TradingView Lightweight Charts 5 |
| Tests | Vitest |
| Backend | Django 6, Django REST Framework, PostgreSQL 16, JWT in httpOnly cookies (on the `backend` branch) |

## Getting started

```bash
npm install
npm run dev        # http://localhost:3000 → open /chart
```

Other scripts: `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`.

Copy `.env.example` to `.env.local` to override the market data endpoint.

Accounts and cloud saving need the Django API, which lives on the `backend` branch
(`git checkout backend`, then see `backend/README.md` and `docs/BACKEND.md` there). Run it, then set
`BACKEND_URL=http://localhost:8000` in `.env.local`.

### Cloud sync

The app is local-first: everything is saved to IndexedDB on the device, logged in or not. When a
user is logged in, `src/store/persistence/CloudSync.ts` copies workspaces, watchlists and
preferences to their account in the background and downloads changes made on other devices
(on login, on focus and when coming back online). If two devices edit the same workspace, nothing is
lost: this device's version is kept as "<name> (this device)". Logging out removes the account's
data from the device. API calls go through `src/lib/api/client.ts`, which renews the 15-minute
login token automatically.

## Project structure

```
src/
  app/
    page.tsx                 Landing page
    (app)/layout.tsx         Redux store for the interactive routes
    (app)/chart/page.tsx     Chart workspace
  config/                    Feature lists and theme palettes (drawing tools, bottom tabs, chart colours)
  components/
    workspace/               Top toolbar, left drawing toolbar, right sidebar + watchlist, bottom panel
    chart/                   Chart canvas, OHLC legend, chart options
  lib/chart-types/           Chart type registry: one file per type
  lib/market/                Provider-independent market data layer (no UI)
    types.ts                 Candle, Instrument, ChartType
    timeframes.ts            Timeframes and fetch planning (native vs aggregated)
    aggregate.ts             Lower → higher timeframe aggregation
    validate.ts              OHLC validation, de-duplication, ordering
    heikinAshi.ts            Heikin Ashi transform
    instruments.ts           Seed instrument list
    providers/               Data provider adapters (Binance for now)
    service.ts               loadCandles(): provider → validate → aggregate
  store/                     Redux store, slices, RTK Query API
docs/SRS.md                  Requirements specification
```

## Architecture notes

- **Provider-independent market data:** the chart only uses `loadCandles()`. Adding a provider means writing an adapter in `lib/market/providers/`. The Django `/api/market-data/` endpoint will replace the direct Binance call.
- **Timeframes:** timeframes the provider doesn't serve directly (5s, 15s, 30s, 45m, 3H) are built from smaller candles. Missing candles are never filled in.
- **Honest data:** instruments without a configured provider (forex, indices, gold) are listed but disabled, never shown with simulated prices.
- **Chart and analysis are separate:** indicator and drawing engines (Phase 2) will live in their own modules and use time and price coordinates, not screen pixels.

## Roadmap

- **Phase 1, charting foundation:** workspace layout, chart types (candles, OHLC bars, line, Heikin Ashi), timeframes, symbol search, OHLC legend, dark and light themes, log scale *(in progress)*. Still to do: watchlist CRUD and prices, chart customisation, workspace persistence (IndexedDB first, then cloud).
- **Phase 2, drawing and indicator engine.**
- **Phase 3, market replay. Phase 4, backtesting. Phase 5, advanced features.**
