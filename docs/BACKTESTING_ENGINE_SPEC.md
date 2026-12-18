# BACKTRACE — BACKTESTING ENGINE
## Software Requirements Specification (SRS)

**Project:** Backtrace Trading Platform (SAYSTICKS)
**Module:** Backtesting Engine
**Version:** 1.0
**Status:** Built — how it works and what is left: backend repo `docs/BACKTESTING.md`. App: Backtesting tab (src/components/backtesting).
**Backend:** Django + Django REST Framework
**Frontend:** Next.js + TypeScript + React
**Charting Library:** TradingView Lightweight Charts
**Database:** PostgreSQL
**Real-time Communication:** Django Channels / WebSockets where required

Product decisions that differ from this text:
- A session holds several symbols on one clock (not one instrument).
- APIs live under `/api/backtesting/`, the project's convention, not `/api/v1/backtesting/`.
- A position is the trade record (12.5).
- Stepping back in a session is review-only: trading resumes at the latest processed point.

---

# 1. INTRODUCTION

## 1.1 Purpose

The Backtesting Engine is responsible for allowing traders to test their trading strategies against historical market data without risking real capital.

Users should be able to replay historical market data, analyse price movements, execute simulated trades, manage positions, record trading decisions, capture chart screenshots, add notes and review their performance.

The system should provide an interactive trading environment that closely resembles a real trading terminal while operating entirely on historical market data.

The Backtesting Engine must also integrate with the Backtrace Trading Journal Engine, allowing completed backtesting trades and their associated documentation to be accessed from the central journal.

## 1.2 Core Objectives

The engine must allow users to:

1. Create and manage backtesting sessions.
2. Select instruments and historical date ranges.
3. Replay historical price data.
4. Control replay speed and playback.
5. Execute simulated buy and sell orders.
6. Manage open positions.
7. Set stop-loss and take-profit levels.
8. Manage partial entries and exits.
9. Record trading decisions.
10. Capture chart screenshots.
11. Draw annotations and mark important price levels.
12. Add notes to individual trades.
13. Document trading setups.
14. Record emotions and mistakes.
15. Save sessions and resume them later.
16. Generate performance statistics.
17. Review individual trades and complete sessions.
18. Export backtesting results.
19. Synchronize backtesting trades with the Trading Journal Engine.

---

# 2. BACKTESTING WORKSPACE

## 2.1 Workspace Overview

The backtesting workspace should provide an interactive chart-based environment.

The interface should contain:

- Main historical price chart.
- Instrument selector.
- Timeframe selector.
- Date and time selection.
- Replay controls.
- Playback speed selector.
- Buy and sell execution controls.
- Position management panel.
- Trade history panel.
- Session information panel.
- Account balance and equity display.
- Risk and position sizing information.
- Drawing and annotation tools.
- Screenshot capture functionality.
- Notes and trade documentation panel.
- Session save functionality.

The interface should integrate with the existing Backtrace charting infrastructure instead of creating a completely separate charting implementation.

## 2.2 Instrument Selection

Users should be able to select instruments available through the Backtrace market data engine.

Examples: XAUUSD, EURUSD, GBPUSD, USDJPY, NAS100, US30, BTCUSD, ETHUSD.

Requirements:

- Search instruments by symbol or name.
- Select available timeframes.
- Display instrument information.
- Load available historical data.
- Display the selected instrument and timeframe throughout the session.
- Support multiple asset classes.

The engine must not hard-code supported instruments. It should use the existing instrument registry and market data provider architecture.

## 2.3 Historical Date Selection

Users should be able to specify:

- Starting date.
- Starting time.
- Ending date.
- Ending time.
- Instrument.
- Timeframe.

The system should validate historical data availability before creating a session.

Users must not be able to replay beyond the available historical data.

The selected replay starting point must be treated as the initial visible market state. Future candles must remain hidden until the replay engine advances.

This is essential to prevent look-ahead bias.

---

# 3. HISTORICAL MARKET REPLAY ENGINE

## 3.1 Replay Functionality

The replay engine is responsible for presenting historical price data progressively.

The user should experience the market as if it were unfolding in real time.

Requirements:

- Start replay.
- Pause replay.
- Resume replay.
- Stop replay.
- Advance by one candle.
- Advance by multiple candles.
- Move backwards where supported.
- Jump to a specific historical timestamp.
- Change playback speed.
- Switch chart timeframes.
- Preserve the current replay timestamp when appropriate.

## 3.2 Playback Speed

The engine should support configurable playback speeds.

Suggested options: 0.25x, 0.5x, 1x, 2x, 3x, 5x, 10x, 20x, 50x.

Playback speed must be configurable independently of the actual market data timestamps.

## 3.3 Replay State Management

The replay engine must maintain the following information:

- Current instrument.
- Current timeframe.
- Replay starting timestamp.
- Current replay timestamp.
- Replay ending timestamp.
- Current playback speed.
- Playback status.
- Last visible candle.
- Current chart viewport.
- Current account balance.
- Open positions.
- Pending orders.
- Existing drawings and annotations.

Replay state must be persistently saved.

If a user closes the browser, refreshes the page or loses connectivity, they should be able to resume the session from the last saved state.

## 3.4 Historical Data Integrity

The replay engine must consume historical data from the existing Backtrace Market Data Engine.

It must not independently implement another market data provider.

Requirements:

- Use normalized OHLCV data.
- Respect the selected timeframe.
- Maintain chronological candle ordering.
- Handle missing candles and market gaps.
- Prevent future candles from leaking into the replay environment.
- Support historical data pagination and caching.
- Maintain consistent timestamps and timezone handling.

The system should record the historical dataset version or data source metadata used in a backtesting session where possible.

---

# 4. SIMULATED TRADE EXECUTION ENGINE

## 4.1 Trade Execution

Users should be able to execute simulated trades directly from the backtesting chart.

Supported actions:

- Buy / Long.
- Sell / Short.
- Close position.
- Close partial position.
- Modify stop-loss.
- Modify take-profit.
- Cancel pending order.

Trade execution must use the current replay market state, never future prices.

## 4.2 Order Types

The initial engine should support:

1. Market orders.
2. Buy Limit.
3. Sell Limit.
4. Buy Stop.
5. Sell Stop.

Market orders should execute using the configured execution model.

Pending orders should be activated only when their triggering conditions are met during replay.

## 4.3 Trade Parameters

When opening a trade, users should be able to configure:

- Instrument.
- Direction.
- Order type.
- Entry price.
- Position size.
- Lot size or quantity.
- Stop-loss.
- Take-profit.
- Risk percentage.
- Risk amount.
- Trade comment.
- Setup classification.

The system should calculate:

- Potential risk.
- Potential reward.
- Risk-to-reward ratio.
- Position value.
- Required margin, where applicable.
- Estimated transaction costs.

## 4.4 Execution Model

The execution engine should support configurable simulation settings.

Settings should include:

- Spread.
- Commission.
- Slippage.
- Swap or overnight fees where applicable.
- Contract specifications.
- Minimum position size.
- Position size increments.
- Tick size.
- Tick value.

These values must come from instrument specifications or user-configurable simulation settings.

The system must clearly distinguish simulated fills from actual exchange or broker executions.

## 4.5 Position Management

Users must be able to manage open positions throughout replay.

Requirements:

- View open positions.
- View entry price.
- View current simulated price.
- View unrealized P/L.
- View stop-loss and take-profit.
- Modify stop-loss.
- Modify take-profit.
- Close entire position.
- Close a percentage or specified quantity.
- Add to an existing position.
- View position history.

Partial exits must create individual execution records while preserving the original position relationship.

The engine must correctly calculate realized and unrealized P/L.

## 4.6 Multiple Positions

Users should be able to:

- Open multiple positions.
- Hold positions on different instruments where supported.
- Open multiple positions on the same instrument.
- Manage positions independently.
- View combined exposure.
- View total open risk.

Position accounting must support hedging and multiple entries rather than assuming only one position per instrument.

---

# 5. BACKTESTING ACCOUNT AND PERFORMANCE TRACKING

## 5.1 Virtual Account Configuration

When creating a session, users should be able to configure:

- Initial capital.
- Account currency.
- Risk percentage.
- Leverage.
- Spread model.
- Commission model.
- Slippage model.

Suggested default starting balance: $10,000.

Users must be able to customize these values.

## 5.2 Account Metrics

The engine should calculate:

- Initial balance.
- Current balance.
- Equity.
- Realized profit/loss.
- Unrealized profit/loss.
- Total trading costs.
- Total trades.
- Winning trades.
- Losing trades.
- Win rate.
- Average risk-to-reward ratio.
- Profit factor.
- Net profit.
- Maximum drawdown.
- Maximum consecutive wins.
- Maximum consecutive losses.
- Average win.
- Average loss.
- Largest winning trade.
- Largest losing trade.

All calculations must be based on the actual simulated execution records.

## 5.3 Equity and Balance Curves

The system should generate:

- Account balance curve.
- Equity curve.
- Drawdown curve.
- Cumulative profit/loss.

These statistics should be available at both session and portfolio level.

---

# 6. BACKTESTING SESSION MANAGEMENT

## 6.1 Session Creation

Users must be able to create multiple backtesting sessions.

Each session should contain:

- Session name.
- Description.
- Instrument.
- Timeframe.
- Historical start date.
- Historical end date.
- Initial capital.
- Account configuration.
- Trading strategy.
- Session status.
- Creation timestamp.

Example: Session name "XAUUSD London Session Strategy Test"; instrument XAUUSD; timeframe 5 minutes; historical period January 2025 – March 2025; strategy London Session Breakout; initial capital $10,000.

## 6.2 Session Status

Supported statuses: Draft, In Progress, Paused, Completed, Archived.

## 6.3 Session Persistence

The engine must automatically save important state changes.

Examples:

- Opening a trade.
- Closing a trade.
- Modifying an order.
- Changing account settings.
- Adding notes.
- Capturing screenshots.
- Changing replay position.
- Changing drawings or annotations.

Use debounced autosaving for frequently changing interface state.

Critical trading events must be persisted immediately and transactionally.

## 6.4 Session Resumption

Users should be able to:

- View all previous sessions.
- Open a session.
- Resume replay.
- Continue trading.
- Review previous trades.
- Review screenshots.
- Review notes.
- View performance statistics.

A completed session should be read-only by default. If users want to make corrections, provide a controlled reopening or revision workflow that preserves the original results.

## 6.5 Session Comparison

Users should be able to compare multiple backtesting sessions.

Comparison metrics: net profit, win rate, profit factor, maximum drawdown, number of trades, average risk-to-reward ratio, average trade duration, total trading costs.

---

# 7. BACKTESTING JOURNALING AND DOCUMENTATION

The Backtesting Engine must include built-in journaling capabilities.

This functionality should operate independently inside the backtesting workspace while integrating with the central Trading Journal Engine.

## 7.1 Trade Notes

Users should be able to attach notes to individual trades.

Notes should support: plain text; rich text or Markdown; headings; bullet points; numbered lists; important observations; trading rationale; entry reasoning; exit reasoning; lessons learned.

Notes must be saved independently and linked to their corresponding trades.

## 7.2 Trade Screenshots

Users must be able to capture chart screenshots during backtesting.

Screenshot functionality should support:

- Capture current chart.
- Capture chart with drawings.
- Capture chart with indicators.
- Capture chart with entry and exit markers.
- Capture before entering a trade.
- Capture during an open position.
- Capture after closing a trade.

Each screenshot should be linked to: backtesting session; trade, if applicable; instrument; timeframe; replay timestamp; screenshot creation time; optional description.

The system should support multiple screenshots per trade.

Screenshots must be stored using the platform's file/media storage architecture, not as large binary objects inside PostgreSQL.

## 7.3 Trade Annotations

Users should be able to annotate their screenshots.

Examples: entry zone; stop-loss zone; take-profit zone; liquidity sweep; break of structure; fair value gap; support and resistance; market structure; session high and low.

Annotations should be stored as structured metadata where possible.

The system should support different annotation types, colours, positions and descriptions.

## 7.4 Trading Setup Documentation

Each trade should allow the user to document: strategy name; setup type; market condition; trading session; higher timeframe bias; lower timeframe confirmation; entry confirmation; confluence factors; reason for entering; reason for exiting.

Users should be able to configure their own strategy and setup labels.

## 7.5 Emotions and Psychology

Users should be able to record their emotional state before, during and after trades.

Suggested emotions: confident, calm, fearful, anxious, greedy, frustrated, impatient, excited, hesitant, revenge trading, overconfident.

Users should be able to select multiple emotions and optionally provide additional explanations.

## 7.6 Mistakes and Rule Violations

The engine should allow users to record mistakes such as: entered too early; entered too late; exited too early; exited too late; moved stop-loss unnecessarily; removed stop-loss; overleveraged; risked more than planned; traded against the strategy; traded without confirmation; revenge traded; overtraded; ignored higher timeframe bias; failed to follow the trading plan.

Users should also be able to create custom mistake categories.

## 7.7 Trade Rating

Users should be able to rate individual trades based on execution quality. Suggested rating: 1–5 stars.

The rating should not depend on whether the trade was profitable. A losing trade can still be a good execution, and a winning trade can still be a poor execution.

## 7.8 Trade Review

Each completed trade should have a review section containing:

- What happened?
- Why did I enter?
- Did I follow my trading plan?
- What did I do correctly?
- What mistakes did I make?
- What could I have done differently?
- What did I learn?
- Would I take this trade again?

---

# 8. BACKTESTING SESSION NOTES

In addition to trade-specific notes, users should be able to document their overall backtesting experience.

Session notes should include: general market observations; strategy observations; market structure observations; important price levels; observations about trading sessions; strategy weaknesses; strategy strengths; general lessons.

Session notes should support timestamps so users can associate observations with specific moments in historical replay.

---

# 9. STRATEGY MANAGEMENT

Users should be able to associate sessions with specific trading strategies.

Requirements: create strategy; edit strategy; delete strategy; add strategy description; define entry rules; define exit rules; define risk management rules; define supported instruments; add setup categories; attach strategy to sessions; view strategy performance.

A strategy should be reusable across multiple sessions.

The system should allow users to determine how consistently they followed their strategy.

---

# 10. TRADE HISTORY AND REVIEW

The session should maintain a complete trade history.

Each trade should show: trade number; instrument; direction; entry timestamp; entry price; exit timestamp; exit price; position size; stop-loss; take-profit; gross P/L; net P/L; R-multiple; holding duration; trade status; strategy; setup; rating.

Users should be able to filter trades by: winning trades; losing trades; instrument; date; direction; strategy; setup; trading session; mistake; emotion.

Clicking a trade should open its complete review, including notes, screenshots and annotations.

---

# 11. INTEGRATION WITH THE TRADING JOURNAL ENGINE

The Backtesting Engine must integrate with the central Trading Journal Engine.

Requirements:

1. Every backtesting trade must have a unique identifier.
2. Completed backtesting trades should be eligible for synchronization.
3. Trade details should be transferred without duplicating the original execution records.
4. Associated screenshots should remain accessible.
5. Trade notes should be accessible from the central journal.
6. Emotional records should be accessible from the central journal.
7. Mistakes and trade reviews should be accessible from the central journal.
8. Users should be able to view the original backtesting session from a journal trade.
9. Updates to shared documentation should remain consistent.
10. Backtesting performance must remain distinguishable from live and manually recorded trades.

The central journal should identify the trade source as BACKTEST.

Backtesting sessions and simulated account balances must remain separate from actual trading account balances.

---

# 12. DATA MODELS

The following are conceptual models. Final implementation should follow existing Backtrace conventions.

- **12.1 BacktestSession**: id (UUID), user, name, description, instrument, timeframe, start_timestamp, end_timestamp, current_timestamp, initial_balance, current_balance, account_currency, risk_percentage, leverage, execution_configuration, strategy, status, replay_speed, replay_status, chart_state (JSON), last_saved_at, created_at, updated_at.
- **12.2 BacktestOrder**: id (UUID), session, instrument, order_type, direction, quantity, requested_price, stop_loss, take_profit, status, placed_at, activated_at, cancelled_at.
- **12.3 BacktestPosition**: id (UUID), session, instrument, direction, status, average_entry_price, original_quantity, remaining_quantity, stop_loss, take_profit, opened_at, closed_at, realized_pnl, unrealized_pnl.
- **12.4 BacktestExecution**: id (UUID), session, order, position, execution_type, direction, price, quantity, commission, spread_cost, slippage_cost, executed_at.
- **12.5 BacktestTrade**: a logical trade record representing the complete trading idea, including entries, partial exits and final closure — id (UUID), session, position, instrument, direction, entry_price, exit_price, quantity, gross_pnl, net_pnl, risk_amount, risk_reward, r_multiple, entry_timestamp, exit_timestamp, status, strategy, setup, journal_entry_reference, created_at, updated_at. A position may contain multiple executions. The trade record should preserve the complete lifecycle.
- **12.6 BacktestScreenshot**: id (UUID), session, trade (nullable), image_file, description, instrument, timeframe, replay_timestamp, chart_state_snapshot, created_at.
- **12.7 BacktestNote**: id (UUID), session, trade (nullable), title, content, note_type, replay_timestamp (nullable), created_at, updated_at.
- **12.8 BacktestAnnotation**: id (UUID), session, trade (nullable), annotation_type, coordinates, style, description, replay_timestamp, created_at.
- **12.9 BacktestTradeReview**: id (UUID), trade, execution_rating, followed_plan, what_went_well, what_went_wrong, improvements, lessons_learned, reviewed_at.
- **12.10 BacktestTradeEmotion**: id (UUID), trade, emotion, phase (BEFORE / DURING / AFTER), intensity, description.
- **12.11 BacktestTradeMistake**: id (UUID), trade, mistake_category, description, severity.
- **12.12 BacktestSessionSnapshot**: id (UUID), session, replay_timestamp, account_state, positions_state, orders_state, chart_state, snapshot_type, created_at. Snapshots should support recovery and session resumption.

---

# 13. API REQUIREMENTS

All APIs should be versioned under `/api/v1/backtesting/` (built under `/api/backtesting/`, see the top).

- **Sessions**: POST `/sessions/` create; GET `/sessions/` list; GET `/sessions/{id}/` retrieve; PATCH `/sessions/{id}/` update; DELETE `/sessions/{id}/` delete; POST `/sessions/{id}/resume/`; POST `/sessions/{id}/pause/`; POST `/sessions/{id}/complete/`; POST `/sessions/{id}/save-state/`.
- **Replay**: POST `/sessions/{id}/replay/start/`; POST `/sessions/{id}/replay/pause/`; POST `/sessions/{id}/replay/advance/`; POST `/sessions/{id}/replay/seek/`; PATCH `/sessions/{id}/replay/settings/`; GET `/sessions/{id}/replay/state/`.
- **Orders and Positions**: POST `/sessions/{id}/orders/`; GET `/sessions/{id}/orders/`; GET `/sessions/{id}/positions/`; POST `/sessions/{id}/positions/{position_id}/close/`; POST `/sessions/{id}/positions/{position_id}/partial-close/`; PATCH `/sessions/{id}/positions/{position_id}/modify/`; GET `/sessions/{id}/trades/`; GET `/trades/{trade_id}/`; GET `/trades/{trade_id}/executions/`.
- **Screenshots and Notes**: POST `/sessions/{id}/screenshots/`; GET `/sessions/{id}/screenshots/`; DELETE `/screenshots/{id}/`; POST `/sessions/{id}/notes/`; GET `/sessions/{id}/notes/`; PATCH `/notes/{id}/`; DELETE `/notes/{id}/`.
- **Annotations and Reviews**: POST `/sessions/{id}/annotations/`; PATCH `/annotations/{id}/`; DELETE `/annotations/{id}/`; POST `/trades/{trade_id}/review/`; GET `/trades/{trade_id}/review/`; POST `/trades/{trade_id}/emotions/`; POST `/trades/{trade_id}/mistakes/`.
- **Statistics**: GET `/sessions/{id}/statistics/`; GET `/sessions/{id}/equity-curve/`; GET `/sessions/{id}/drawdown/`; GET `/sessions/{id}/performance/`; GET `/sessions/{id}/comparison/`.
- **Journal Integration**: POST `/trades/{trade_id}/sync-journal/`; GET `/sessions/{id}/journal-entries/`.

---

# 14. VALIDATION AND BUSINESS RULES

1. Users must only access their own sessions.
2. Trades must belong to the correct session.
3. Positions must not be closed beyond their remaining quantity.
4. Trade execution must not use future market data.
5. Pending orders must follow the configured triggering rules.
6. Account balance must be updated only from realized transactions and applicable costs.
7. Equity must include unrealized P/L.
8. Partial exits must update the remaining position quantity.
9. All monetary calculations must use appropriate decimal precision.
10. All timestamps must be timezone-aware and stored consistently.
11. Session deletion must not silently destroy journal records that have already been synchronized.
12. Screenshots must be validated and associated with authorized resources.
13. Critical execution events must be recorded transactionally.
14. Repeated API requests must not accidentally execute duplicate orders.
15. Completed sessions must preserve their historical results.

---

# 15. SECURITY AND PERFORMANCE

- Apply authentication to every private endpoint.
- Enforce object-level permissions.
- Validate all uploaded files.
- Use private file storage for user screenshots.
- Use signed or authorized media URLs.
- Implement API pagination.
- Cache historical candle data.
- Avoid recalculating all historical trades on every request.
- Use database indexes on user, session, instrument, timestamp and trade status.
- Use background tasks for expensive analytics and exports.
- Use database transactions for order execution and position updates.
- Implement idempotency for critical trading operations.

---

# 16. ACCEPTANCE CRITERIA

The Backtesting Engine is considered functional when:

1. A user can create a backtesting session.
2. The user can load historical chart data.
3. The user can replay historical candles without future-data leakage.
4. The user can pause, resume and control replay speed.
5. The user can execute simulated buy and sell trades.
6. The user can create and manage pending orders.
7. The user can set and modify stop-loss and take-profit.
8. The user can partially close positions.
9. The account balance and equity update correctly.
10. The system saves session state.
11. The user can leave and resume a session.
12. The user can take and save screenshots.
13. The user can annotate charts.
14. The user can add notes to sessions and trades.
15. The user can record emotions and mistakes.
16. The user can review individual trades.
17. The system calculates session performance.
18. The user can compare sessions.
19. Completed trades can synchronize with the Trading Journal Engine.
20. The system preserves the relationship between trades, sessions, screenshots and notes.
