BACKTRACE — INDICATOR ENGINE

Software Requirements Specification (SRS)

Module: Indicator Engine
Project: BackTrace
Version: 1.0
Status: Proposed Specification

---

1. INTRODUCTION

1.1 Purpose

The Indicator Engine is responsible for calculating, displaying, managing and configuring technical analysis indicators on financial charts.

It allows users to apply multiple technical indicators to a chart, customize their parameters and appearance, and use them during live market analysis, historical analysis, market replay and backtesting.

1.2 Core Objectives

1. Provide a comprehensive collection of technical indicators.
2. Support multiple instances of the same indicator.
3. Allow users to customize indicator parameters.
4. Support indicators displayed directly on the price chart.
5. Support indicators displayed in separate panes.
6. Allow complete customization of indicator colours and styles.
7. Support real-time indicator updates.
8. Ensure historical calculations are accurate.
9. Maintain synchronization with chart timeframes and replay positions.
10. Support saving and restoring indicator configurations.
11. Provide an extensible architecture for adding new indicators.
12. Maintain calculation accuracy across live, historical and replay environments.

1.3 Technology Context

- Frontend: Next.js, React and TypeScript.
- Charting Library: TradingView Lightweight Charts.
- Calculation Engine: Independent TypeScript modules.
- Backend: Django and Django REST Framework.
- Database: PostgreSQL.
- Data Exchange: Structured TypeScript objects and JSON.
- Rendering: Lightweight Charts series and custom rendering where necessary.

---

2. INDICATOR CATEGORIES AND SUPPORTED INDICATORS

The Indicator Library must organize indicators into searchable categories.

2.1 Trend Indicators

These indicators help identify market direction, trend strength and potential trend reversals.

Moving Averages

- Simple Moving Average (SMA)
- Exponential Moving Average (EMA)
- Weighted Moving Average (WMA)
- Volume Weighted Moving Average (VWMA)
- Double Exponential Moving Average (DEMA)
- Triple Exponential Moving Average (TEMA)
- Hull Moving Average (HMA)
- Smoothed Moving Average (SMMA/RMA)

Other Trend Indicators

- Moving Average Convergence Divergence (MACD)
- Parabolic SAR
- Supertrend
- Ichimoku Cloud
- Average Directional Index (ADX)
- Aroon Indicator
- Directional Movement Index (DMI)
- Vortex Indicator
- Linear Regression
- Moving Average Ribbon

2.2 Momentum Indicators

These indicators measure the speed and strength of price movements.

- Relative Strength Index (RSI)
- Stochastic Oscillator
- Stochastic RSI
- Commodity Channel Index (CCI)
- Rate of Change (ROC)
- Momentum
- Williams %R
- Awesome Oscillator
- Ultimate Oscillator
- True Strength Index (TSI)
- Fisher Transform
- Know Sure Thing (KST)

2.3 Volatility Indicators

These indicators measure market volatility and potential price expansion or contraction.

- Bollinger Bands
- Average True Range (ATR)
- Keltner Channels
- Donchian Channels
- Standard Deviation
- Historical Volatility
- Chaikin Volatility
- Average Range
- Bollinger Band Width

2.4 Volume Indicators

These indicators analyze volume and its relationship with price.

- Volume
- On-Balance Volume (OBV)
- Volume Weighted Average Price (VWAP)
- Money Flow Index (MFI)
- Accumulation/Distribution Line (A/D)
- Chaikin Money Flow (CMF)
- Volume Oscillator
- Volume Rate of Change
- Ease of Movement (EOM)
- Negative Volume Index (NVI)
- Positive Volume Index (PVI)
- Force Index

2.5 Support, Resistance and Pivot Indicators

- Pivot Points Standard
- Fibonacci Pivot Points
- Camarilla Pivot Points
- Woodie's Pivot Points
- DeMark Pivot Points

2.6 Statistical and Other Indicators

- Z-Score
- Linear Regression
- Linear Regression Slope
- Correlation Coefficient
- Beta
- Standard Error
- Historical Range
- Percentage Change
- Price Channel

---

3. INDICATOR DISCOVERY AND SELECTION

The application must provide an Indicator Library.

Functional Requirements

- Search indicators by name.
- Browse indicators by category.
- Display indicator descriptions.
- Display indicator previews where appropriate.
- Show recently used indicators.
- Support favouriting frequently used indicators.
- Allow users to add indicators directly from the library.
- Allow multiple indicators to be applied simultaneously.
- Provide a clear distinction between overlay and separate-pane indicators.
- Display the indicator's default parameters.
- Support indicator search using partial names and keywords.

4. INDICATOR INSTANCE MANAGEMENT

Every indicator added to a chart must be treated as an independent instance.

For example, users must be able to add:

- EMA 20
- EMA 50
- EMA 200
- RSI 14
- RSI 21
- MACD with custom parameters.

Each indicator instance must have:

- Unique identifier.
- Indicator type.
- Display name.
- Input parameters.
- Visual configuration.
- Visibility state.
- Pane assignment.
- Display order.
- Calculation state.
- Creation timestamp.
- Update timestamp.

Changing the settings of one indicator instance must not affect other instances of the same indicator type.

The engine must support adding, editing, duplicating, hiding, showing, moving and removing indicator instances.

5. INDICATOR CONFIGURATION

Each indicator must expose configurable parameters relevant to its calculation.

The configuration interface must be dynamic and display only the parameters applicable to the selected indicator.

5.1 Moving Average Settings

Parameter| Description| Default
Length| Calculation period| 20
Source| Price source| Close
Offset| Horizontal displacement| 0
MA Type| Calculation method| SMA

Supported price sources:

- Open
- High
- Low
- Close
- HL2 (High + Low) / 2
- HLC3 (High + Low + Close) / 3
- OHLC4 (Open + High + Low + Close) / 4
- Weighted Close

5.2 RSI Settings

Parameter| Description| Default
Length| RSI calculation period| 14
Source| Price source| Close
Upper Band| Overbought level| 70
Lower Band| Oversold level| 30
Middle Band| Centre reference| 50

5.3 MACD Settings

Parameter| Description| Default
Fast Length| Fast EMA period| 12
Slow Length| Slow EMA period| 26
Signal Smoothing| Signal period| 9
Source| Price source| Close
Oscillator MA| Oscillator calculation type| EMA
Signal MA| Signal calculation type| EMA

5.4 Bollinger Bands Settings

Parameter| Description| Default
Length| Calculation period| 20
Source| Price source| Close
Standard Deviation| Band multiplier| 2
Offset| Horizontal displacement| 0
Basis MA Type| Basis calculation type| SMA

5.5 ATR Settings

Parameter| Description| Default
Length| Calculation period| 14
Smoothing| Smoothing method| RMA
Source| OHLC price data| Standard

5.6 Volume Settings

Parameter| Description| Default
Volume Source| Market volume field| Volume
Up Colour| Bullish volume colour| Configurable
Down Colour| Bearish volume colour| Configurable
Smoothing| Optional smoothing period| Disabled

All indicators must have appropriate default parameters. Users must be able to restore their default settings.

---

6. INDICATOR STYLING AND APPEARANCE

The Indicator Engine must provide comprehensive visual customization.

It must reuse the shared BackTrace colour palette and colour picker developed for the Drawing Engine.

A separate colour selection implementation must not be created for indicators.

6.1 Line Styling

Supported properties:

- Line colour.
- Line thickness.
- Line style:
  - Solid.
  - Dashed.
  - Dotted.
- Line transparency.
- Visibility toggle.

6.2 Histogram Styling

Supported properties:

- Positive histogram colour.
- Negative histogram colour.
- Transparency.
- Column width.
- Individual histogram visibility.

6.3 Area Styling

Supported properties:

- Fill colour.
- Fill transparency.
- Border colour.
- Border thickness.
- Upper area colour.
- Lower area colour.
- Gradient fills where supported.

6.4 Additional Styling

- Background colour.
- Upper band colour.
- Lower band colour.
- Middle line colour.
- Individual component visibility.
- Component-specific transparency.
- Custom line thickness.
- Custom line style.

6.5 Multi-Component Indicators

Indicators such as MACD, Bollinger Bands and Ichimoku Cloud must support independent styling for each component.

For example, MACD must allow separate styling for:

- MACD Line.
- Signal Line.
- Positive Histogram.
- Negative Histogram.

Bollinger Bands must allow separate styling for:

- Upper Band.
- Middle Band.
- Lower Band.
- Area Fill.

---

7. INDICATOR PLACEMENT AND PANE MANAGEMENT

The engine must support two primary indicator display locations.

7.1 Overlay Indicators

Overlay indicators are displayed directly on the main price chart.

Examples:

- Moving Averages.
- Bollinger Bands.
- VWAP.
- Supertrend.
- Ichimoku Cloud.
- Parabolic SAR.
- Donchian Channels.

7.2 Separate Pane Indicators

Separate-pane indicators are displayed in their own chart panels above or below the main price chart.

Examples:

- RSI.
- MACD.
- Stochastic.
- ATR.
- CCI.
- Volume.
- OBV.
- MFI.

7.3 Pane Management Requirements

- Create a separate pane when required.
- Allow multiple compatible indicators in one pane.
- Allow users to move indicators between compatible panes.
- Resize panes vertically.
- Collapse and expand panes.
- Remove panes when empty.
- Synchronize time scales across all panes.
- Maintain crosshair synchronization.
- Allow independent pane visibility.
- Support pane-specific scaling.
- Support automatic scaling where appropriate.
- Allow users to configure pane height.

An indicator must declare whether it supports overlay rendering, separate-pane rendering or both.

---

8. INDICATOR MANAGEMENT INTERFACE

Users must be able to manage active indicators directly from the chart.

Required actions:

Action| Description
Edit| Open indicator settings.
Hide| Temporarily hide the indicator.
Show| Restore a hidden indicator.
Remove| Delete the indicator instance.
Duplicate| Create another instance with the same configuration.
Move| Change its pane assignment.
Reset| Restore default parameters and styling.
Lock| Prevent accidental configuration changes.

The application must provide an Active Indicators Panel.

The panel must:

- Display all active indicators.
- Group indicators by pane.
- Display indicator names and parameters.
- Display visibility status.
- Provide access to indicator settings.
- Provide remove and duplicate actions.
- Support reordering where appropriate.
- Indicate whether an indicator is an overlay or pane indicator.

---

9. INDICATOR CALCULATION ENGINE

The calculation engine is the mathematical core of the Indicator Engine.

It must operate independently of the chart rendering library.

The calculation engine must produce structured indicator output that can be consumed by the rendering layer.

9.1 Data Inputs

The engine must accept standard OHLCV market data:

- Timestamp.
- Open.
- High.
- Low.
- Close.
- Volume.

It must support additional market data fields when available.

9.2 Calculation Requirements

The engine must:

1. Calculate indicators using historical market data.
2. Update calculations when new candles arrive.
3. Recalculate affected values when historical data changes.
4. Handle insufficient historical data.
5. Handle missing or invalid input values.
6. Support configurable calculation periods.
7. Avoid unnecessary full-history recalculations.
8. Cache previously calculated results.
9. Support multiple instances without configuration conflicts.
10. Maintain numerical precision.
11. Handle different market sessions and missing timestamps.
12. Support indicators with multiple output series.
13. Provide deterministic calculation results for identical inputs.
14. Define warm-up periods and output availability.
15. Handle zero denominators and other mathematical edge cases safely.

9.3 Incremental Calculations

The engine must support incremental calculations wherever the algorithm permits.

Examples:

- EMA must update using its previous EMA value and the latest source value.
- RSI must maintain the required rolling gain and loss state.
- SMA should use a rolling sum.
- Bollinger Bands should update rolling statistical calculations.
- OBV should update using the previous cumulative value.
- MACD should update its fast EMA, slow EMA and signal EMA states.

When historical candles are modified, the engine must invalidate and recalculate affected dependent values.

9.4 Calculation State

Each indicator instance must maintain its own calculation state.

The calculation state may include:

- Previous output values.
- Rolling sums.
- Previous averages.
- Previous gains and losses.
- Rolling buffers.
- Previous candle timestamp.
- Calculation checkpoint.
- Last processed candle index.

Calculation state must be reset or restored correctly when historical data, parameters or replay positions change.

---

10. INDICATOR ARCHITECTURE

The Indicator Engine must use a modular architecture.

Each indicator must be independently implemented, registered, configured, calculated and tested.

10.1 Proposed Directory Structure

IndicatorEngine/

- core/
  
  - IndicatorRegistry.ts
  - IndicatorManager.ts
  - IndicatorCalculator.ts
  - IndicatorTypes.ts
  - IndicatorInputs.ts
  - IndicatorOutputs.ts
  - IndicatorCache.ts
  - IndicatorState.ts
  - IndicatorLifecycle.ts

- calculations/
  
  - trend/
    - sma.ts
    - ema.ts
    - wma.ts
    - vwma.ts
    - dema.ts
    - tema.ts
    - hma.ts
    - macd.ts
    - supertrend.ts
    - parabolicSar.ts
    - ichimoku.ts
    - adx.ts
  - momentum/
    - rsi.ts
    - stochastic.ts
    - stochasticRsi.ts
    - cci.ts
    - roc.ts
    - momentum.ts
    - williamsR.ts
    - awesomeOscillator.ts
  - volatility/
    - atr.ts
    - bollingerBands.ts
    - keltnerChannels.ts
    - donchianChannels.ts
    - standardDeviation.ts
  - volume/
    - volume.ts
    - obv.ts
    - vwap.ts
    - mfi.ts
    - accumulationDistribution.ts
    - chaikinMoneyFlow.ts
  - pivots/
    - standardPivots.ts
    - fibonacciPivots.ts
    - camarillaPivots.ts
    - woodiePivots.ts
    - demarkPivots.ts
  - statistical/
    - zScore.ts
    - linearRegression.ts
    - correlation.ts
    - beta.ts

- rendering/
  
  - IndicatorRenderer.ts
  - LineRenderer.ts
  - HistogramRenderer.ts
  - AreaRenderer.ts
  - PaneRenderer.ts
  - IndicatorSeriesManager.ts
  - IndicatorScaleManager.ts

- configuration/
  
  - IndicatorSettings.ts
  - IndicatorStyles.ts
  - IndicatorDefaults.ts
  - IndicatorValidation.ts

- ui/
  
  - IndicatorLibrary.tsx
  - IndicatorSearch.tsx
  - IndicatorSettingsDialog.tsx
  - ActiveIndicatorsPanel.tsx
  - IndicatorPane.tsx
  - IndicatorStyleEditor.tsx

- integration/
  
  - ChartIndicatorAdapter.ts
  - ReplayIndicatorAdapter.ts
  - MarketDataAdapter.ts

- index.ts

This is a proposed logical structure. Files may be reorganized as implementation develops, provided the architectural separation is preserved.

---

11. INDICATOR REGISTRY

The engine must implement a central Indicator Registry.

The registry is responsible for:

- Registering available indicators.
- Identifying indicators by unique type identifiers.
- Providing indicator metadata.
- Providing default parameters.
- Providing default styling.
- Defining input validation rules.
- Defining output series.
- Defining display modes.
- Defining supported pane types.
- Defining calculation functions.
- Defining required historical data.

Every indicator must be registered through a consistent interface.

Adding a new indicator must not require modifications to the core calculation engine.

---

12. INDICATOR RENDERING INTEGRATION

BackTrace uses TradingView Lightweight Charts.

The rendering layer must translate calculation outputs into chart series.

12.1 Rendering Mapping

Indicator Output| Rendering Method
Moving Averages| Line series
Bollinger Bands| Multiple line series and supported area fills
RSI| Line series
MACD| Line and histogram series
Volume| Histogram series
ATR| Line series
Stochastic| Multiple line series
VWAP| Line series
Supertrend| Line series with bullish/bearish segments
Ichimoku Cloud| Multiple lines and cloud areas

12.2 Rendering Requirements

- Update existing series when new values arrive.
- Avoid unnecessary series recreation.
- Remove unused series when indicators are deleted.
- Maintain indicator-to-series relationships.
- Support multiple series per indicator.
- Apply styling independently to each series.
- Support pane-specific rendering.
- Synchronize timestamps with the main chart.
- Handle missing values without drawing misleading connections.
- Support custom renderers when native chart series are insufficient.

The calculation engine must never depend directly on Lightweight Charts APIs.

The rendering adapter must be responsible for translating indicator outputs into chart-specific objects.

---

13. TIMEFRAME SYNCHRONIZATION

Indicators must automatically respond when users change chart timeframes.

Examples:

- 1-minute chart: Use 1-minute candles.
- 5-minute chart: Use 5-minute candles.
- 15-minute chart: Use 15-minute candles.
- 1-hour chart: Use 1-hour candles.
- Daily chart: Use daily candles.

Requirements:

- Recalculate indicators when the chart timeframe changes.
- Load sufficient historical data for indicator warm-up periods.
- Invalidate incompatible cached results.
- Preserve indicator settings when changing timeframes.
- Maintain correct timestamp alignment.
- Support future multi-timeframe indicators.
- Support indicators that reference higher or lower timeframes.

---

14. MARKET REPLAY AND BACKTESTING COMPATIBILITY

This is a critical requirement for BackTrace.

Indicators must work correctly during historical market replay.

14.1 Replay Requirements

- Indicators must calculate using only data available at the current replay position.
- Future candles must never influence historical indicator values.
- Indicators must update as replay progresses.
- Pausing replay must pause indicator updates.
- Changing replay speed must not affect calculation accuracy.
- Moving replay backwards must restore the correct historical indicator state.
- Resetting replay must restore the initial indicator state.
- Changing the replay starting point must trigger appropriate historical recalculation.
- Replay must support indicator calculation checkpoints.
- Replay calculations must be deterministic.

14.2 Non-Repainting Requirements

Indicators must not use future information to calculate values for previously completed candles.

For indicators that naturally change the current unfinished candle value, the engine must distinguish between:

- Provisional values.
- Confirmed candle values.

Indicators that use future-dependent logic must explicitly declare this behaviour and must not silently present future-dependent results as confirmed historical signals.

---

15. INDICATOR ALERTS AND SIGNALS

The architecture should allow future integration with an Indicator Alert Engine.

Potential alert conditions include:

- RSI crossing above a specified level.
- RSI crossing below a specified level.
- MACD bullish crossover.
- MACD bearish crossover.
- Moving average crossover.
- Price crossing a moving average.
- Price crossing Bollinger Bands.
- Volume exceeding a specified threshold.
- Indicator value reaching a specified level.

Alert evaluation must be separated from the calculation logic.

The initial implementation may exclude notifications, but indicator outputs must be structured to support future signal detection.

---

16. INDICATOR DATA AND PERSISTENCE

Users must not have to reconfigure indicators whenever they reopen a chart.

16.1 Data to Persist

- Indicator ID.
- Indicator type.
- Indicator parameters.
- Colour configuration.
- Line and histogram styles.
- Visibility state.
- Pane assignment.
- Pane order.
- Indicator display order.
- Associated chart layout.
- Creation timestamp.
- Last updated timestamp.

16.2 Suggested Database Model

IndicatorInstance

Field| Type
id| UUID
user_id| Foreign Key
chart_layout_id| Foreign Key
indicator_type| String
parameters| JSON
styles| JSON
visibility| Boolean
pane_id| UUID / nullable
display_order| Integer
created_at| DateTime
updated_at| DateTime

16.3 Persistence Requirements

- Save indicator configurations.
- Restore indicator configurations when loading a chart.
- Support multiple chart layouts.
- Maintain independent configurations per layout.
- Validate configurations before saving.
- Handle deleted or unavailable indicator types gracefully.
- Support future indicator template functionality.

Indicator calculations should generally happen on the client side using TypeScript.

The backend should primarily handle persistence, user configurations and synchronization.

---

17. PERFORMANCE REQUIREMENTS

The engine must be designed for charts containing multiple active indicators.

Requirements:

1. Efficient calculations for large historical datasets.
2. Incremental updates.
3. Calculation caching.
4. Avoid unnecessary React component re-renders.
5. Avoid unnecessary chart series recreation.
6. Efficient cleanup when indicators are removed.
7. Proper memory management.
8. Background processing for computationally expensive indicators where necessary.
9. No artificial low indicator-count limit in the product design.
10. Efficient recalculation after timeframe changes.
11. Efficient restoration of historical calculation state.
12. Avoid blocking chart interactions during expensive calculations.

The system must remain responsive when multiple indicators are active simultaneously.

---

18. ERROR HANDLING AND VALIDATION

The Indicator Engine must handle errors without crashing the chart.

Validation requirements:

- Reject invalid calculation periods.
- Reject unsupported parameter values.
- Validate source fields.
- Handle insufficient historical data.
- Handle zero denominators.
- Handle missing OHLCV values.
- Handle invalid timestamps.
- Handle incompatible pane assignments.
- Handle unavailable indicator definitions.
- Handle calculation failures gracefully.

The interface must communicate configuration and calculation errors clearly.

An indicator calculation failure must not interrupt the operation of other indicators.

---

19. USER INTERFACE REQUIREMENTS

The following UI components must be developed.

19.1 Indicator Library

Provides:

- Indicator search.
- Category browsing.
- Indicator descriptions.
- Indicator selection.
- Recently used indicators.
- Favourite indicators.

19.2 Indicator Settings Dialog

Provides:

- Input parameters.
- Styling settings.
- Visibility settings.
- Reset to defaults.
- Save and cancel actions.

19.3 Active Indicators Panel

Provides:

- List of active indicators.
- Indicator names.
- Indicator parameters.
- Visibility controls.
- Settings access.
- Remove action.
- Duplicate action.
- Pane grouping.

19.4 Indicator Pane

Provides:

- Indicator visualization.
- Pane resizing.
- Pane collapse and expansion.
- Pane-specific scale management.
- Synchronized crosshair and time axis.

---

20. FUTURE ADVANCED FEATURES

These features should be considered in the architecture but do not need to be included in the first implementation.

1. Custom user-defined indicators.
2. Custom indicator scripting language.
3. Indicator alerts and notifications.
4. Indicator-based trading strategies.
5. Multi-timeframe indicators.
6. Indicator-to-indicator calculations.
7. Indicator signals and crossover detection.
8. Indicator templates.
9. Community-shared indicators.
10. Import and export of indicator configurations.
11. Custom indicator libraries and plugins.
12. Custom mathematical expressions.
13. Indicator backtesting.
14. Strategy condition builders.
15. Custom indicator publication and sharing.

---

21. NON-FUNCTIONAL REQUIREMENTS

Requirement| Description
Accuracy| Indicator formulas must produce mathematically correct results.
Performance| Calculations must not noticeably interrupt chart interaction.
Reliability| Invalid configurations must not crash the chart.
Scalability| New indicators must be added without changing the core engine.
Maintainability| Each indicator must be independently testable.
Compatibility| Indicators must work across supported chart timeframes.
Consistency| Replay, historical and live calculations must use consistent algorithms.
Persistence| Configurations must survive reloads and layout restoration.
Extensibility| New indicator categories and calculation methods must be supported.
Isolation| Errors in one indicator must not affect other indicators.

---

22. TESTING REQUIREMENTS

Every indicator must have independent mathematical tests.

Testing must cover:

- Standard calculation examples.
- Edge cases.
- Insufficient historical data.
- Missing values.
- Zero denominators.
- Parameter changes.
- Historical recalculation.
- Incremental updates.
- Multiple indicator instances.
- Timeframe changes.
- Replay progression.
- Replay reversal.
- Replay reset.
- Rendering integration.
- Persistence and restoration.

Calculation results should be compared against independently verified reference calculations.

The same input dataset and configuration must always produce the same output.

---

23. ACCEPTANCE CRITERIA

The Indicator Engine will be considered functionally complete when:

- [ ] Users can search and add indicators.
- [ ] All specified indicator categories are supported.
- [ ] Multiple indicators can run simultaneously.
- [ ] Multiple instances of the same indicator can coexist.
- [ ] Users can configure indicator parameters.
- [ ] Users can customize indicator appearance.
- [ ] Overlay indicators render correctly.
- [ ] Separate indicator panes work correctly.
- [ ] Users can hide indicators.
- [ ] Users can show hidden indicators.
- [ ] Users can duplicate indicators.
- [ ] Users can remove indicators.
- [ ] Users can move indicators between compatible panes.
- [ ] Indicators update with incoming market data.
- [ ] Timeframe changes trigger appropriate recalculations.
- [ ] Historical replay produces correct indicator values.
- [ ] No future data leaks into confirmed historical calculations.
- [ ] Indicator configurations are saved and restored.
- [ ] Each indicator is independently testable.
- [ ] New indicators can be registered without modifying the core calculation engine.
- [ ] Calculation results pass independent mathematical tests.
- [ ] Calculation failures are isolated and handled gracefully.

---

24. IMPLEMENTATION PRIORITY

Development should be divided into phases.

Phase| Scope
Phase 1| Engine architecture, registry, calculation interfaces and rendering integration
Phase 2| SMA, EMA, WMA, RSI, MACD and Volume
Phase 3| Bollinger Bands, ATR, Stochastic, VWAP and OBV
Phase 4| Remaining standard indicators
Phase 5| Indicator management, styling and persistence
Phase 6| Replay integration and performance optimization
Phase 7| Advanced and custom indicators

The phases may overlap during development, but mathematical calculation and rendering correctness must be established before expanding the indicator library.

---

25. FINAL ARCHITECTURAL REQUIREMENT

BackTrace must implement three independent layers within the Indicator Engine.

Layer 1: Indicator Calculation Engine

Responsibilities:

- Mathematical calculations.
- Historical data processing.
- Incremental calculations.
- Calculation state management.
- Calculation caching.
- Input validation.

Layer 2: Indicator Management Layer

Responsibilities:

- Indicator instances.
- Settings and parameters.
- Visibility management.
- Pane management.
- Indicator lifecycle.
- Configuration persistence.

Layer 3: Indicator Rendering Layer

Responsibilities:

- Lightweight Charts integration.
- Line series.
- Histogram series.
- Area rendering.
- Pane rendering.
- Series lifecycle and styling.

These layers must communicate through clearly defined interfaces.

The calculation engine must not depend directly on Lightweight Charts. The management layer must not contain indicator-specific mathematical formulas. The rendering layer must not independently calculate indicator values.

This separation is mandatory to ensure that BackTrace remains modular, maintainable and extensible.

---

END OF INDICATOR ENGINE SRS