# BACKTRACE — TRADING JOURNAL ENGINE
## Software Requirements Specification (SRS)

**Project:** Backtrace Trading Platform (SAYSTICKS)
**Module:** Trading Journal Engine
**Version:** 1.0
**Status:** Built — how it works and what is left: backend repo `docs/JOURNAL.md`. App: `/journal` (src/components/journal).
**Backend:** Django + Django REST Framework
**Frontend:** Next.js + TypeScript + React
**Database:** PostgreSQL
**Media Storage:** Configurable object storage

---

# 1. INTRODUCTION

## 1.1 Purpose

The Trading Journal Engine is responsible for helping traders document, organize, analyse and improve their trading performance.

It should serve as a centralized trading record system where users can manually enter trades, import trades from backtesting sessions and eventually synchronize trades from connected trading accounts.

Unlike the Backtesting Engine, the Trading Journal Engine is not responsible for executing trades or replaying historical market data.

Its primary responsibility is recording what happened, why it happened, how the trader felt, what mistakes were made and what can be learned from each trade.

The engine should provide detailed analytics to help traders identify behavioural patterns, strategy weaknesses, strengths and recurring mistakes.

## 1.2 Core Objectives

Users should be able to:

1. Create trading journal entries.
2. Manually record trades.
3. Record profitable and losing trades.
4. Import backtesting trades.
5. Eventually import live trading records.
6. Record entries and exits.
7. Record position size and risk.
8. Record stop-loss and take-profit.
9. Calculate profit/loss automatically.
10. Record trading strategies and setups.
11. Attach screenshots.
12. Add detailed notes.
13. Record emotions.
14. Record trading mistakes.
15. Record lessons learned.
16. Rate trade execution.
17. Maintain daily trading journals.
18. Review trading sessions.
19. Analyse performance.
20. Identify recurring psychological and technical mistakes.
21. Generate reports.
22. Export journal data.

---

# 2. JOURNAL DASHBOARD

The journal dashboard should provide an overview of the trader's performance and trading behaviour.

## 2.1 Dashboard Metrics

Display: total trades; total winning trades; total losing trades; win rate; net profit/loss; gross profit; gross loss; profit factor; average risk-to-reward ratio; average R-multiple; maximum drawdown; average winning trade; average losing trade; largest winning trade; largest losing trade; total trading costs; average holding duration.

Users should be able to filter dashboard statistics by: date range; instrument; strategy; setup; trade direction; trade source; trading session; account.

## 2.2 Performance Visualizations

The engine should support: equity curve; balance curve; daily P/L chart; monthly P/L chart; win/loss distribution; performance by instrument; performance by strategy; performance by setup; performance by trading session; R-multiple distribution; drawdown chart; trading calendar.

## 2.3 Trading Calendar

Provide a calendar displaying trading activity.

Each trading day should indicate: daily profit/loss; number of trades; winning trades; losing trades; daily win rate.

Users should be able to click a date to view all trades and notes recorded on that day.

The calendar should distinguish between days with no trading activity and days with zero net profit.

---

# 3. TRADE MANAGEMENT

## 3.1 Creating a Trade

Users must be able to manually create a trading journal entry.

The trade creation process should collect the following information.

### A. Basic Information

Instrument; asset class; trade direction (LONG / SHORT); trade source (MANUAL / BACKTEST / LIVE / IMPORTED); account; trading strategy; setup category; trading session; trade date; trade status.

### B. Entry Information

Entry date; entry time; entry price; entry quantity; position size; number of entries; entry reason; entry confirmation; entry screenshot.

### C. Exit Information

Exit date; exit time; exit price; exit quantity; exit reason; exit screenshot; exit notes.

### D. Risk Management

Initial stop-loss; initial take-profit; risk percentage; risk amount; planned risk-to-reward ratio; actual risk-to-reward ratio; maximum favourable excursion (MFE); maximum adverse excursion (MAE).

### E. Financial Information

Gross profit/loss; commission; spread cost; swap or overnight fees; other costs; net profit/loss; R-multiple.

The user should be able to enter either the financial result directly or the execution details required to calculate it.

The system must clearly identify manually supplied P/L and system-calculated P/L.

## 3.2 Trade Status

Supported statuses: PLANNED, OPEN, CLOSED, CANCELLED.

A user should be able to create an open trade and update it when the position is eventually closed.

## 3.3 Multiple Entries and Exits

The journal must support trades containing multiple entries and partial exits.

For example: a trader enters a position in three separate executions and closes it in two separate executions.

The system must preserve each execution while calculating the overall position's weighted average entry price, average exit price and realized P/L.

Do not assume one trade always has exactly one entry and one exit.

## 3.4 Trade Editing

Users should be able to: edit trade information; add executions; modify trade notes; update screenshots; change strategy; update trade classification; correct manually entered P/L; add additional reviews.

Important changes should be recorded in an audit history.

---

# 4. PROFIT AND LOSS CALCULATION ENGINE

## 4.1 Calculation Requirements

The engine should calculate: gross P/L; net P/L; total costs; percentage return; R-multiple; average entry price; average exit price; position holding duration.

Calculations must support different asset classes.

The system must use instrument-specific contract specifications and appropriate calculation rules.

## 4.2 Manual P/L Entry

Some traders may not want to provide every execution detail.

Therefore, users should have an option to manually enter: profit; loss; net P/L; currency.

The system must distinguish manually entered results from calculated results.

## 4.3 R-Multiple

The system should calculate trade performance using R-multiple.

Formula: R-multiple = Net P/L ÷ Initial Monetary Risk

Examples: +2R means the trade gained twice the initial risk. -1R means the trade lost the initial risk. +0.5R means the trade gained half the initial risk.

If initial monetary risk is unavailable, the system should not invent an R-multiple.

## 4.4 Currency Support

The journal should support multiple account currencies.

When displaying consolidated results, the engine must use an appropriate historical or configured exchange rate and identify converted results.

Do not simply add profits denominated in different currencies.

---

# 5. TRADE SCREENSHOTS AND MEDIA MANAGEMENT

## 5.1 Screenshot Upload

Users should be able to attach multiple screenshots to every trade.

Supported screenshots should include: before entry; entry confirmation; during trade; exit; post-trade analysis; general chart observations.

Users should also be able to upload screenshots from their devices.

## 5.2 Screenshot Information

Each screenshot should contain: image file; trade reference; screenshot category; instrument; timeframe; timestamp; description; upload date.

## 5.3 Screenshot Gallery

Provide a gallery for each trade.

Requirements: view screenshots; expand screenshots; delete screenshots; add descriptions; organize screenshots by stage; compare before-entry and after-exit screenshots.

The screenshot viewer should preserve image quality.

## 5.4 Image Storage

Use object storage for image files.

PostgreSQL should store file references and metadata rather than the actual image binaries.

The storage implementation should support local development storage and production object storage.

---

# 6. NOTES AND TRADE DOCUMENTATION

## 6.1 Trade Notes

Every trade must have a notes section.

Users should be able to write: why they entered; what they observed; what confirmed the trade; what happened during the trade; why they exited; what they learned; what they would change next time.

## 6.2 Rich Text Support

The notes editor should support: headings; bold and italic text; bullet points; numbered lists; links; structured sections.

Notes should autosave.

## 6.3 Note Categories

Suggested categories: pre-trade analysis; entry rationale; market observation; trade management; exit rationale; post-trade review; lessons learned; general notes.

Users should be able to create custom categories.

## 6.4 General Trading Notes

Apart from individual trades, users should be able to create general trading notes.

These can be used for: daily market analysis; weekly trading reviews; strategy research; market structure observations; important economic events; trading lessons.

Notes should be searchable and optionally linked to instruments, strategies or trades.

---

# 7. TRADING PSYCHOLOGY AND EMOTION TRACKING

This is one of the most important components of the journal.

The system should help traders identify how emotions influence their trading decisions.

## 7.1 Emotion Recording

Users should be able to record emotions at three stages: before entering a trade; during an open trade; after closing a trade.

Suggested emotions: confidence; fear; anxiety; greed; frustration; impatience; excitement; hesitation; revenge; overconfidence; calmness; uncertainty; discipline.

Users should be able to select multiple emotions.

## 7.2 Emotion Intensity

Each emotion should support an intensity scale: 1 = Very Low, 2 = Low, 3 = Moderate, 4 = High, 5 = Very High.

## 7.3 Emotion Description

Users should be able to explain: why they felt that emotion; what triggered it; how it influenced their decision; whether they managed it successfully.

## 7.4 Psychological Analytics

The system should analyse: most frequently recorded emotions; emotions associated with losing trades; emotions associated with winning trades; performance during revenge trading; performance during overconfidence; performance during fear; performance during impatience.

The system should not claim that an emotion caused a loss simply because it was recorded alongside the trade.

It should present associations and observed patterns.

---

# 8. TRADING MISTAKES AND RULE VIOLATIONS

## 8.1 Mistake Categories

The system should provide default mistake categories.

- **Entry mistakes**: early entry; late entry; poor entry location; no confirmation; chasing price; entering against market structure.
- **Risk management mistakes**: overleveraging; excessive risk; incorrect position sizing; moving stop-loss; removing stop-loss; poor risk-to-reward ratio.
- **Trade management mistakes**: premature exit; late exit; closing winners too early; holding losers too long; unnecessary partial closure; interfering with a valid setup.
- **Psychological mistakes**: revenge trading; fear of missing out; fear-based exit; greed; impatience; overconfidence; emotional trading.
- **Strategy mistakes**: trading outside strategy rules; ignoring higher timeframe bias; ignoring confirmation; trading during prohibited sessions; taking low-quality setups; trading without a defined plan.

## 8.2 Mistake Recording

Each mistake should have: mistake category; description; severity; trade reference; timestamp; optional screenshot; lesson learned.

Severity levels: Minor, Moderate, Major, Critical.

## 8.3 Custom Mistakes

Users should be able to create their own mistake categories.

The system should allow multiple mistakes to be associated with one trade.

## 8.4 Mistake Analytics

The engine should calculate: most frequent mistakes; mistakes associated with the highest financial losses; mistakes associated with rule violations; mistake frequency over time; performance when a particular mistake is recorded.

The purpose is to help traders identify recurring problems.

---

# 9. TRADE QUALITY AND EXECUTION RATING

Users should be able to rate trades independently of their financial outcome.

## 9.1 Rating System

Suggested rating: 1–5 stars.

The system should allow traders to assess: setup quality; entry execution; risk management; trade management; exit execution; strategy adherence.

## 9.2 Overall Execution Rating

The engine may calculate an overall execution score based on the user's ratings.

Users should also be able to provide an overall manual rating.

The rating should never be derived solely from profit or loss.

A profitable trade with poor execution should remain identifiable as a poorly executed trade.

---

# 10. STRATEGY AND SETUP MANAGEMENT

## 10.1 Strategy Management

Users should be able to create and manage trading strategies.

Each strategy should contain: name; description; entry rules; exit rules; risk rules; supported instruments; preferred timeframes; trading sessions; strategy documentation; associated setups.

## 10.2 Setup Classification

Users should be able to classify trades by setup.

Example setup categories: breakout; break and retest; liquidity sweep; order block; fair value gap; support and resistance; trend continuation; reversal; range trading; custom setup.

These should be configurable rather than permanently hard-coded.

## 10.3 Strategy Performance

The journal should provide performance statistics for each strategy.

Metrics: total trades; win rate; net P/L; profit factor; average R-multiple; maximum drawdown; average execution rating; most common mistakes; performance by instrument; performance by trading session.

Users should be able to compare strategies.

---

# 11. TRADING SESSION AND DAILY JOURNAL

## 11.1 Daily Journal

Users should be able to create a daily trading journal.

A daily journal should contain: trading date; market outlook; pre-market analysis; trading objectives; planned instruments; planned setups; maximum daily risk; daily trading rules; general observations; end-of-day review.

## 11.2 Trading Session

Users should be able to group trades under a trading session.

Suggested sessions: Asian; London; New York; London/New York overlap; custom.

Each trading session should contain: session name; date; start time; end time; market conditions; session notes; associated trades; session performance.

A trading session in the journal is a grouping of trading activity. It is distinct from a Backtesting Engine replay session.

## 11.3 Daily Review

At the end of a trading day, users should be able to answer:

- Did I follow my trading plan?
- Did I respect my risk limits?
- What did I do well?
- What mistakes did I make?
- What emotions affected me?
- What did I learn?
- What should I improve tomorrow?

---

# 12. PERFORMANCE ANALYTICS ENGINE

The Trading Journal Engine should provide advanced analytics based on recorded trades.

- **12.1 General performance**: total trades; winning trades; losing trades; breakeven trades; win rate; loss rate; net profit; gross profit; gross loss; profit factor; average win; average loss; largest win; largest loss; average R-multiple; maximum drawdown; expected value per trade; average holding duration; consecutive wins; consecutive losses.
- **12.2 Performance by instrument**: for each instrument — total trades; win rate; net P/L; profit factor; average R-multiple; maximum drawdown.
- **12.3 Performance by trading session**: compare Asian, London, New York, London/New York overlap. Identify differences in profitability and execution quality.
- **12.4 Performance by day**: Monday through Sunday.
- **12.5 Performance by timeframe.**
- **12.6 Performance by strategy**: identify the most and least successful strategies.
- **12.7 Psychological performance**: according to recorded emotions and mistakes.
- **12.8 Risk management analytics**: average risk percentage; largest risk percentage; risk consistency; actual versus planned risk; risk violations; average planned versus realized R-multiple.

All analytics should respect the selected date range and filters.

---

# 13. TRADE IMPORT AND INTEGRATION

## 13.1 Backtesting Integration

The journal must accept trades originating from the Backtesting Engine.

Each imported trade should preserve: original backtesting trade ID; backtesting session ID; instrument; direction; entry and exit details; position size; profit/loss; executions; screenshots; notes; emotions; mistakes; reviews.

The journal should identify these trades as BACKTEST.

## 13.2 Manual Trades

Users should be able to create trades without using the Backtesting Engine. These trades should be identified as MANUAL.

## 13.3 Live Trading Integration

The architecture should allow future integration with: MetaTrader 5; broker APIs; other supported trading platforms.

Imported trades should be identified as LIVE or IMPORTED as appropriate.

The system must preserve the original source and external trade identifiers.

## 13.4 Duplicate Prevention

The same trade must not be imported repeatedly.

Use a combination of source type, external trade ID and source account identifiers to detect duplicates.

---

# 14. REPORTS AND EXPORTS

Users should be able to generate reports for selected periods.

Supported reports: daily; weekly; monthly; annual; strategy performance; instrument performance; psychological performance; mistake analysis; risk management.

Export formats: CSV, Excel, PDF.

Reports should include selected filters, calculation definitions and relevant charts where applicable.

---

# 15. SEARCH AND FILTERING

Users should be able to search their journal using: instrument; trade ID; strategy; setup; trade direction; profit/loss; date; trading session; emotion; mistake; execution rating; trade source.

Provide pagination and sorting.

---

# 16. DATA MODELS

The following models are conceptual and should be adapted to existing Backtrace database conventions.

- **16.1 JournalTrade**: id (UUID), user, account, source_type (MANUAL / BACKTEST / LIVE / IMPORTED), source_reference, external_trade_id, instrument, direction, status, strategy, setup, entry_timestamp, exit_timestamp, average_entry_price, average_exit_price, quantity, initial_stop_loss, take_profit, initial_risk_amount, gross_pnl, total_costs, net_pnl, pnl_currency, r_multiple, execution_rating, is_manually_recorded_pnl, created_at, updated_at. For trades imported from backtesting, source_reference should identify the originating BacktestTrade.
- **16.2 JournalExecution**: id (UUID), trade, execution_type (ENTRY / EXIT), price, quantity, commission, fees, timestamp, notes.
- **16.3 JournalScreenshot**: id (UUID), trade, image_file, category, instrument, timeframe, chart_timestamp, description, created_at.
- **16.4 JournalNote**: id (UUID), user, trade (nullable), daily_journal (nullable), title, content, category, created_at, updated_at.
- **16.5 JournalEmotion**: id (UUID), trade, emotion, phase (BEFORE / DURING / AFTER), intensity, description, created_at.
- **16.6 JournalMistake**: id (UUID), trade, category, severity, description, lesson_learned, created_at.
- **16.7 JournalTradeReview**: id (UUID), trade, setup_rating, entry_rating, risk_management_rating, trade_management_rating, exit_rating, overall_rating, followed_plan, what_went_well, what_went_wrong, improvements, lessons_learned, created_at, updated_at.
- **16.8 TradingStrategy**: id (UUID), user, name, description, entry_rules, exit_rules, risk_rules, preferred_timeframes, supported_instruments, is_active, created_at, updated_at.
- **16.9 TradingSetup**: id (UUID), user, strategy (nullable), name, description, category, created_at.
- **16.10 TradingAccount**: id (UUID), user, name, account_type, broker_name, currency, initial_balance, created_at. Account types: BACKTEST, DEMO, LIVE, MANUAL.
- **16.11 DailyTradingJournal**: id (UUID), user, date, market_outlook, pre_market_analysis, trading_objectives, planned_instruments, planned_setups, maximum_daily_risk, end_of_day_review, lessons_learned, created_at, updated_at.
- **16.12 TradingSession**: id (UUID), user, date, name, session_type, start_time, end_time, market_conditions, notes, created_at.
- **16.13 TradingSessionTrade**: id (UUID), trading_session, trade.
- **16.14 MistakeCategory**: id (UUID), user (nullable for system defaults), name, description, is_default, created_at.
- **16.15 EmotionCategory**: id (UUID), user (nullable for system defaults), name, description, is_default, created_at.

---

# 17. API REQUIREMENTS

All APIs should be versioned under `/api/v1/journal/` (the project's convention is `/api/journal/`).

- **Trades**: POST `/trades/` create manual trade; GET `/trades/` list; GET `/trades/{id}/` retrieve; PATCH `/trades/{id}/` update; DELETE `/trades/{id}/` delete; POST `/trades/{id}/close/` close an open trade; GET `/trades/{id}/executions/`; POST `/trades/{id}/executions/` add execution.
- **Screenshots**: POST `/trades/{id}/screenshots/`; GET `/trades/{id}/screenshots/`; DELETE `/screenshots/{id}/`.
- **Notes**: POST `/trades/{id}/notes/`; GET `/trades/{id}/notes/`; PATCH `/notes/{id}/`; DELETE `/notes/{id}/`; GET `/notes/`; POST `/notes/`.
- **Psychology**: POST `/trades/{id}/emotions/`; GET `/trades/{id}/emotions/`; POST `/trades/{id}/mistakes/`; GET `/trades/{id}/mistakes/`.
- **Reviews**: POST `/trades/{id}/review/`; GET `/trades/{id}/review/`; PATCH `/trades/{id}/review/`.
- **Strategies and Setups**: GET `/strategies/`; POST `/strategies/`; PATCH `/strategies/{id}/`; DELETE `/strategies/{id}/`; GET `/setups/`; POST `/setups/`; PATCH `/setups/{id}/`; DELETE `/setups/{id}/`.
- **Daily Journals**: GET `/daily/`; POST `/daily/`; GET `/daily/{id}/`; PATCH `/daily/{id}/`.
- **Trading Sessions**: GET `/sessions/`; POST `/sessions/`; GET `/sessions/{id}/`; PATCH `/sessions/{id}/`; POST `/sessions/{id}/trades/`.
- **Analytics**: GET `/analytics/overview/`, `/analytics/equity-curve/`, `/analytics/drawdown/`, `/analytics/instruments/`, `/analytics/strategies/`, `/analytics/setups/`, `/analytics/sessions/`, `/analytics/emotions/`, `/analytics/mistakes/`, `/analytics/risk/`, `/analytics/calendar/`.
- **Imports**: POST `/imports/backtesting/`; POST `/imports/live/`; GET `/imports/history/`.
- **Reports**: POST `/reports/generate/`; GET `/reports/`; GET `/reports/{id}/`; GET `/reports/{id}/download/`.

---

# 18. VALIDATION AND BUSINESS RULES

1. A user must only access their own journal records.
2. Every trade must belong to an authorized user.
3. Trade source must be explicitly identified.
4. A trade imported from backtesting must preserve its source reference.
5. Duplicate imports must be prevented.
6. A trade cannot be marked CLOSED without an appropriate exit or manually supplied final result.
7. Partial exits must not exceed the remaining position quantity.
8. P/L calculations must respect instrument specifications.
9. Manually entered P/L must be distinguishable from calculated P/L.
10. R-multiple must not be calculated when initial monetary risk is unavailable.
11. Different currencies must not be combined without conversion.
12. Screenshots must be linked to authorized trades.
13. Users must be able to attach multiple notes and emotions to a trade.
14. Multiple mistakes may be recorded against a single trade.
15. Deleting a trade must not silently delete independently reusable strategy information.
16. All important modifications should be auditable.
17. Analytics must respect user-selected filters.
18. Trades from backtesting must remain identifiable as simulated trades.
19. Imported source data should be preserved when users edit their journal documentation.

---

# 19. SECURITY AND PERFORMANCE

- Authentication on all private endpoints.
- Object-level authorization.
- Secure media uploads.
- File type and file size validation.
- Private screenshot storage.
- Signed media URLs.
- Database indexes on user, date, instrument, strategy and source.
- Pagination on trade history.
- Efficient aggregation queries.
- Caching for frequently accessed analytics.
- Background processing for large reports.
- Transactional updates for trade executions.
- Audit logging for important modifications.

---

# 20. ACCEPTANCE CRITERIA

The Trading Journal Engine is considered functional when:

1. Users can create manual trades.
2. Users can record both winning and losing trades.
3. Users can record open positions and close them later.
4. Users can record multiple entries and exits.
5. P/L can be calculated or entered manually.
6. Users can attach multiple screenshots.
7. Users can write and edit notes.
8. Users can record emotions.
9. Users can record mistakes.
10. Users can rate trade execution.
11. Users can complete trade reviews.
12. Users can create strategies and setups.
13. Users can create daily trading journals.
14. Users can group trades into trading sessions.
15. Users can view their performance dashboard.
16. Users can filter historical trades.
17. Users can analyse performance by strategy and instrument.
18. Users can analyse emotional and behavioural patterns.
19. Users can import completed backtesting trades.
20. Users can generate reports.
21. Users can export their journal.
22. Users can access their journal from different devices without losing records.
