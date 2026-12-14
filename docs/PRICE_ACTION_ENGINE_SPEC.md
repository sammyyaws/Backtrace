BACKTRACE

PRICE ACTION ENGINE

SOFTWARE REQUIREMENTS SPECIFICATION (SRS)

Document Version: 1.0
Module: Price Action Engine
Project: BackTrace
Implementation Stage: Core Detection Engine
Status: Proposed
Priority: High

---

1. INTRODUCTION

1.1 Purpose

The Price Action Engine is responsible for analysing historical and real-time market price data to identify market structures, liquidity events, price imbalances, institutional price zones, important price levels, trading sessions and candlestick patterns.

The engine will provide automated price-action analysis and expose structured detection results to the chart visualisation system.

1.2 Implementation Philosophy

The first implementation will use predefined detection rules and fixed default parameters.

However, the system must be designed to support future customisation without requiring changes to the underlying detection algorithms.

The initial implementation must prioritise:

- Detection accuracy.
- Deterministic calculations.
- Historical consistency.
- Non-repainting confirmed signals.
- Efficient processing.
- Separation of detection and rendering.
- Extensible architecture.

1.3 Scope

The initial implementation covers:

1. Market Structure Detection.
2. Swing High and Swing Low Detection.
3. Break of Structure (BOS).
4. Change of Character (CHoCH).
5. Liquidity Analysis.
6. Fair Value Gap (FVG).
7. Order Block Detection.
8. Supply and Demand Zones.
9. Support and Resistance.
10. Previous Period Levels.
11. Trading Session Analysis.
12. Candlestick Pattern Recognition.
13. Basic Price Action Event Management.

Advanced user configuration and custom strategy building are outside the initial implementation scope.

---

2. SYSTEM ARCHITECTURE

2.1 Architectural Structure

The Price Action Engine must be divided into four primary layers.

Layer 1: Detection Algorithms

Responsible for processing market data and identifying price-action events.

Layer 2: Detection Data Management

Responsible for storing, updating, validating and managing detected objects.

Layer 3: Price Action Event Management

Responsible for managing event lifecycles, timestamps, confirmation states and historical records.

Layer 4: Price Action Renderer

Responsible for displaying detected objects on the chart.

2.2 Data Flow

Market Data → Data Normalisation → Detection Algorithms → Detection Data Management → Event Management → Price Action Renderer.

2.3 Separation of Responsibilities

The detection engine must not directly manipulate chart elements.

The renderer must not independently calculate market structure or price-action conditions.

All calculations must originate from the detection layer.

The data management layer must provide a consistent interface through which detection results can be accessed by the renderer, alerts and future backtesting modules.

---

3. MARKET DATA REQUIREMENTS

3.1 Input Data

The engine must receive OHLCV candle data from the Chart Engine.

Each candle must contain:

- Symbol.
- Timeframe.
- Timestamp.
- Open.
- High.
- Low.
- Close.
- Volume, where available.
- Candle completion status.

3.2 Data Validation

Before processing, the engine must validate:

1. High must be greater than or equal to Low.
2. Open and Close must fall within the High-Low range.
3. Candle timestamps must be correctly ordered.
4. Duplicate candles must be handled.
5. Missing candles must not generate fabricated price-action events.
6. Incomplete candles must be distinguished from completed candles.

3.3 Data Updates

The engine must support:

- Initial historical data loading.
- Historical data extension.
- New candle updates.
- Current candle updates.
- Timeframe changes.
- Symbol changes.
- Historical candle corrections.

3.4 Price Precision

All calculations must respect the instrument's price precision.

Price comparisons must not rely on arbitrary floating-point equality.

Tick-size-aware comparisons must be used where appropriate.

---

4. MARKET STRUCTURE DETECTION

4.1 Purpose

Identify the directional behaviour of the market using significant swing highs and swing lows.

4.2 Market Structure Classifications

The engine must identify:

- Bullish Structure.
- Bearish Structure.
- Ranging Structure.
- Undetermined Structure.

4.3 Bullish Structure

A bullish structure is established when confirmed structural swing points demonstrate:

- Higher High (HH).
- Higher Low (HL).

4.4 Bearish Structure

A bearish structure is established when confirmed structural swing points demonstrate:

- Lower High (LH).
- Lower Low (LL).

4.5 Ranging Structure

A ranging structure is identified when price oscillates between relevant structural highs and lows without establishing a qualifying directional sequence.

The initial implementation must use a deterministic classification rule.

4.6 Structure Transition

The engine must detect transitions between:

- Bullish and bearish.
- Bearish and bullish.
- Directional and ranging.
- Ranging and directional.

4.7 Structure Classification Requirements

- Structural classification must use confirmed swing points.
- Incomplete structures must remain undetermined.
- Internal and external structure must be independently represented.
- The engine must preserve historical structural events.
- Structural direction must be calculated independently for each timeframe.

4.8 Output

Each structure object must contain:

- Structure ID.
- Direction.
- Structure Type.
- Relevant Swing High.
- Relevant Swing Low.
- Start Timestamp.
- Last Update Timestamp.
- Confirmation Status.

---

5. SWING HIGH AND SWING LOW DETECTION

5.1 Purpose

Identify local price extremes used as the foundation for market structure and liquidity calculations.

5.2 Swing High Definition

A candle is a swing high when its high is greater than the highs of the configured number of candles before and after it.

Initial implementation:

- Three candles to the left.
- Three candles to the right.

For a candidate candle at index i:

High[i] must be greater than High[i-3], High[i-2], High[i-1], High[i+1], High[i+2] and High[i+3].

5.3 Swing Low Definition

A candle is a swing low when its low is lower than the lows of the configured number of candles before and after it.

Initial implementation:

Low[i] must be lower than Low[i-3], Low[i-2], Low[i-1], Low[i+1], Low[i+2] and Low[i+3].

5.4 Confirmation Requirements

A swing cannot be confirmed until the required right-side candles have completed.

For the initial implementation, a swing requires three completed candles after the candidate candle.

The engine must distinguish:

- Candidate Swing.
- Confirmed Swing High.
- Confirmed Swing Low.

5.5 Equal-High and Equal-Low Edge Cases

The initial implementation must use strict comparisons for swing confirmation.

If multiple adjacent candles share the same extreme, the engine must apply a deterministic tie-breaking policy.

The selected policy must be documented and consistently applied.

5.6 Swing Classification

Every confirmed swing must be classified relative to the previous confirmed swing of the same type.

Swing High:

- Higher High.
- Lower High.
- Equal High, where applicable.

Swing Low:

- Higher Low.
- Lower Low.
- Equal Low, where applicable.

5.7 Output

- Swing ID.
- Symbol.
- Timeframe.
- Swing Type.
- Price.
- Candle Timestamp.
- Candle Index.
- Confirmation Timestamp.
- Classification.
- Confirmation Status.

---

6. BREAK OF STRUCTURE (BOS)

6.1 Purpose

Identify a structural breakout in the direction of the established market structure.

6.2 Bullish BOS

A bullish BOS occurs when a completed candle closes above a previously confirmed relevant structural swing high during bullish market structure.

6.3 Bearish BOS

A bearish BOS occurs when a completed candle closes below a previously confirmed relevant structural swing low during bearish market structure.

6.4 Detection Requirements

The engine must:

1. Identify the current structural direction.
2. Retrieve the relevant confirmed structural level.
3. Monitor subsequent completed candles.
4. Detect a close beyond the structural level.
5. Generate a BOS event.
6. Record the broken level.
7. Record the breakout candle.
8. Update the structure state.
9. Prevent duplicate BOS events for the same structural level.

6.5 Initial Confirmation Rule

Only candle closes beyond structural levels will qualify.

Wick penetration without a candle close beyond the level will not qualify as a confirmed BOS.

6.6 Output

- BOS ID.
- Direction.
- Broken Level.
- Broken Swing ID.
- Breakout Candle Timestamp.
- Breakout Price.
- Confirmation Timestamp.
- Structure Reference.
- Event Status.

---

7. CHANGE OF CHARACTER (CHoCH)

7.1 Purpose

Identify potential changes in market direction through the violation of an important structural level.

7.2 Bullish CHoCH

During bearish structure, a completed candle closes above the relevant confirmed lower high.

This generates a bullish CHoCH event.

7.3 Bearish CHoCH

During bullish structure, a completed candle closes below the relevant confirmed higher low.

This generates a bearish CHoCH event.

7.4 Requirements

- Identify the prevailing structural direction.
- Identify the relevant protected swing.
- Monitor completed candle closes.
- Detect violations of protected levels.
- Generate CHoCH events.
- Record the violated structural level.
- Record the breakout candle.
- Prevent duplicate signals.
- Update the structure transition state.

7.5 Event Distinction

BOS and CHoCH must be treated as different event types.

BOS represents a qualifying continuation break.

CHoCH represents a qualifying break against the prevailing structural direction.

The engine must not generate both events for the same structural break.

---

8. LIQUIDITY ANALYSIS

8.1 Purpose

Identify price levels where liquidity may be concentrated and detect price movements that interact with these levels.

8.2 Liquidity Types

- Buy-Side Liquidity (BSL).
- Sell-Side Liquidity (SSL).
- Equal Highs (EQH).
- Equal Lows (EQL).
- Swing High Liquidity.
- Swing Low Liquidity.
- Internal Liquidity.
- External Liquidity.

8.3 Equal High Detection

The engine must identify at least two confirmed swing highs whose price difference falls within the initial tolerance.

Initial tolerance:

0.05% of the instrument's reference price.

This tolerance is provisional and must be validated against different asset classes.

8.4 Equal Low Detection

The engine must identify at least two confirmed swing lows whose price difference falls within the initial tolerance.

8.5 Liquidity Pool Management

The engine must:

- Identify matching swing points.
- Group qualifying levels.
- Calculate a representative liquidity price.
- Track contributing swing points.
- Track the creation timestamp.
- Monitor subsequent price interaction.
- Identify whether the liquidity remains active or has been swept.

8.6 Liquidity Sweep Detection

Bullish Sweep:

1. An active sell-side liquidity level exists.
2. Price trades below that level.
3. The completed candle closes back above the level.
4. A bullish liquidity sweep event is generated.

Bearish Sweep:

1. An active buy-side liquidity level exists.
2. Price trades above that level.
3. The completed candle closes back below the level.
4. A bearish liquidity sweep event is generated.

8.7 Output

- Liquidity ID.
- Liquidity Type.
- Price Level.
- Contributing Swing IDs.
- Creation Timestamp.
- Sweep Timestamp.
- Sweep Price.
- Status.

---

9. FAIR VALUE GAP DETECTION

9.1 Purpose

Identify three-candle price imbalances.

9.2 Bullish FVG

A bullish FVG occurs when:

High of Candle 1 < Low of Candle 3.

The gap boundaries are:

- Lower Boundary = High of Candle 1.
- Upper Boundary = Low of Candle 3.

9.3 Bearish FVG

A bearish FVG occurs when:

Low of Candle 1 > High of Candle 3.

The gap boundaries are:

- Lower Boundary = High of Candle 3.
- Upper Boundary = Low of Candle 1.

9.4 Detection Requirements

- Identify bullish FVGs.
- Identify bearish FVGs.
- Calculate gap boundaries.
- Calculate midpoint.
- Record formation timestamp.
- Track subsequent price interaction.
- Track mitigation.
- Track invalidation.
- Prevent duplicate detection.

9.5 Initial Mitigation Rules

For bullish FVGs, price moving downward into the zone represents mitigation.

For bearish FVGs, price moving upward into the zone represents mitigation.

The engine must track:

- Unmitigated.
- Partially Mitigated.
- Fully Mitigated.

Initial full-mitigation threshold: 100% of the gap.

9.6 FVG Invalidation

A fully traversed FVG must be marked fully mitigated.

It must not automatically be deleted.

Its historical record must remain available.

Inverted FVG detection is reserved for a subsequent implementation stage.

---

10. ORDER BLOCK DETECTION

10.1 Purpose

Identify potential originating price zones associated with significant directional displacement.

10.2 Bullish Order Block

A bullish Order Block is initially defined as the last bearish candle preceding a qualifying bullish displacement that results in a confirmed bullish BOS.

10.3 Bearish Order Block

A bearish Order Block is initially defined as the last bullish candle preceding a qualifying bearish displacement that results in a confirmed bearish BOS.

10.4 Detection Requirements

- Identify qualifying displacement.
- Locate the relevant preceding opposing candle.
- Verify the resulting structural break.
- Identify the originating candle.
- Calculate the zone boundaries.
- Record the creation timestamp.
- Track subsequent price interaction.

10.5 Initial Zone Definition

The initial implementation will use the full high-low range of the originating candle.

10.6 Order Block Status

- Fresh.
- Tested.
- Partially Mitigated.
- Fully Mitigated.
- Invalidated.

10.7 Invalidation

A bullish Order Block is invalidated when price closes below its lower boundary.

A bearish Order Block is invalidated when price closes above its upper boundary.

10.8 Output

- Order Block ID.
- Direction.
- Upper Boundary.
- Lower Boundary.
- Origin Candle ID.
- Associated BOS ID.
- Creation Timestamp.
- Mitigation Status.
- Invalidation Timestamp.

---

11. SUPPLY AND DEMAND ZONES

11.1 Purpose

Identify originating consolidation areas associated with significant directional price movements.

11.2 Demand Zone

A demand zone is identified when a qualifying consolidation or basing structure precedes significant bullish displacement.

11.3 Supply Zone

A supply zone is identified when a qualifying consolidation or basing structure precedes significant bearish displacement.

11.4 Initial Detection Logic

The engine must:

1. Identify a short consolidation sequence.
2. Calculate its price boundaries.
3. Identify a subsequent directional departure.
4. Verify minimum displacement.
5. Create the corresponding supply or demand zone.
6. Track subsequent price interaction.

11.5 Zone Status

- Fresh.
- Tested.
- Partially Mitigated.
- Fully Mitigated.
- Invalidated.

11.6 Initial Parameters

The first implementation must use documented fixed values for:

- Maximum base candle count.
- Minimum departure distance.
- Consolidation range.
- Zone boundary calculation.

These values must be centralised in module constants.

---

12. SUPPORT AND RESISTANCE

12.1 Purpose

Identify significant horizontal price levels through repeated market reactions.

12.2 Support Detection

Support is identified by grouping relevant swing lows occurring within a defined price tolerance.

12.3 Resistance Detection

Resistance is identified by grouping relevant swing highs occurring within a defined price tolerance.

12.4 Requirements

- Identify repeated price reactions.
- Group nearby swing points.
- Calculate representative price levels.
- Count qualifying reactions.
- Track historical interactions.
- Identify confirmed breakouts.
- Identify potential role reversals.
- Maintain separate support and resistance objects.

12.5 Initial Level Strength

Level strength must initially be based on:

- Number of qualifying reactions.
- Number of distinct contributing swing points.
- Historical recency.

The initial scoring formula must be deterministic.

---

13. PREVIOUS PERIOD LEVELS

13.1 Purpose

Identify historical reference prices from completed trading periods.

13.2 Daily Levels

- Previous Day High (PDH).
- Previous Day Low (PDL).
- Previous Day Open (PDO).
- Previous Day Close (PDC).

13.3 Weekly Levels

- Previous Week High (PWH).
- Previous Week Low (PWL).
- Previous Week Open (PWO).
- Previous Week Close (PWC).

13.4 Monthly Levels

- Previous Month High (PMH).
- Previous Month Low (PML).
- Previous Month Open (PMO).
- Previous Month Close (PMC).

13.5 Requirements

- Calculate levels using historical candle data.
- Respect the configured market timezone.
- Respect trading-day boundaries.
- Update levels when a new period begins.
- Maintain historical levels.
- Support markets with different trading schedules.

---

14. TRADING SESSION ANALYSIS

14.1 Purpose

Identify major trading sessions and calculate their associated price ranges.

14.2 Supported Sessions

- Asian Session.
- London Session.
- New York Session.

14.3 Session Calculations

For each session, calculate:

- Opening Price.
- Highest Price.
- Lowest Price.
- Closing Price.
- Range.
- Midpoint.
- Opening Timestamp.
- Closing Timestamp.

14.4 Additional Detection

- Session High.
- Session Low.
- Session Breakout.
- Session Sweep.
- Session Overlap.

14.5 Requirements

- Support timezone-aware session definitions.
- Account for daylight saving time.
- Support historical calculations.
- Distinguish active and completed sessions.
- Avoid calculating a completed session from incomplete future data.

Initial session schedules must be stored centrally rather than scattered throughout the codebase.

---

15. DAILY AND PERIODIC OPEN LEVELS

15.1 Supported Levels

- Daily Open.
- Weekly Open.
- Monthly Open.
- Yearly Open.
- New York Midnight Open.
- Custom Session Open (future extension).

15.2 Requirements

- Calculate opening prices using configured period boundaries.
- Track historical opening levels.
- Associate levels with their respective periods.
- Update when new periods begin.

---

16. CANDLESTICK PATTERN RECOGNITION

16.1 Purpose

Identify common single-candle, two-candle and three-candle formations.

16.2 Single-Candle Patterns

- Doji.
- Dragonfly Doji.
- Gravestone Doji.
- Hammer.
- Inverted Hammer.
- Hanging Man.
- Shooting Star.
- Marubozu.
- Spinning Top.

16.3 Two-Candle Patterns

- Bullish Engulfing.
- Bearish Engulfing.
- Bullish Harami.
- Bearish Harami.
- Piercing Line.
- Dark Cloud Cover.
- Tweezer Top.
- Tweezer Bottom.

16.4 Three-Candle Patterns

- Morning Star.
- Evening Star.
- Three White Soldiers.
- Three Black Crows.
- Three Inside Up.
- Three Inside Down.
- Three Outside Up.
- Three Outside Down.

16.5 Detection Requirements

- Define exact mathematical conditions for every pattern.
- Identify bullish and bearish patterns.
- Record the candles involved.
- Record the detection timestamp.
- Avoid duplicate events.
- Distinguish confirmed patterns from developing patterns.
- Support historical detection.

16.6 Pattern Context

The initial implementation must identify patterns independently of broader market direction.

Trend-context filtering will be introduced in a later configuration stage.

---

17. PRICE ACTION EVENT MANAGEMENT

17.1 Purpose

Provide a unified structure for managing all detected price-action objects.

17.2 Common Object Properties

Every applicable detection object must contain:

- Unique ID.
- Symbol.
- Timeframe.
- Detection Type.
- Direction.
- Creation Timestamp.
- Confirmation Timestamp.
- Relevant Price.
- Upper Boundary, where applicable.
- Lower Boundary, where applicable.
- Source Candle References.
- Current Status.
- Detection Metadata.

17.3 Object Lifecycle

Objects must support relevant lifecycle states:

1. Candidate.
2. Developing.
3. Confirmed.
4. Active.
5. Tested.
6. Mitigated.
7. Invalidated.
8. Archived.

Not every detection type requires all lifecycle states.

17.4 Historical Records

The engine must preserve historical events even after they become inactive.

Historical events must remain available for chart replay and future backtesting.

---

18. PRICE ACTION RENDERING

18.1 Purpose

Visualise detection results on the chart using the Price Action Renderer.

18.2 Rendering Requirements

The renderer must support:

- Horizontal lines.
- Rectangular zones.
- Text labels.
- Markers.
- Price-level labels.
- Session backgrounds.
- Historical object extension.
- Object visibility controls.

18.3 Initial Visual Styles

Object| Default Colour
Bullish BOS| Green
Bearish BOS| Red
Bullish CHoCH| Cyan
Bearish CHoCH| Orange
Bullish FVG| Light Green
Bearish FVG| Light Red
Bullish Order Block| Green
Bearish Order Block| Red
Supply Zone| Red
Demand Zone| Green
Support| Green
Resistance| Red
BSL| Blue
SSL| Orange
Equal Highs| Purple
Equal Lows| Purple

All colours must be defined in a centralised visual theme configuration.

These are initial defaults, not permanent restrictions.

18.4 Renderer Integration

The renderer must integrate with TradingView Lightweight Charts.

It should use supported primitives, series markers, price lines and other suitable chart overlays.

The renderer must not assume that every drawing object can be represented using built-in Lightweight Charts functionality.

Custom rendering primitives must be implemented where necessary.

18.5 Object Interaction

Where supported, users should be able to:

- Toggle object visibility.
- Inspect detection information.
- Identify creation timestamps.
- Identify associated timeframes.
- View object status.

Automatically detected objects must remain separate from manually created Drawing Engine objects.

---

19. HISTORICAL REPLAY AND NON-REPAINTING

19.1 Purpose

Ensure that price-action detections remain consistent between historical chart analysis and real-time chart operation.

19.2 Requirements

- Use only information available at the relevant historical time.
- Do not confirm swings before the required right-side candles complete.
- Do not generate BOS or CHoCH before the breakout candle closes.
- Do not use future candles to validate historical Order Blocks.
- Do not use future candles to confirm historical FVGs.
- Distinguish developing and confirmed objects.
- Preserve event timestamps.
- Reproduce the same confirmed detections during historical replay.

19.3 Recalculation

When historical source candles are corrected, the engine must invalidate affected calculations and recalculate the relevant historical range.

Any changed historical detections must be traceable to the underlying source-data correction.

---

20. PERFORMANCE REQUIREMENTS

The engine must:

1. Support incremental candle processing.
2. Avoid recalculating the entire historical dataset unnecessarily.
3. Maintain efficient detection indexes.
4. Avoid duplicate event generation.
5. Limit unnecessary chart rendering.
6. Process independent detection modules separately.
7. Support multiple active detection modules.
8. Handle symbol and timeframe changes safely.

Historical processing should be separated from real-time processing where practical.

Heavy historical calculations should not block chart interactions.

---

21. CONFIGURATION ARCHITECTURE

Although user customisation is not part of the first implementation, the architecture must support it.

21.1 Initial Implementation

Detection parameters must be centralised.

Examples:

- Swing confirmation count.
- Liquidity tolerance.
- FVG mitigation threshold.
- Order Block boundary method.
- Session schedules.
- Pattern recognition thresholds.

These values must not be scattered across individual algorithms.

21.2 Future Configuration Support

The architecture must support:

- User-adjustable parameters.
- Configuration profiles.
- Preset methodologies.
- Custom detection rules.
- Import and export.
- Configuration validation.
- Versioning.

21.3 Separation Requirement

Detection algorithms must consume configuration values rather than depend directly on user-interface controls.

---

22. INTEGRATION REQUIREMENTS

22.1 Chart Engine

The Price Action Engine must receive:

- OHLCV data.
- Symbol changes.
- Timeframe changes.
- Historical data updates.
- Real-time candle updates.
- Chart timezone information.

22.2 Drawing Engine

The Price Action Renderer must coexist with the Drawing Engine.

Automatically detected objects must not be stored as manually created drawings.

Users may eventually convert selected detected objects into editable drawings.

22.3 Indicator Engine

The Price Action Engine must operate independently of technical indicators.

Optional future integrations may include:

- Volume.
- VWAP.
- Moving Averages.
- ATR.
- Other technical indicators.

22.4 Backtesting Engine

The engine must expose historical price-action events through a structured interface.

The Backtesting Engine must be able to retrieve:

- BOS events.
- CHoCH events.
- Liquidity sweeps.
- FVGs.
- Order Blocks.
- Support and Resistance.
- Candlestick patterns.
- Session events.

Every event must retain its original detection and confirmation timestamps.

---

23. ERROR HANDLING

The engine must safely handle:

- Insufficient historical candles.
- Missing candle data.
- Duplicate candle data.
- Invalid OHLC values.
- Unsupported timeframes.
- Invalid timestamps.
- Incomplete candles.
- Instrument precision differences.
- Market session gaps.
- Historical data corrections.

Detection failures must not crash the Chart Engine.

---

24. TESTING REQUIREMENTS

24.1 Unit Testing

Each detection algorithm must have independent unit tests.

24.2 Market Structure Tests

Test:

- Valid swing highs.
- Valid swing lows.
- Higher highs.
- Higher lows.
- Lower highs.
- Lower lows.
- Equal highs.
- Equal lows.
- Incomplete swing formations.
- Adjacent equal extremes.

24.3 BOS and CHoCH Tests

Test:

- Bullish BOS.
- Bearish BOS.
- Bullish CHoCH.
- Bearish CHoCH.
- Wick-only penetration.
- Candle-close breakout.
- Repeated breakout attempts.
- Breakout without established structure.

24.4 Liquidity Tests

Test:

- Equal-high formation.
- Equal-low formation.
- Buy-side liquidity.
- Sell-side liquidity.
- Bullish liquidity sweep.
- Bearish liquidity sweep.
- Liquidity level revisitation.
- Duplicate sweep prevention.

24.5 FVG Tests

Test:

- Bullish FVG.
- Bearish FVG.
- No-gap formation.
- Partial mitigation.
- Full mitigation.
- Historical persistence.

24.6 Order Block Tests

Test:

- Bullish Order Block.
- Bearish Order Block.
- Missing qualifying displacement.
- Missing structural break.
- Zone mitigation.
- Zone invalidation.

24.7 Historical Replay Tests

The same historical dataset processed sequentially and in a completed historical batch must produce equivalent confirmed events.

The sequential replay must not access future candles.

24.8 Integration Tests

Test:

- Chart Engine integration.
- Drawing Engine coexistence.
- Symbol switching.
- Timeframe switching.
- Historical data extension.
- Real-time candle updates.
- Renderer object updates.

---

25. ACCEPTANCE CRITERIA

The initial Price Action Engine will be considered complete when:

1. It correctly processes validated OHLCV data.
2. It detects confirmed swing highs and lows.
3. It classifies market structure.
4. It detects bullish and bearish BOS.
5. It detects bullish and bearish CHoCH.
6. It identifies equal highs and equal lows.
7. It detects bullish and bearish liquidity sweeps.
8. It detects bullish and bearish FVGs.
9. It tracks FVG mitigation.
10. It detects qualifying Order Blocks.
11. It identifies supply and demand zones.
12. It identifies support and resistance.
13. It calculates previous-period levels.
14. It calculates trading session levels.
15. It identifies supported candlestick patterns.
16. It provides structured detection objects.
17. It renders detected objects on Lightweight Charts.
18. It supports historical replay.
19. It prevents lookahead bias.
20. It preserves confirmed historical events.
21. It supports incremental processing.
22. It is architecturally prepared for future user configuration.

---

26. OUT OF SCOPE FOR VERSION 1.0

The following features are reserved for future releases:

- User-adjustable detection parameters.
- Custom configuration profiles.
- ICT and SMC presets.
- Custom strategy builder.
- User-defined detection algorithms.
- Inverted Fair Value Gap detection.
- Advanced breaker and mitigation block detection.
- Automated trade entry and exit signals.
- Automated strategy execution.
- Advanced price-action confluence scoring.
- AI-based market interpretation.
- Machine-learning pattern recognition.

---

27. FINAL IMPLEMENTATION PRINCIPLES

The development team must follow these principles:

1. Build each detection module independently.
2. Use deterministic detection rules.
3. Centralise all initial parameters.
4. Separate detection from rendering.
5. Preserve historical detection events.
6. Avoid lookahead bias.
7. Prevent confirmed-event repainting.
8. Support incremental processing.
9. Use consistent object data structures.
10. Maintain compatibility with Lightweight Charts.
11. Write unit tests before integrating modules.
12. Design for future configuration without implementing unnecessary complexity prematurely.

END OF DOCUMENT