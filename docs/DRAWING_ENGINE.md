# Drawing Engine

The drawing engine lives in `src/lib/drawing/` (pure TypeScript) with a thin chart adapter in
`src/components/chart/drawing/`. The product specification it implements is
[`DRAWING_TOOLS_SPEC.md`](./DRAWING_TOOLS_SPEC.md); all 79 tools in that spec are implemented.

## Why this is not a chart-library overlay

Lightweight Charts offers price lines and markers. That covers horizontal lines and little else.
Drawings need things a chart library does not provide:

- **Anchors outside the data.** A ray runs into the future; a forecast starts after the last bar.
  The library only converts times that have a candle, so the engine owns a `TimeAxis` that
  extrapolates using the typical candle interval.
- **Their own geometry.** Fibonacci levels, Gann fans, pitchforks, Elliott waves, harmonic patterns,
  regression channels and position boxes are computed from the anchors, not drawn by the library.
- **Their own hit-testing, selection, handles, undo/redo, grouping, locking, copy/paste and persistence.**
- **Their own pointer handling.** While a gesture belongs to a drawing, the chart must not pan.
- **Stability across timeframes and instruments.** Anchors are stored as UTC time + price, never pixels.

## Architecture

```
Drawing (anchors: time+price, style, props)
   │  Mapper (TimeAxis + chart scales)        ← only place that knows the chart library
   ▼
screen points ──► tool.build(ctx) ──► Shape[]  (PolyShape | TextShape; curves are flattened)
                                        ├─► render.ts  (Canvas2D, via a series primitive)
                                        └─► shapes.ts  (hit-testing, rect intersection)
```

| Layer | Location | Responsibility |
|---|---|---|
| Model + maths | `src/lib/drawing/` (`types`, `geometry`, `mapper`, `shapes`, `render`, `style`, `colors`, `format`, `magnet`, `sanitize`) | No React, no chart library, fully unit-tested |
| Tools | `src/lib/drawing/tools/*.ts` | One `ToolDefinition` per tool, registered in `registry.ts` |
| State | `src/store/slices/drawingsSlice.ts`, `drawingPrefsSlice.ts`, `toolsSlice.ts` | Redux. History is snapshot-based; a drag is one undo step |
| Chart adapter | `DrawingEngine.ts` (series primitive), `DrawingController.ts` (pointer/keyboard) | Paints and routes input |
| UI | `src/components/drawing/` | Tool flyout, colour picker, quick-edit bar, settings dialog, drawings panel |
| Persistence | `WorkspaceSnapshot.drawings` + `drawingPrefs` in IndexedDB | Unknown tool ids are preserved |

### Creation gestures

- Press-drag-release defines a two-anchor tool in one motion; click-click also works.
- Multi-point tools finish with Enter, double-click on the last point, or the Finish button.
- Freehand tools add an anchor every 3 px or more.
- While drafting, `padDraft` fills un-clicked anchors with the cursor so tools never see too few anchors.
- A second finger aborts the gesture so pinch-zoom keeps working.

### Favourites bar

Tools starred in the picker appear in a floating **favourites bar** on the chart (Drawing Tools Spec §8), as icons
(the name is in the tooltip), in the order set in the picker's Favourites tab (up/down arrows there). One click activates a tool; clicking it again
leaves it. Drag the bar by its grip; × hides it and the star button in the left toolbar shows it again. Its
visibility and position (fractions of the chart area) are saved with the user's drawing preferences
(`drawingPrefs.favoritesBar`). Component: `src/components/drawing/FavoritesBar.tsx`.

### Tool icons

Every tool has its own icon (`TOOL_ICONS` in `src/config/drawingTools.ts`), used by the picker, the favourites bar
and the Drawings panel. A test (`src/config/drawingTools.test.ts`) fails if a tool has no icon or two tools share one.

### Drawing limit (performance safeguard)

A workspace holds at most **5,000 drawings** across all its symbols (`DRAWING_LIMIT` in `lib/drawing/sanitize.ts`).
Every drawing is checked on each frame and saved with the workspace, so the cap keeps the chart responsive.
- From 4,500 drawings an amber note shows the count (dismissable).
- At the limit, new drawings, pastes and duplicates are **refused** (a paste or duplicate that would go over is
  refused as a whole) and a red note explains why. Nothing is ever deleted automatically.
- Loading a saved workspace never drops drawings at the limit; only a far higher ceiling (100,000) guards against
  corrupted data, and it is logged if hit.

### Pointer modes vs tools

Cursor, crosshair, select and eraser are pointer modes (`toolsSlice.pointerMode`), not registry tools.

### Honest labelling

Position tools, Forecast and Projection are analytical estimates; Bars Pattern and Ghost Feed show a
copy of past candles. Each is labelled as such on the chart.

## Adding a tool

1. Add a `defineTool({...})` in the matching file in `src/lib/drawing/tools/`.
   Give it an id, name, category, description, `creation`, `styleCaps`, `defaultStyle`, optional
   `options`/`defaultProps`/`sanitizeProps`, and a `build(ctx)` returning shapes.
2. It is picked up by `registry.ts` automatically through the category array.
3. `registry.test.ts` then checks it for finite output, degenerate anchors, draft padding,
   far-future/past anchors, hit-testing and props sanitising. Update the per-category count there.
4. Regenerate the table below.

`build()` must never throw and never return NaN, whatever the anchors are.

## Tool status

All tools: implemented, covered by the registry tests, and drawn through the real UI in browser tests.

### Lines (10)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Trend Line | `trendline` | points ×2 | Draws a line between two points. |
| Extended Line | `extended-line` | points ×2 | Draws a line that extends in both directions. |
| Trend Angle | `trend-angle` | points ×2 | Measures and displays the angle of a trend line. |
| Horizontal Line | `horizontal-line` | points ×1 | Draws a horizontal line across the chart. |
| Horizontal Ray | `horizontal-ray` | points ×1 | Extends a horizontal line in one direction. |
| Vertical Line | `vertical-line` | points ×1 | Draws a vertical line at a selected time. |
| Cross Line | `cross-line` | points ×1 | Combines horizontal and vertical lines. |
| Ray | `ray` | points ×2 | Draws a line extending from an initial point in one direction. |
| Info Line | `info-line` | points ×2 | Measures the price and time difference between two points. |
| Trend Line with Arrows | `trendline-arrows` | points ×2 | Draws a trend line with configurable arrowheads. |

### Channels (9)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Parallel Channel | `parallel-channel` | points ×3 | Draws two parallel lines around price movement. |
| Regression Trend | `regression-trend` | points ×2 | Displays a linear regression trend line. |
| Regression Trend Channel | `regression-trend-channel` | points ×2 | Displays a regression line with upper and lower boundaries. |
| Flat Top/Bottom Channel | `flat-top-bottom` | points ×3 | Creates a channel with a horizontal upper or lower boundary. |
| Disjoint Channel | `disjoint-channel` | points ×4 | Creates a channel using independently positioned boundaries. |
| Schiff Pitchfork | `schiff-pitchfork` | points ×3 | Creates a Schiff-style pitchfork. |
| Modified Schiff Pitchfork | `modified-schiff-pitchfork` | points ×3 | Creates a modified Schiff pitchfork. |
| Andrews Pitchfork | `andrews-pitchfork` | points ×3 | Creates a three-point pitchfork. |
| Inside Pitchfork | `inside-pitchfork` | points ×3 | Creates an inside pitchfork variation. |

### Shapes (12)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Rectangle | `rectangle` | points ×2 | Draws a rectangular area on the chart. |
| Rotated Rectangle | `rotated-rectangle` | points ×3 | Draws a rectangle at an adjustable angle. |
| Path | `path` | multi | Creates a connected freeform path. |
| Brush | `brush` | freehand | Allows freehand drawing. |
| Highlighter | `highlighter` | freehand | Highlights chart areas with a translucent stroke. |
| Circle | `circle` | points ×2 | Draws a circle. |
| Ellipse | `ellipse` | points ×2 | Draws an ellipse. |
| Triangle | `triangle` | points ×3 | Draws a triangle. |
| Arc | `arc` | points ×3 | Draws an arc between selected points. |
| Curve | `curve` | points ×3 | Draws a curved line. |
| Polyline | `polyline` | multi | Connects multiple points using straight segments. |
| Polygon | `polygon` | multi | Creates a closed shape using multiple points. |

### Fibonacci (11)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Fibonacci Retracement | `fib-retracement` | points ×2 | Displays Fibonacci retracement levels between two price points. |
| Trend-Based Fibonacci Extension | `fib-extension` | points ×3 | Projects Fibonacci extension levels using three points. |
| Fibonacci Channel | `fib-channel` | points ×3 | Displays Fibonacci levels within a channel. |
| Fibonacci Time Zone | `fib-time-zone` | points ×2 | Displays vertical Fibonacci-based time intervals. |
| Fibonacci Speed Resistance Fan | `fib-speed-fan` | points ×2 | Displays diagonal Fibonacci resistance and support lines. |
| Fibonacci Trend-Based Time | `fib-trend-time` | points ×3 | Projects time intervals using Fibonacci relationships. |
| Fibonacci Circles | `fib-circles` | points ×2 | Displays circular Fibonacci levels. |
| Fibonacci Spiral | `fib-spiral` | points ×2 | Creates a Fibonacci-based spiral. |
| Fibonacci Arcs | `fib-arcs` | points ×2 | Displays curved Fibonacci levels. |
| Fibonacci Wedge | `fib-wedge` | points ×3 | Displays Fibonacci-based wedge levels. |
| Pitchfan | `pitchfan` | points ×3 | Displays Fibonacci-based pitchfan lines. |

### Gann (5)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Gann Box | `gann-box` | points ×2 | Creates a Gann analysis box. |
| Gann Square Fixed | `gann-square-fixed` | points ×2 | Creates a fixed Gann square. |
| Gann Square | `gann-square` | points ×2 | Creates a configurable Gann square. |
| Gann Fan | `gann-fan` | points ×2 | Displays Gann angle lines. |
| Gann Square 9 | `gann-square-9` | points ×2 | Provides a Square of Nine analysis tool. |

### Patterns (12)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Elliott Impulse Wave | `elliott-impulse` | points ×6 | Marks an Elliott impulse wave structure. |
| Elliott Correction Wave | `elliott-correction` | points ×4 | Marks an Elliott corrective wave structure. |
| Elliott Triangle Wave | `elliott-triangle` | points ×6 | Marks an Elliott triangle wave structure. |
| Elliott Double Combination | `elliott-double-combo` | points ×4 | Marks a double-combination wave structure. |
| Elliott Triple Combination | `elliott-triple-combo` | points ×6 | Marks a triple-combination wave structure. |
| ABCD Pattern | `abcd` | points ×4 | Draws an ABCD price pattern. |
| Three Drives Pattern | `three-drives` | points ×6 | Draws a three-drives pattern. |
| Head and Shoulders | `head-shoulders` | points ×7 | Marks a head-and-shoulders pattern. |
| XABCD Pattern | `xabcd` | points ×5 | Draws a five-point harmonic pattern. |
| Cypher Pattern | `cypher` | points ×5 | Draws a Cypher harmonic pattern. |
| Triangle Pattern | `triangle-pattern` | points ×4 | Marks a triangle formation. |
| Three-Point Pattern | `three-point-pattern` | points ×3 | Connects three selected chart points. |

### Measure & Position (9)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Price Range | `price-range` | points ×2 | Measures the price difference between two points. |
| Date Range | `date-range` | points ×2 | Measures the time difference between two points. |
| Date and Price Range | `date-price-range` | points ×2 | Measures both time and price differences. |
| Long Position | `long-position` | points ×2 | Visualises a potential long trade, including entry, stop loss and take profit. |
| Short Position | `short-position` | points ×2 | Visualises a potential short trade, including entry, stop loss and take profit. |
| Forecast | `forecast` | points ×2 | Projects a possible future price movement. |
| Bars Pattern | `bars-pattern` | points ×3 | Copies and positions a selected historical candle pattern. |
| Ghost Feed | `ghost-feed` | points ×3 | Displays a visual projection of possible future price movement. |
| Projection | `projection` | points ×3 | Projects price movement or chart structures into the future. |

### Text & Annotations (11)

| Tool | Id | Creation | Description |
|---|---|---|---|
| Text | `text` | points ×1 | Adds text directly to the chart. |
| Anchored Text | `anchored-text` | points ×1 | Adds text attached to a specific time and price coordinate. |
| Note | `note` | points ×1 | Adds a note to a chart location. |
| Callout | `callout` | points ×2 | Adds a labelled callout with a pointer. |
| Price Label | `price-label` | points ×1 | Displays a label at a selected price level. |
| Price Note | `price-note` | points ×1 | Adds a note associated with a price level. |
| Signpost | `signpost` | points ×1 | Displays a labelled directional marker. |
| Flag Mark | `flag-mark` | points ×1 | Places a flag marker on the chart. |
| Arrow Marker | `arrow-marker` | points ×1 | Places an arrow at a selected location. |
| Pin | `pin` | points ×1 | Places a pin-style marker. |
| Emoji | `emoji` | points ×1 | Places an emoji on the chart. |
