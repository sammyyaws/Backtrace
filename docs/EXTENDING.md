# Extending Backtrace

Each kind of feature has a single place to change. If a change needs edits in several unrelated files, that's a sign a registry or config is missing, so add one rather than spreading the change.

| I want to add… | Where | Steps |
| --- | --- | --- |
| A chart type (Renko, area, baseline…) | `src/lib/chart-types/` | Create `renko.ts` exporting `defineChartType({...})`, then add it to `CHART_TYPES` in `index.ts`. The toolbar, store and chart pick it up automatically. |
| A market data provider | `src/lib/market/providers/` | Implement `MarketDataProvider` (`types.ts`), register it in `providers/index.ts`, and add its id to `ProviderId` in `lib/market/types.ts`. |
| Instruments | `src/lib/market/instruments.ts` | Add entries (later served by `/api/instruments/`). Use a provider-qualified id such as `oanda:EURUSD`. |
| A timeframe | `src/lib/market/timeframes.ts` | Add it to `TIMEFRAMES` and `TIMEFRAME_GROUPS`. If the provider doesn't serve it natively, it is built from smaller candles automatically. |
| A theme or colour change | `src/app/globals.css` and `src/config/theme.ts` | UI colours are CSS tokens (`bg-panel`, `border-line`, `text-accent`…), and chart colours are in `CHART_PALETTES`. For a new theme, add it to `THEMES`, `CHART_PALETTES` and a `.<name> { … }` token block. |
| A drawing tool | `src/lib/drawing/tools/<category>.ts` | Add a `defineTool` entry; the registry, flyout and tests pick it up. See `docs/DRAWING_ENGINE.md`. |
| A technical indicator | `src/lib/indicators/calculations/<category>.ts` | Add a `defineIndicator` entry to the category list; the library, settings, legends, persistence and tests pick it up. See `docs/INDICATOR_ENGINE.md`. |
| A price-action detector | `src/lib/priceaction/detectors/` + `DETECTORS` in `engine.ts` | Parameters go in `config.ts`, colours/labels/layers in `display.ts`. See `docs/PRICE_ACTION_ENGINE.md`. |
| A drawing category or pointer mode | `src/lib/drawing/registry.ts`, `src/config/drawingTools.ts` | Category list and its icon / pointer-mode list. |
| User drawing preferences (colours, templates, favourites) | `src/store/slices/drawingPrefsSlice.ts` | Persisted in IndexedDB `meta["drawingPrefs"]`. |
| A bottom panel tab | `src/config/bottomPanel.ts` | Add the entry, and give it a `component` when the feature exists. |
| A toolbar section | `src/components/workspace/TopToolbar.tsx` | Each section is a small component (`ChartTypePicker`, `EditActions`, `WorkspaceActions`). Add a new one and place it in the header. |
| A sidebar section | `src/components/workspace/SidebarContent.tsx` | Create a component (like `Watchlist.tsx` or `InstrumentInfo.tsx`) and render it there. Desktop sidebar and the phone panel both use it. |
| Redux state for a feature | `src/store/slices/` | Create the slice and register it in `rootReducer` in `store/store.ts`. |
| A backend API (Django) | `src/store/api/` | Create an RTK Query API, then register its reducer and middleware in `store/store.ts`. |
| A page | `src/app/` | Pages that need Redux go under `src/app/(app)/`, so they inherit the store and loading skeleton. Static pages (landing, docs) go outside it. |
| Something a workspace should remember | `src/store/persistence/types.ts`, `snapshot.ts` | Add the field to `WorkspaceSnapshot`, validate it in `sanitizeSnapshot`, and have its slice handle `workspaceApplied` (`extraReducers`). Autosave in `WorkspaceService.ts` also needs its state added to `track()`. Add a new IndexedDB store only in a **new** `DB_VERSION` block in `persistence/db.ts`. |
| A chart customisation option | `src/lib/appearance.ts` | Colours: add an entry to `COLOR_FIELDS` (the settings dialog renders it). Other options: add to `AppearanceState`, `DEFAULT_APPEARANCE`, `sanitizeAppearance`, then `chartOptions.ts` and `ChartSettings.tsx`. |
| A price/quote source | `src/lib/market/providers/` | Implement the optional `getQuotes` on the provider; watchlist prices and the info panel pick it up. |
| An app icon, name or install setting (PWA) | `src/app/manifest.ts`, `public/icons/` | Edit the manifest; replace the PNGs (192, 512, maskable 512, plus `public/apple-touch-icon.png`). |
| Offline caching rules | `public/sw.js` | Change a strategy in the `fetch` handler, then bump `VERSION` so old caches are dropped. The service worker only registers in production builds. |

## Planned registries (Phase 2)

The same pattern will be used for:

- **Indicators:** `src/lib/indicators/calculations/<category>.ts`, each a `defineIndicator` with params, outputs, and a bar-by-bar `next()` (pure, no chart code). Rendering is generic (`src/components/chart/indicators`). See `docs/INDICATOR_ENGINE.md`.
- **Drawing tools:** `src/lib/drawing/tools/<name>.ts`, each with its anchor points in time and price coordinates, hit-testing, rendering through a Lightweight Charts series primitive, and default style.

## Rules of thumb

- `src/lib/` contains no React and no chart rendering, except `chart-types`. It's plain TypeScript and easy to unit-test.
- Components read config and registries; they don't hard-code lists of features.
- Don't use raw colours in components. Use the tokens.
- Every new calculation (aggregation, indicator, transform) gets a test next to it (`*.test.ts`).
