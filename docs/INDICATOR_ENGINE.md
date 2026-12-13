# Indicator Engine

The indicator engine computes, draws and manages technical indicators. It implements
[`INDICATOR_ENGINE_SPEC.md`](./INDICATOR_ENGINE_SPEC.md); all 65 indicators in its §2 are built.

## Three layers (spec §25)

```
                 Layer 2: management                      Layer 1: calculation
Redux indicators slice ─────────────┐                    src/lib/indicators/core + calculations
(instances, params, styles, panes)  │                    pure TypeScript, no React, no chart library
                                    ▼                              ▲
candles ──────────────► IndicatorChartAdapter ── IndicatorCalculator (one per instance)
compare-symbol candles ─►        │
                                 └──────────────► IndicatorRenderer (one per instance)
                                                  Layer 3: rendering — Lightweight Charts series,
                                                  fills/levels overlay, custom histogram
```

| Layer | Location | Must not |
|---|---|---|
| 1. Calculation | `src/lib/indicators/core/`, `src/lib/indicators/calculations/` | import React or `lightweight-charts` |
| 2. Management | `src/lib/indicators/configuration/`, `src/store/slices/indicatorsSlice.ts`, `indicatorPrefsSlice.ts` | contain indicator formulas |
| 3. Rendering | `src/components/chart/indicators/` | calculate indicator values |
| UI | `src/components/indicators/`, `src/components/chart/indicators/IndicatorLegends.tsx` | |

### Calculation model

- An indicator is a `defineIndicator({...})` with `init(params)` returning a **plain** state object and
  `next(state, bar, writer)` that processes **one** bar. Building blocks (rolling windows, SMA with a rolling
  sum, EMA/RMA, WMA, HMA, stdev, regression...) live in `core/primitives.ts`.
- `next()` only sees the current bar and its own state, so values are **causal**: a bar's value can never
  depend on a later bar. The tests check this for every indicator by comparing against runs on truncated data.
- No value = `NaN`. Warm-up, missing data and division by zero all give `NaN`, which the renderer draws as a gap.

### `IndicatorCalculator` (spec §9.2–9.4, §14)

- Keeps a copy of the state every 256 bars (checkpoints), plus one just before the newest bar.
- New candle → continues from the live state (**append**). Changed last candle → restores the state before it
  and redoes one bar (**update-last**); `confirmedLength` tells provisional from confirmed values.
  Corrected older candle → restores the nearest checkpoint and recalculates from there (**from-checkpoint**).
- Replay: `seek(position)` calculates using only bars before `position`; going back restores a checkpoint.
- If an indicator throws, the error is recorded (with the bar index), its outputs become `NaN`, and the next
  update recalculates from scratch. Other indicators are unaffected.

### Rendering (spec §12)

- One series per output; segmented outputs (VWAP, pivots) use two alternating series so a new period is never
  joined to the previous one by a line.
- Output offsets (the Offset input, Ichimoku spans) are applied when mapping bars to times; bars past the last
  candle get extrapolated times.
- `IndicatorOverlay` (a pane primitive) draws fills (Bollinger, Ichimoku cloud with up/down colour, RSI band) and
  horizontal levels, underneath the series.
- Histograms use a small custom series (`HistogramSeries.ts`) because the built-in one has no column-width option.
- Series are only recreated when the layout changes (pane, plot type). Data, styles and visibility update in place;
  live candles use `series.update()`.

### Panes (spec §7)

- Each indicator declares `placement` (overlay / pane) and a `scaleGroup`. Indicators can share a pane only with
  the same scale group (RSI, Stochastic, MFI, ADX share `0-100`; MACD gets its own pane).
- Panes are Lightweight Charts v5 panes: synced time scale and crosshair, draggable separators (sizes are saved),
  collapse to a header strip, hide, reorder. Empty panes are removed.
- Non-price indicators placed on the main chart (Volume) get their own scale along the bottom.

### Persistence (spec §16)

Saved with the workspace (`WorkspaceSnapshot.indicators`): every instance's type, params, styles, visibility,
lock, pane, order and timestamps, plus pane sizes/state. `sanitizeIndicators` repairs damaged data on load and
**keeps unknown indicator types** (shown as unavailable) so a newer save opened in an older build loses nothing.
Favourites and recently used indicators follow the user (IndexedDB `meta["indicatorPrefs"]`).

The candle request now loads 1000 bars (the provider maximum) so long indicators can warm up (spec §13).

## Debugging

1. **Settings → Info tab** for any indicator: status, bars loaded vs warm-up needed, first value, last calculation
   (mode, bars, milliseconds), errors with stack, and **Copy debug info**.
2. **Status in the legend and panel**: an hourglass for warming up / loading / no data, a red icon for errors;
   hover it for the message.
3. **Console inspector** (`window.__backtrace.indicators`):

   | Command | What it does |
   |---|---|
   | `help()` | Lists the commands |
   | `list()` | Table of indicators: id, type, pane, status, last calc mode and time |
   | `inspect(id)` | Settings, status, calculation state, checkpoints, last 5 values |
   | `values(id, bar?)` | Every output at a bar (default the latest) |
   | `verify(id?)` | Recalculates from scratch and compares with the live incremental result; reports the first mismatch |
   | `recompute(id?)` | Drops cached state and recalculates |
   | `timings()` | Slowest indicators first |
   | `data()` | The dataset in use (bars, interval, compare symbols) |
   | `debug(true)` | Turns on debug logging (`false` to turn off) |

4. **Debug logging**: `localStorage.setItem("backtrace:debug", "indicators")` or `?debug=indicators` in the URL.
   Namespaces: `indicators:calc`, `indicators:render`, `indicators:data`, `indicators:config`. Logs appear at the
   console's Verbose/Debug level. Errors and repaired settings are always logged.

## Tests

- `src/lib/indicators/reference.test.ts`: 54 outputs compared with **TA-Lib** and whole-array **NumPy** reference
  values (`scripts/indicators/generate_reference.py` → `__fixtures__/reference.json`).
- `src/lib/indicators/engine.test.ts`: for **every** indicator: append, live last-bar update, corrected history,
  no-future-data (truncated runs), replay seek back/forward/reset, determinism, flat prices / zero volume / missing
  values / tiny datasets; plus error isolation and multiple instances.
- `src/store/slices/indicatorsSlice.test.ts`: placement, compatible panes, lock, duplicate, reorder, pane sizes,
  saved-data repair and older workspaces.

To regenerate the reference values: `pip install TA-Lib numpy && python3 scripts/indicators/generate_reference.py`.

## Adding an indicator

1. Write a `defineIndicator({...})` in the matching file in `src/lib/indicators/calculations/` and add it to that
   file's list. Give it `id`, names, `category`, `description`, `placement`, `scaleGroup`, `params`, `outputs`
   (and optional `levels`, `fills`), `warmup`, `init` and `next`.
2. Keep the state plain (numbers, arrays, objects) and only read `bar` and `state` in `next`.
3. The registry, library, settings dialog, legends, persistence and the engine tests pick it up automatically.
   Update the expected count in `engine.test.ts`, and add a reference case if one exists.
4. Regenerate the table below.

## Notes and limits

- Periods (VWAP anchor, pivots, % change) use UTC days/weeks/months, which fits the crypto data loaded today.
- Pivots are not calculated from a partially loaded first period; they start from the first complete one.
- OBV and A/D start from 0 on the first loaded bar; their slope matters, not their level.
- Ichimoku's lagging span is drawn shifted back in time (it shows later closes at earlier bars); the settings
  dialog says so.
- Live candle streaming and Replay don't exist in the app yet. The calculator already supports both (incremental
  updates, provisional last bar, `seek()`), and the tests cover them.
- Calculations run on the main thread: all 65 indicators over 1000 bars take about 75 ms in total, and updates
  are incremental. A Web Worker can be added behind `IndicatorCalculator` later if needed.

## All indicators

Placement in **bold** is the default.

### Trend (20)

| Indicator | Id | Placement | Outputs | Checked against |
|---|---|---|---|---|
| Simple Moving Average | `sma` | **overlay**, pane | SMA | TA-Lib |
| Exponential Moving Average | `ema` | **overlay**, pane | EMA | TA-Lib |
| Weighted Moving Average | `wma` | **overlay**, pane | WMA | TA-Lib |
| Volume Weighted Moving Average | `vwma` | **overlay**, pane | VWMA | NumPy reference |
| Double Exponential Moving Average | `dema` | **overlay**, pane | DEMA | TA-Lib |
| Triple Exponential Moving Average | `tema` | **overlay**, pane | TEMA | TA-Lib |
| Hull Moving Average | `hma` | **overlay**, pane | HMA | NumPy reference |
| Smoothed Moving Average | `rma` | **overlay**, pane | SMMA | Engine property tests |
| Moving Average | `ma` | **overlay**, pane | MA | Engine property tests |
| Moving Average Ribbon | `ma-ribbon` | **overlay** | MA 1, MA 2, MA 3, MA 4 | Engine property tests |
| Moving Average Convergence Divergence | `macd` | **pane** | Histogram, MACD, Signal | TA-Lib |
| Parabolic SAR | `psar` | **overlay** | SAR | TA-Lib |
| Supertrend | `supertrend` | **overlay** | Up trend, Down trend, Body middle | Engine property tests |
| Ichimoku Cloud | `ichimoku` | **overlay** | Conversion line, Base line, Lagging span, Leading span A, Leading span B | NumPy reference |
| Average Directional Index | `adx` | **pane** | ADX | TA-Lib |
| Directional Movement Index | `dmi` | **pane** | ADX, +DI, −DI | TA-Lib |
| Aroon | `aroon` | **pane** | Aroon Up, Aroon Down | TA-Lib |
| Vortex Indicator | `vortex` | **pane** | VI +, VI − | NumPy reference |
| Linear Regression | `linreg` | **overlay**, pane | Linear regression | TA-Lib |
| Volume Weighted Average Price *(listed here too)* | `vwap` | **overlay** | VWAP, Upper band, Lower band | NumPy reference |

### Momentum (13)

| Indicator | Id | Placement | Outputs | Checked against |
|---|---|---|---|---|
| Moving Average Convergence Divergence *(listed here too)* | `macd` | **pane** | Histogram, MACD, Signal | TA-Lib |
| Relative Strength Index | `rsi` | **pane** | RSI, RSI-based MA | TA-Lib |
| Stochastic Oscillator | `stoch` | **pane** | %K, %D | TA-Lib |
| Stochastic RSI | `stoch-rsi` | **pane** | K, D | Engine property tests |
| Commodity Channel Index | `cci` | **pane** | CCI | TA-Lib |
| Rate of Change | `roc` | **pane** | ROC | TA-Lib |
| Momentum | `mom` | **pane** | Mom | TA-Lib |
| Williams %R | `willr` | **pane** | %R | TA-Lib |
| Awesome Oscillator | `ao` | **pane** | AO | Engine property tests |
| Ultimate Oscillator | `uo` | **pane** | UO | TA-Lib |
| True Strength Index | `tsi` | **pane** | TSI, Signal | NumPy reference |
| Fisher Transform | `fisher` | **pane** | Fisher, Trigger | Engine property tests |
| Know Sure Thing | `kst` | **pane** | KST, Signal | Engine property tests |

### Volatility (9)

| Indicator | Id | Placement | Outputs | Checked against |
|---|---|---|---|---|
| Bollinger Bands | `bb` | **overlay**, pane | Upper, Basis, Lower | TA-Lib |
| Average True Range | `atr` | **pane** | ATR | TA-Lib |
| Keltner Channels | `kc` | **overlay** | Upper, Basis, Lower | NumPy reference |
| Donchian Channels | `dc` | **overlay** | Upper, Basis, Lower | TA-Lib |
| Standard Deviation | `stdev` | **pane** | StdDev | TA-Lib |
| Historical Volatility | `hv` | **pane** | HV | Engine property tests |
| Chaikin Volatility | `chaikin-vol` | **pane** | Chaikin volatility | Engine property tests |
| Average Range | `avg-range` | **pane** | Average range | Engine property tests |
| Bollinger Band Width | `bbw` | **pane** | BBW | Engine property tests |

### Volume (12)

| Indicator | Id | Placement | Outputs | Checked against |
|---|---|---|---|---|
| Volume | `volume` | **pane**, overlay | Volume, Volume MA | Engine property tests |
| On-Balance Volume | `obv` | **pane** | OBV | TA-Lib |
| Volume Weighted Average Price | `vwap` | **overlay** | VWAP, Upper band, Lower band | NumPy reference |
| Money Flow Index | `mfi` | **pane** | MFI | TA-Lib |
| Accumulation/Distribution | `ad` | **pane** | A/D | TA-Lib |
| Chaikin Money Flow | `cmf` | **pane** | CMF | NumPy reference |
| Volume Oscillator | `vol-osc` | **pane** | Volume oscillator | Engine property tests |
| Volume Rate of Change | `vroc` | **pane** | VROC | Engine property tests |
| Ease of Movement | `eom` | **pane** | EOM | Engine property tests |
| Negative Volume Index | `nvi` | **pane** | NVI, Signal | Engine property tests |
| Positive Volume Index | `pvi` | **pane** | PVI, Signal | Engine property tests |
| Force Index | `force` | **pane** | Force index | NumPy reference |

### Support & Resistance (5)

| Indicator | Id | Placement | Outputs | Checked against |
|---|---|---|---|---|
| Pivot Points Standard | `pivots-standard` | **overlay** | P, R1, S1, R2, S2, R3, S3 | NumPy reference |
| Fibonacci Pivot Points | `pivots-fibonacci` | **overlay** | P, R1, S1, R2, S2, R3, S3 | Engine property tests |
| Camarilla Pivot Points | `pivots-camarilla` | **overlay** | P, R1, S1, R2, S2, R3, S3, R4, S4 | Engine property tests |
| Woodie's Pivot Points | `pivots-woodie` | **overlay** | P, R1, S1, R2, S2, R3, S3 | Engine property tests |
| DeMark Pivot Points | `pivots-demark` | **overlay** | P, R1, S1 | Engine property tests |

### Statistical (10)

| Indicator | Id | Placement | Outputs | Checked against |
|---|---|---|---|---|
| Linear Regression *(listed here too)* | `linreg` | **overlay**, pane | Linear regression | TA-Lib |
| Standard Deviation *(listed here too)* | `stdev` | **pane** | StdDev | TA-Lib |
| Z-Score | `zscore` | **pane** | Z-score | NumPy reference |
| Linear Regression Slope | `linreg-slope` | **pane** | Slope | TA-Lib |
| Correlation Coefficient | `correlation` | **pane** | Correlation | TA-Lib |
| Beta | `beta` | **pane** | Beta | NumPy reference |
| Standard Error | `std-error` | **pane** | Standard error | NumPy reference |
| Historical Range | `hist-range` | **pane** | Range | Engine property tests |
| Percentage Change | `pct-change` | **pane** | % change | Engine property tests |
| Price Channel | `price-channel` | **overlay** | Upper, Middle, Lower | Engine property tests |
