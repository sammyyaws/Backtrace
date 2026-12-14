# Price Action Engine

Automatic detection of market structure, liquidity, imbalances, zones, key levels, sessions and
candlestick patterns. It implements [`PRICE_ACTION_ENGINE_SPEC.md`](./PRICE_ACTION_ENGINE_SPEC.md)
(version 1.0: fixed parameters, every module in §1.3).

Turn it on with **PA / Price action** in the top toolbar. Layers, filters, recent events and diagnostics are in the
**Price action** tab of the right sidebar. Click any detected object on the chart (or an event in the panel) to see
its details.

## Four layers (spec §2)

| Layer | Location | Job |
|---|---|---|
| Data normalisation | `src/lib/priceaction/data.ts` | Validate candles, drop impossible ones, dedupe, order, flag gaps and the forming candle |
| 1. Detection | `src/lib/priceaction/detectors/*` | One module per topic; read completed candles, emit objects |
| 2. Data management | `src/lib/priceaction/store.ts` | The only place detections live; indexes by kind and "live"; queries |
| 3. Event management | `src/lib/priceaction/lifecycle.ts` | Allowed status changes, status history, where an object ends |
| 4. Rendering | `src/components/chart/priceaction/` | Draws objects on the price pane; click to inspect |

The orchestrator is `engine.ts`. Parameters are all in `config.ts`; colours and visibility settings in `display.ts`.

### How the engine runs

- Detectors run in a fixed order on each **completed** candle: swings → structure → liquidity → FVG → order
  blocks → supply/demand → support/resistance → periods → sessions → patterns. Later detectors use signals from
  earlier ones on the same candle (`bus.swings`, `bus.breaks`). Nothing looks at future candles.
- **Forming candle**: processed on a throwaway copy of the state. What it creates is reported as *developing*
  (drawn dashed and faded) and never changes confirmed history. When it closes it is processed for real.
  A timer re-checks when it should close, so this happens even without new data.
- **Incremental**: a copy of the whole state every 128 candles. New candles continue from the current state;
  a corrected old candle restores the checkpoint before it and recalculates. The engine then records which
  detections were added, removed or changed (`lastCorrection`, logged to the console). Ids are built from candle
  times, so they stay stable across recalculations.
- **Replay** (`seek(n)`): results exactly as known when n candles had closed. `query({ confirmedBy: n })` gives
  the same view for backtesting (spec §22.4).
- **Isolation**: a detector that throws is switched off for that calculation and its error is reported with the
  candle index. The others continue and the chart never crashes.
- **Data problems**: impossible candles are dropped and listed, never repaired. Missing candles never create FVGs
  or multi-candle patterns. Comparisons are tick-aware: values within half a tick are equal.

## Detection rules (version 1)

All numbers are in `config.ts`. "Average range" = the mean of (high − low) over the previous 14 candles.

| Module | Rule |
|---|---|
| Swings | Candle c is a swing high if its high is strictly above the L candles to its left and no candle in the L to its right is higher. L = 3 for internal and 10 for external structure. Confirmed on the close of c+L. **Tie-break**: of equal adjacent extremes, the earliest is the swing. Classified against the previous swing on the same side: HH/LH/EQH, HL/LL/EQL (equal = within 0.05%). |
| Structure | Bias starts undetermined. Once there are two highs and two lows: HH+HL = bullish, LH+LL = bearish, otherwise ranging. A close beyond the latest unbroken swing sets the bias to that direction. A directional bias turns ranging when the newest high and low both formed after the last break with no direction. Every bias change archives the running structure object and starts a new one. |
| BOS / CHoCH | A close (not a wick) beyond the latest unbroken swing: **BOS** if in the bias direction, **CHoCH** if against it. Neither if the bias was undetermined or ranging. Each swing can be broken once. |
| Liquidity | Each swing high is BSL and each swing low is SSL. A new swing within 0.05% of a live pool joins it (EQH/EQL; the price is the most extreme contributor). **Sweep**: trades beyond the pool by more than the equal tolerance, then closes back. Closing beyond it marks the pool "broken" with no sweep. |
| FVG | Three consecutive candles: bullish when high(1) < low(3), bearish when low(1) > high(3). Mitigation is the deepest fill: partial, then full at 100%. Kept after full mitigation. |
| Order blocks | On a BOS: the last opposing candle within 20 candles before the breakout, if the breakout close is at least 1.5 average ranges beyond it. Zone = that candle's high–low. Fresh → tested → partially (≥50%) → fully mitigated; invalidated by a close beyond the far side. |
| Supply / demand | A base of 1–3 candles (each ≤ 0.8 average ranges, together ≤ 1.5), then a departure candle with a body ≥ 1.5 average ranges closing ≥ 1 average range beyond the base. Zone = the base's range. Same statuses as order blocks. |
| Support / resistance | Internal swing lows (highs) within 0.1% form a level once two agree. Touches are spaced at least 5 candles apart. A close beyond the tolerance breaks the level; the first retest from the other side creates a flipped level. Strength = 3×swings + touches + recency (3 if the last reaction was ≤ 50 candles ago, 1 if ≤ 200). |
| Previous periods | PDH/PDL/PDO/PDC, weekly (PW*) and monthly (PM*) levels from the previous **complete** period, in the market's calendar (crypto: UTC days; FX: days starting 17:00 New York). A partially loaded first period is never used. |
| Opens | Daily, weekly, monthly, yearly and New York midnight opens, from periods seen from their first candle. |
| Sessions | Asian (Tokyo 09:00–18:00), London (08:00–17:00) and New York (08:00–17:00), in local time with daylight saving, Monday–Friday, on charts of 1h or less. Records open, high, low, close, range and midpoint. Completed by the first candle after the session. Includes the London/New York overlap. After a session, its breakout (a close beyond) and sweep (a wick beyond) are each reported once per side. |
| Patterns | 26 patterns with exact rules (documented at the top of `detectors/patterns.ts`). Hammer vs hanging man and inverted hammer vs shooting star differ only by the previous candle's colour; there is no wider trend filter (spec §16.6). |

## Display

- Layers: BOS & CHoCH, swing labels, liquidity, FVGs, order blocks, supply & demand, support & resistance,
  previous period levels, period opens, sessions, candlestick patterns.
- **Structure shown**: external (default), internal or both. Internal BOS/CHoCH are dashed and labelled `·i`.
- **Live zones and levels drawn per type**: the newest 3, 5 (default), 10 or all. This only affects drawing; every
  object is still detected and kept.
- **Show finished objects**: also draw mitigated, swept, broken and invalidated objects, faded.
- Internal swing labels and patterns are hidden when candles are narrower than 4px.
- Detected objects are never stored as drawings. Only the display settings are saved with the workspace.

## Debugging

- **Panel → Diagnostics**: candles analysed, developing objects, last calculation mode and time, skipped candles
  and gaps, detector errors, the last correction, and **Copy debug info**.
- **Click an object**: its type, status and full status history, created and confirmed times, prices, the candles
  involved, the detector's details, and its id.
- **Console** `__backtrace.priceAction`:

  | Command | What it does |
  |---|---|
  | `summary()` | Diagnostics: counts per kind, timings, data report, errors, last correction |
  | `list(kind?)` | Table of detections |
  | `get(id)` / `select(id)` | One detection / highlight it on the chart and open its details |
  | `knownAt(bar)` | What had been confirmed by that candle |
  | `data()` | Input report: invalid, duplicate and out-of-order candles, gaps |
  | `state(detector)` | A detector's internal state |
  | `verify()` | Recalculates from scratch **and** candle by candle; both must match the live result |
  | `recompute()` | Drops cached engines and recalculates |
  | `debug(true)` | Logs every recalculation (namespace `priceaction`) |

## Tests (`src/lib/priceaction/__tests__/`)

- `structure.test.ts`: swing confirmation timing, the tie-break rule, HH/HL/LH/LL/EQH, BOS, wick-only breaks,
  repeated breakouts, CHoCH, breakouts with no structure, and the transition history.
- `zones.test.ts`: EQH/EQL, both sweep directions, broken liquidity, bullish and bearish FVGs, no-gap cases, gaps
  across missing candles, partial and full mitigation; order blocks with missing displacement, missing breaks,
  tested/mitigated/invalidated; supply/demand; S/R levels, breakouts and flips.
- `calendar.test.ts`: data validation, daylight saving, FX trading days, previous periods (and partial first
  periods), opens, sessions, session breakouts.
- `patterns.test.ts`: all 26 patterns plus negative cases.
- `engine.test.ts`: on 600 realistic candles: every kind detected, determinism, candle-by-candle equals one batch,
  replay never sees future candles, the forming candle never changes history, correction tracing, incremental
  appends, invalid candles never create events, detector failure isolation, and queries "as known at bar N".
- `display.test.ts`: saved settings and visibility rules.

## Extending

- **Change a parameter**: edit `DEFAULT_CONFIG`, or pass a different config to `PriceActionEngine`. Detectors read
  only the config they are given (spec §21.3), so user settings and presets can come later without changing them.
- **New detector**: `defineDetector({ id, name, init, onBar, preview? })` in `detectors/`, add it to `DETECTORS` in
  `engine.ts`, emit objects with `emit()`, and change status only with `transition()`. Add its kinds to
  `display.ts` (layer, colour, label) and, if needed, its allowed statuses in `lifecycle.ts`.

## Limits in version 1

- Parameters are fixed (user settings are out of scope, spec §26).
- No live candle stream or Replay UI yet. The engine already supports both: the forming candle, incremental
  updates and `seek()`.
- Calculation runs on the main thread after the chart paints: about 45 ms per 600 candles (more in a dev build).
