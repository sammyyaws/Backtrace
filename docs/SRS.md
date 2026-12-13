BACKTRACE

Software Requirements Specification (SRS) and Product Development Documentation

Project Name: Backtrace
Document Type: Software Requirements Specification and Product Design Document
Version: 1.0
Status: Proposed – Initial Development Specification
Initial Development Scope: Phase 1 – Charting Foundation; Phase 2 – Technical Analysis and Drawing Engine

---

1. INTRODUCTION

1.1 Project Overview

Backtrace is a free, web-based financial charting and technical analysis platform designed to provide traders with professional market analysis tools without the restrictive limitations commonly associated with free trading platforms.

The platform aims to provide an accessible alternative to TradingView, allowing users to analyse financial markets, interact with historical price data, create chart annotations, apply technical indicators, and eventually conduct manual backtesting.

Backtrace will initially focus on building a powerful charting engine and an extensible technical analysis system.

The long-term vision is to develop a comprehensive trading analysis platform supporting:

- Financial market charting.
- Technical analysis.
- Unlimited chart drawings.
- Historical market replay.
- Manual and automated backtesting.
- Trading journals.
- Trading performance analytics.
- Custom indicators.
- Market alerts.
- Multi-chart workspaces.

The initial implementation will concentrate on Phase 1 and Phase 2.

1.2 Problem Statement

Many traders depend on commercial charting platforms for technical analysis. However, free subscription tiers may impose restrictions on features such as:

- The number of drawings allowed per chart.
- The number of technical indicators.
- Multiple chart layouts.
- Saved workspaces.
- Historical data access.
- Advanced analysis capabilities.

These limitations can interfere with traders' ability to perform comprehensive technical analysis without subscribing to paid plans.

Backtrace seeks to address this problem by providing a free charting environment with unrestricted essential charting and drawing functionality.

1.3 Project Objectives

The primary objectives are:

1. Develop a professional interactive financial charting platform.
2. Provide unlimited chart drawings without artificial subscription-based restrictions.
3. Support multiple financial instruments and timeframes.
4. Provide comprehensive chart customisation.
5. Develop an extensible technical analysis and indicator engine.
6. Allow users to save and restore their chart workspaces.
7. Provide efficient chart rendering and responsive interactions.
8. Establish a foundation for future market replay and backtesting functionality.
9. Support desktop and mobile devices.
10. Maintain an architecture that can accommodate future platform expansion.

1.4 Target Users

Backtrace will target:

- Forex traders.
- Cryptocurrency traders.
- Stock traders.
- Indices traders.
- Technical analysts.
- Price-action traders.
- Beginners learning technical analysis.
- Traders who manually backtest trading strategies.

1.5 Project Scope

Included in Phase 1

- Charting interface.
- Financial candlestick charts.
- Chart navigation and interactions.
- Symbol search.
- Timeframe selection.
- Multiple chart types.
- Watchlists.
- Chart customisation.
- Workspace management.
- Local and cloud persistence.

Included in Phase 2

- Drawing toolbar.
- Drawing management system.
- Unlimited chart annotations.
- Geometric drawing tools.
- Fibonacci tools.
- Measurement tools.
- Text annotations.
- Technical indicators.
- Price-action analysis tools.
- Drawing persistence.
- Drawing editing and management.

Excluded from Initial Release

The following features will be considered for later development phases:

- Historical market replay.
- Automated strategy backtesting.
- Broker integrations.
- Live trade execution.
- Social trading.
- Community publishing.
- Custom scripting language.
- Automated SMC analysis.
- Advanced financial alerts.

---

2. SYSTEM OVERVIEW

2.1 Proposed Technology Stack

Component| Technology
Frontend| Next.js
Programming Language| TypeScript
UI Styling| Tailwind CSS
Chart Rendering| TradingView Lightweight Charts
Drawing Engine| Custom TypeScript implementation
Backend| Django
API Framework| Django REST Framework
Database| PostgreSQL
Authentication| JWT
Real-time Communication| Django Channels / WebSockets
Background Processing| Celery
Message Broker / Cache| Redis
Deployment| Docker
Version Control| Git and GitHub

The architecture must remain modular so that individual components can be replaced or upgraded without rewriting the entire application.

2.2 System Architecture

The application will follow a frontend-backend architecture.

Frontend

The frontend will be responsible for:

- Rendering the charting interface.
- Handling chart interactions.
- Managing drawing tools.
- Rendering technical indicators.
- Managing chart layouts.
- Handling user input.
- Maintaining responsive interfaces.
- Communicating with backend services.

Backend

The backend will be responsible for:

- User authentication.
- User profile management.
- Saving chart configurations.
- Persisting drawing objects.
- Managing watchlists.
- Managing workspace configurations.
- Providing market data through supported providers.
- Managing user preferences.
- Synchronising user data.

Database

PostgreSQL will store:

- User accounts.
- User preferences.
- Watchlists.
- Workspace configurations.
- Chart configurations.
- Drawing objects.
- Indicator configurations.
- Saved annotations.

Local Storage

The browser's local storage or IndexedDB will support local persistence.

IndexedDB is preferred for larger datasets and offline workspace storage.

The frontend should use a local-first persistence approach so that user interactions do not depend on a successful network request.

---

3. FUNCTIONAL REQUIREMENTS – PHASE 1

Phase 1 establishes the primary charting environment.

3.1 Main Chart Interface

The system shall provide a professional financial charting interface.

The interface shall contain the following components:

1. Top navigation toolbar.
2. Left drawing toolbar.
3. Main chart canvas.
4. Right sidebar.
5. Bottom information panel.

3.1.1 Top Navigation Toolbar

The top toolbar shall provide:

- Symbol search.
- Current symbol display.
- Timeframe selector.
- Chart type selector.
- Indicator access.
- Chart settings.
- Layout management.
- Save workspace functionality.
- Undo and redo controls.
- Fullscreen functionality.

3.1.2 Left Sidebar

The left sidebar shall contain drawing and annotation tools.

During Phase 1, the toolbar may initially contain basic selection controls. Full drawing functionality will be implemented in Phase 2.

3.1.3 Main Chart Canvas

The chart canvas shall:

- Display financial market data.
- Support interactive navigation.
- Render candlestick data.
- Support different chart types.
- Display price and time scales.
- Support chart overlays.
- Allow users to interact with chart elements.

3.1.4 Right Sidebar

The right sidebar shall provide:

- Watchlists.
- Instrument information.
- Market price information.
- Percentage price changes.
- Instrument selection.

The sidebar shall be collapsible.

3.1.5 Bottom Panel

The bottom panel shall provide space for future functionality, including:

- Market replay.
- Trading information.
- Backtesting.
- Trading journal.
- Chart data information.

These future features shall not be fully implemented in Phase 1.

3.2 Chart Rendering Requirements

The system shall support the following chart types:

1. Japanese candlestick chart.
2. OHLC bar chart.
3. Line chart.
4. Heikin Ashi chart.

The chart engine shall support the following interactions:

- Zooming in and out.
- Horizontal scrolling.
- Chart dragging.
- Crosshair movement.
- Candle inspection.
- Price scale adjustment.
- Time scale adjustment.
- Auto-scroll to the latest candle.
- Reset chart view.
- Automatic chart resizing.
- Regular price scale.
- Logarithmic price scale.

3.2.1 Candle Information

When a user hovers over a candle, the system shall display:

- Open price.
- High price.
- Low price.
- Close price.
- Candle timestamp.
- Volume, where available.

3.2.2 Chart Navigation

The system shall allow users to:

- Navigate backwards through historical candles.
- Navigate forwards where historical or live data permits.
- Zoom into specific price movements.
- Return to the latest available market data.
- Adjust visible chart spacing.

3.3 Timeframe Management

The system shall support the following initial timeframes:

Category| Timeframes
Seconds| 1s, 5s, 15s, 30s
Minutes| 1m, 3m, 5m, 15m, 30m, 45m
Hours| 1H, 2H, 3H, 4H
Daily| 1D
Weekly| 1W
Monthly| 1M

The system should support custom timeframes in future releases.

Timeframe availability will depend on the resolution of the underlying market data.

Where possible, larger timeframes should be aggregated from smaller timeframe OHLC data.

Aggregation must preserve:

- First candle open.
- Highest high.
- Lowest low.
- Last candle close.
- Summed volume, where meaningful and available.

The system must not manufacture missing lower-timeframe data.

3.4 Symbol Search and Market Selection

The system shall provide an instrument search interface.

Users shall be able to search for instruments using their symbols or names.

Initial examples include:

Forex:

- XAUUSD.
- EURUSD.
- GBPUSD.
- USDJPY.
- AUDUSD.

Indices:

- NAS100.
- US30.
- SPX500.

Cryptocurrency:

- BTCUSD.
- ETHUSD.

Stocks:

- Individual listed equities.

The instrument database shall support:

- Instrument symbol.
- Instrument name.
- Asset class.
- Exchange or market.
- Data provider.
- Price precision.
- Minimum price increment.
- Trading session.
- Instrument status.

The system must distinguish between similarly named instruments from different providers.

3.5 Watchlist Management

Users shall be able to:

- Create multiple watchlists.
- Rename watchlists.
- Delete watchlists.
- Add instruments.
- Remove instruments.
- Reorder instruments.
- View current prices.
- View percentage changes.
- Switch between instruments by selecting them.

Watchlists shall be saved automatically.

Authenticated users shall be able to synchronise their watchlists across devices.

3.6 Chart Customisation

Users shall be able to customise:

- Background colour.
- Bullish candle colour.
- Bearish candle colour.
- Candle borders.
- Wick colours.
- Grid line visibility.
- Grid line colours.
- Crosshair appearance.
- Price scale visibility.
- Time scale visibility.
- Chart spacing.
- Chart appearance.
- Session display preferences.

The system shall provide default chart themes.

At minimum:

- Dark theme.
- Light theme.

User customisation preferences shall be persistent.

3.7 Workspace Management

The system shall support saving and restoring chart workspaces.

A workspace shall contain:

- Selected instrument.
- Selected timeframe.
- Chart type.
- Chart appearance.
- Indicator configurations.
- Drawing configurations.
- Chart layout.
- Watchlist preferences.
- Other chart-related settings.

Users shall be able to:

- Create workspaces.
- Rename workspaces.
- Delete workspaces.
- Switch between workspaces.
- Save changes automatically.
- Restore previously saved configurations.

The system should support multiple workspaces per user.

3.7.1 Local-First Persistence

The application shall maintain a local copy of workspace changes.

Changes should be saved locally before cloud synchronisation.

If the user is offline, the application should retain local changes and synchronise them when connectivity is restored.

The system shall handle conflicting updates without silently overwriting newer user data.

---

4. FUNCTIONAL REQUIREMENTS – PHASE 2

Phase 2 introduces the drawing and technical analysis engine.

4.1 Drawing Engine Overview

The system shall provide an independent drawing engine that allows users to create, edit, manage and persist chart annotations.

The drawing engine shall operate independently of the chart rendering library.

Drawings shall be positioned using financial chart coordinates rather than screen pixel coordinates.

Each drawing shall reference:

- A timestamp or chart time coordinate.
- A price coordinate.
- Its drawing type.
- Its visual configuration.
- Its interaction state.

This will ensure that drawings remain correctly positioned when users zoom, scroll or resize the chart.

4.2 Drawing Toolbar

The drawing toolbar shall be divided into categories.

4.2.1 Selection Tools

- Cursor.
- Crosshair.
- Drawing selection.

4.2.2 Line Tools

- Horizontal line.
- Vertical line.
- Trendline.
- Ray.
- Extended line.
- Polyline.
- Channel.

4.2.3 Geometric Tools

- Rectangle.
- Circle.
- Triangle.
- Freehand drawing.
- Path.
- Parallel channel.

4.2.4 Fibonacci Tools

- Fibonacci retracement.
- Fibonacci extension.
- Trend-based Fibonacci extension.
- Fibonacci channel.
- Fibonacci time zones.

4.2.5 Measurement Tools

- Price range.
- Date range.
- Date and price range.
- Long position tool.
- Short position tool.
- Risk/reward measurement.

4.2.6 Annotation Tools

- Text.
- Notes.
- Price labels.
- Callouts.

The drawing toolbar shall support tool grouping and searchable tools.

4.3 Drawing Creation and Interaction

The system shall allow users to:

- Create drawings using mouse interaction.
- Select existing drawings.
- Move drawings.
- Resize drawings.
- Delete drawings.
- Duplicate drawings.
- Copy and paste drawings.
- Lock drawings.
- Unlock drawings.
- Hide drawings.
- Show hidden drawings.
- Change drawing properties.
- Group related drawings.
- Ungroup drawings.
- Organise drawings into layers.
- Select multiple drawings.
- Delete multiple drawings.

Drawings shall remain interactive after chart zooming, scrolling and resizing.

4.4 Drawing Styling

Every supported drawing shall have configurable visual properties where applicable.

These properties shall include:

- Colour.
- Border colour.
- Fill colour.
- Transparency.
- Line thickness.
- Line style.
- Text size.
- Text alignment.
- Visibility.
- Extension settings.

The system shall support:

- Solid lines.
- Dashed lines.
- Dotted lines.

The system shall provide a properties panel for editing selected drawings.

4.5 Drawing Management Panel

The system shall provide a drawing management panel.

The panel shall display all drawings associated with the active chart.

Users shall be able to:

- View all drawings.
- Rename drawings.
- Select drawings.
- Hide drawings.
- Lock drawings.
- Delete drawings.
- Organise drawings.
- Group drawings.
- Search drawings where appropriate.

The drawing management panel shall reflect drawing changes immediately.

4.6 Unlimited Drawings

Backtrace shall not impose an artificial subscription-based drawing limit.

Users shall be able to create as many drawing objects as the application can reasonably support.

However, the application shall implement performance safeguards to prevent excessive resource consumption.

These safeguards shall include:

- Efficient rendering.
- Drawing indexing.
- Viewport-based rendering where practical.
- Efficient hit detection.
- Memory management.
- Background persistence.
- Optimised redraw operations.

The application shall not silently delete drawings because a user exceeds a predefined free-plan drawing quota.

4.7 Drawing Persistence

All drawings shall be saved using structured data.

The system shall support local and cloud persistence.

Each drawing object shall contain:

- Unique identifier.
- User identifier.
- Workspace identifier.
- Chart identifier.
- Drawing type.
- Coordinate information.
- Styling information.
- Visibility state.
- Lock state.
- Creation timestamp.
- Last modification timestamp.

The system shall automatically save drawing changes.

Users shall not lose drawings when:

- Refreshing the browser.
- Closing and reopening the application.
- Switching between workspaces.
- Switching instruments, provided they return to the corresponding chart.
- Changing timeframes.
- Resizing the browser.

Drawings associated with one chart must not accidentally appear on an unrelated chart.

4.8 Undo and Redo

The system shall implement an undo/redo mechanism for drawing operations.

Supported operations shall include:

- Drawing creation.
- Drawing deletion.
- Drawing movement.
- Drawing resizing.
- Drawing styling.
- Drawing duplication.
- Drawing grouping.
- Drawing visibility changes.

The system shall maintain an operation history.

Keyboard shortcuts:

Shortcut| Action
Ctrl + Z| Undo
Ctrl + Shift + Z| Redo
Ctrl + C| Copy
Ctrl + V| Paste
Delete| Delete selection
Escape| Cancel active operation
Ctrl + A| Select all applicable drawings

The system shall ensure that undoing an operation restores the previous drawing state accurately.

4.9 Magnet Mode

The drawing engine should support magnet mode.

When enabled, drawing anchor points should snap to nearby market price points.

Possible snapping targets:

- Candle open.
- Candle high.
- Candle low.
- Candle close.

Users should be able to enable or disable magnet mode.

4.10 Fibonacci Tools

The system shall provide Fibonacci analysis tools.

Initial tools:

1. Fibonacci retracement.
2. Fibonacci extension.
3. Trend-based Fibonacci extension.
4. Fibonacci channel.

The Fibonacci retracement tool shall support:

- Configurable levels.
- Level visibility controls.
- Custom level values.
- Individual level colours.
- Price labels.
- Percentage labels.
- Direction reversal.
- Extension controls.

Default Fibonacci levels may include:

- 0. 
- 0.236.
- 0.382.
- 0.5.
- 0.618.
- 0.786.
- 1. 
- 1.272.
- 1.618.

Users shall be able to modify these levels.

4.11 Technical Indicator Engine

The system shall provide an extensible indicator calculation engine.

Indicators shall be calculated independently of the chart-rendering component.

4.11.1 Trend Indicators

Initial indicators:

- Simple Moving Average (SMA).
- Exponential Moving Average (EMA).
- Volume Weighted Average Price (VWAP).
- Parabolic SAR.

4.11.2 Momentum Indicators

- Relative Strength Index (RSI).
- Moving Average Convergence Divergence (MACD).
- Stochastic Oscillator.
- Commodity Channel Index (CCI).

4.11.3 Volatility Indicators

- Bollinger Bands.
- Average True Range (ATR).
- Keltner Channels.

4.11.4 Volume Indicators

- Volume bars.
- On-Balance Volume.
- Volume Moving Average.

4.11.5 Indicator Configuration

Users shall be able to:

- Add indicators.
- Remove indicators.
- Modify indicator parameters.
- Change indicator colours.
- Adjust indicator line thickness.
- Enable or disable indicators.
- Add multiple instances of the same indicator.
- Configure separate indicator panes where required.

Indicator configurations shall be saved with the associated workspace.

The engine shall handle insufficient historical data and missing values appropriately.

4.12 Price-Action Analysis Tools

The platform shall provide tools that support price-action analysis.

Initial and proposed tools:

- Previous day high.
- Previous day low.
- Previous week high.
- Previous week low.
- Daily open.
- Weekly open.
- Monthly open.
- Session high.
- Session low.
- Asian session.
- London session.
- New York session.
- Swing high identification.
- Swing low identification.

The system should support configurable market sessions and time zones.

Advanced optional features may include:

- Break of Structure (BOS).
- Change of Character (CHoCH).
- Equal highs.
- Equal lows.
- Fair Value Gaps.
- Order Blocks.

Automated market-structure tools shall remain optional and must not interfere with manual chart analysis.

---

5. NON-FUNCTIONAL REQUIREMENTS

5.1 Performance

The application shall provide a smooth charting experience.

Requirements:

- Chart interactions should respond without noticeable delays under normal supported workloads.
- Drawing operations should render efficiently.
- Scrolling and zooming should remain responsive.
- Indicator calculations should not unnecessarily block the user interface.
- Large chart histories should be loaded progressively.
- Workspace loading should be optimised.
- Drawing persistence should not interrupt chart interactions.

The application should use background processing, caching and efficient data structures where appropriate.

5.2 Scalability

The architecture shall support increasing numbers of:

- Registered users.
- Concurrent users.
- Chart workspaces.
- Drawing objects.
- Market instruments.
- Historical candle records.

The backend should be designed for horizontal scaling.

5.3 Reliability

The system shall:

- Protect user workspace data.
- Recover local changes after connection failures.
- Handle API failures gracefully.
- Prevent accidental loss of drawings.
- Validate incoming data.
- Handle incomplete market data.
- Maintain consistent chart configurations.

5.4 Security

The system shall implement:

- Secure authentication.
- Password hashing.
- JWT access and refresh token handling.
- API permission checks.
- Input validation.
- Protection against common web vulnerabilities.
- Secure communication using HTTPS.
- Rate limiting where appropriate.
- Secure environment variable management.

Users must only access their own private workspaces, drawings and watchlists unless sharing is explicitly implemented.

5.5 Usability

The platform shall provide:

- Intuitive navigation.
- Consistent interface components.
- Clear tooltips.
- Keyboard shortcuts.
- Searchable drawing tools.
- Customisable layouts.
- Responsive controls.
- Accessible text and controls.

5.6 Compatibility

The application shall support modern versions of:

- Google Chrome.
- Mozilla Firefox.
- Microsoft Edge.
- Safari.

The application shall support desktop, tablet and mobile screen sizes.

The desktop interface shall receive initial development priority.

5.7 Maintainability

The codebase shall follow modular architecture and separation of concerns.

The application shall include:

- Reusable components.
- Typed interfaces.
- Documented APIs.
- Centralised error handling.
- Unit tests.
- Integration tests.
- Automated code quality checks.

---

6. MARKET DATA REQUIREMENTS

6.1 Market Data Sources

Backtrace shall integrate with external market data providers.

The initial system should support historical OHLC candle data.

Potential asset classes:

- Forex.
- Commodities.
- Indices.
- Cryptocurrency.
- Stocks.

The market data layer shall be provider-independent.

This means changing a data provider should not require rewriting the charting engine.

6.2 Market Data Structure

Each candle shall contain:

- Instrument identifier.
- Timestamp.
- Open.
- High.
- Low.
- Close.
- Volume, where available.

All prices shall be validated.

Candle timestamps shall use a consistent internal time standard, preferably UTC.

Display time zones shall be configurable by users.

6.3 Data Integrity

The application shall:

- Validate OHLC relationships.
- Detect duplicate timestamps.
- Handle missing candles.
- Maintain chronological ordering.
- Identify unsupported timeframes.
- Avoid presenting simulated values as live market data.

6.4 Data Licensing

Before selecting a market data provider, Backtrace must verify:

- API usage rights.
- Historical data access.
- Real-time data access.
- Commercial usage rights.
- Redistribution permissions.
- Rate limits.
- Attribution requirements.
- Pricing.

Free API access must not be interpreted as permission to redistribute data commercially.

---

7. DATABASE DESIGN REQUIREMENTS

The following entities are proposed for the initial implementation.

7.1 User

Fields:

- id.
- email.
- username.
- password.
- created_at.
- updated_at.
- is_active.

7.2 UserPreference

Fields:

- id.
- user_id.
- theme.
- timezone.
- default_chart_type.
- default_timeframe.
- chart_preferences.
- created_at.
- updated_at.

7.3 Instrument

Fields:

- id.
- symbol.
- name.
- asset_class.
- exchange.
- provider.
- price_precision.
- tick_size.
- trading_session.
- is_active.

7.4 Watchlist

Fields:

- id.
- user_id.
- name.
- created_at.
- updated_at.

7.5 WatchlistItem

Fields:

- id.
- watchlist_id.
- instrument_id.
- display_order.
- created_at.

7.6 Workspace

Fields:

- id.
- user_id.
- name.
- configuration.
- is_default.
- created_at.
- updated_at.

7.7 ChartLayout

Fields:

- id.
- workspace_id.
- instrument_id.
- timeframe.
- chart_type.
- chart_configuration.
- created_at.
- updated_at.

7.8 Drawing

Fields:

- id.
- workspace_id.
- chart_layout_id.
- drawing_type.
- coordinates.
- style_configuration.
- interaction_configuration.
- is_visible.
- is_locked.
- created_at.
- updated_at.

7.9 Indicator

Fields:

- id.
- chart_layout_id.
- indicator_type.
- parameters.
- style_configuration.
- pane_configuration.
- is_visible.
- created_at.
- updated_at.

Database relationships shall enforce appropriate ownership and data integrity.

JSONB fields may be used for flexible drawing coordinates, chart configurations and indicator settings.

Frequently queried ownership, workspace and chart identifiers should have appropriate database indexes.

---

8. PROPOSED API REQUIREMENTS

The backend shall expose REST APIs.

Proposed endpoints:

8.1 Authentication

POST /api/auth/register/

POST /api/auth/login/

POST /api/auth/token/refresh/

POST /api/auth/logout/

GET /api/auth/me/

8.2 Instruments

GET /api/instruments/

GET /api/instruments/search/?q=XAUUSD

GET /api/instruments/{id}/

8.3 Watchlists

GET /api/watchlists/

POST /api/watchlists/

GET /api/watchlists/{id}/

PATCH /api/watchlists/{id}/

DELETE /api/watchlists/{id}/

POST /api/watchlists/{id}/items/

DELETE /api/watchlists/{id}/items/{item_id}/

8.4 Workspaces

GET /api/workspaces/

POST /api/workspaces/

GET /api/workspaces/{id}/

PATCH /api/workspaces/{id}/

DELETE /api/workspaces/{id}/

8.5 Drawings

GET /api/workspaces/{workspace_id}/drawings/

POST /api/workspaces/{workspace_id}/drawings/

PATCH /api/drawings/{id}/

DELETE /api/drawings/{id}/

POST /api/workspaces/{workspace_id}/drawings/bulk-sync/

The API should support efficient bulk persistence of drawing changes.

8.6 Indicators

GET /api/charts/{chart_id}/indicators/

POST /api/charts/{chart_id}/indicators/

PATCH /api/indicators/{id}/

DELETE /api/indicators/{id}/

8.7 Market Data

GET /api/market-data/{symbol}/candles/

Query parameters:

- timeframe.
- start.
- end.
- limit.
- provider.

The backend shall validate the supported parameters and return consistently structured candle data.

---

9. USER INTERFACE REQUIREMENTS

9.1 General Design Direction

Backtrace shall use a professional trading-terminal design.

The initial design direction shall include:

- Dark interface as the default.
- Light interface as an alternative.
- Compact toolbars.
- High-density chart workspace.
- Clear typography.
- Consistent icons.
- Minimal unnecessary animations.
- Collapsible sidebars.
- Responsive layout.

The chart shall receive the largest portion of the available screen space.

9.2 Main Pages

The application shall initially include:

1. Landing page.
2. Authentication pages.
3. Main chart workspace.
4. Watchlist interface.
5. Workspace management interface.
6. User settings.
7. Chart configuration interface.

9.3 Main Chart Workspace

The chart workspace shall be the primary application screen.

The interface shall allow users to perform most charting operations without navigating away from the chart.

Drawing properties, indicator settings and workspace settings should appear in appropriate contextual panels or dialogs.

---

10. SYSTEM ACCEPTANCE CRITERIA

10.1 Phase 1 Acceptance Criteria

Phase 1 shall be considered complete when:

- Users can open the charting workspace.
- Users can search for supported instruments.
- Users can load historical candle data.
- Users can switch between supported timeframes.
- Users can change chart types.
- Users can zoom and scroll.
- Users can inspect OHLC information.
- Users can create watchlists.
- Users can customise charts.
- Users can save and restore workspaces.
- The interface works on supported desktop and mobile browsers.
- Chart interactions remain responsive under the agreed test workload.

10.2 Phase 2 Acceptance Criteria

Phase 2 shall be considered complete when:

- Users can create all initially supported drawing types.
- Users can create unlimited drawings subject to documented performance safeguards.
- Drawings remain attached to their correct market coordinates.
- Users can move and resize drawings.
- Users can customise drawing properties.
- Users can lock and hide drawings.
- Users can copy and paste drawings.
- Users can undo and redo supported operations.
- Users can manage drawings through the drawing panel.
- Drawings persist across sessions.
- Users can apply and configure technical indicators.
- Indicator configurations persist.
- Price-action analysis tools operate correctly.
- Drawing interactions remain responsive under the agreed test workload.

---

11. TESTING REQUIREMENTS

11.1 Unit Testing

Unit tests shall cover:

- Candle validation.
- Timeframe conversion.
- Indicator calculations.
- Drawing coordinate transformations.
- Drawing styling.
- Drawing state management.
- Workspace configuration.
- API validation.

11.2 Integration Testing

Integration tests shall cover:

- Authentication.
- Workspace persistence.
- Drawing persistence.
- Watchlist management.
- Market data retrieval.
- Indicator configuration.
- Local-to-cloud synchronisation.

11.3 Performance Testing

Performance testing shall cover:

- Large candle datasets.
- Hundreds and thousands of drawing objects.
- Multiple indicators.
- Rapid chart interactions.
- Workspace loading.
- Bulk drawing synchronisation.

The team shall establish measurable performance targets based on representative hardware and supported browser environments.

11.4 Cross-Browser Testing

The system shall be tested on supported desktop and mobile browsers.

---

12. DEVELOPMENT ROADMAP

Phase 1: Charting Foundation

Deliverables:

1. Frontend application structure.
2. Backend application structure.
3. Authentication foundation.
4. Chart workspace.
5. Candlestick rendering.
6. Chart interactions.
7. Timeframe management.
8. Instrument search.
9. Watchlists.
10. Chart customisation.
11. Workspace persistence.

Phase 2: Technical Analysis and Drawing Engine

Deliverables:

1. Drawing engine architecture.
2. Drawing toolbar.
3. Line tools.
4. Geometric tools.
5. Fibonacci tools.
6. Measurement tools.
7. Text annotations.
8. Drawing management panel.
9. Drawing persistence.
10. Undo and redo.
11. Indicator calculation engine.
12. Initial technical indicators.
13. Price-action analysis tools.

Future Phase 3: Historical Market Replay

Planned functionality:

- Historical date selection.
- Candle-by-candle playback.
- Playback speed controls.
- Historical chart navigation.
- Simulated trade execution.

Future Phase 4: Backtesting Engine

Planned functionality:

- Manual trade execution.
- Entry and exit tracking.
- Stop loss and take profit.
- Risk management.
- Win rate.
- Profit factor.
- Maximum drawdown.
- Average risk-to-reward.
- Strategy performance reports.

Future Phase 5: Advanced Platform Features

Planned functionality:

- Trading journal.
- Custom indicators.
- Advanced alerts.
- Multiple chart layouts.
- Advanced analytics.
- Community features.

---

13. IMPORTANT TECHNICAL AND PRODUCT DECISIONS

The following principles shall guide the implementation.

1. Backtrace shall prioritise essential charting functionality without artificial subscription-based restrictions.

2. The chart engine and drawing engine shall be separate modules.

3. Drawings shall use time-price coordinates rather than fixed screen positions.

4. The application shall implement local-first persistence with cloud synchronisation.

5. The market data layer shall be provider-independent.

6. Indicator calculations shall be independent of chart rendering.

7. The application shall be designed with future market replay and backtesting in mind.

8. Desktop shall receive initial interface development priority while mobile compatibility is maintained.

9. The application shall use reusable and maintainable software components.

10. The application shall not present delayed or simulated market data as live market data.

11. Essential charting and drawing functionality shall remain available without requiring a paid subscription.

12. Performance safeguards shall protect the application without imposing arbitrary drawing quotas.

---

14. FINAL PROJECT VISION

Backtrace aims to become a comprehensive, free trading analysis platform that gives traders the tools they need to understand and evaluate financial markets.

The initial focus is to establish a reliable charting engine and a powerful technical analysis system.

Rather than simply copying the appearance of existing platforms, Backtrace shall develop its own modular architecture, drawing system, workspace management and analytical capabilities.

The long-term goal is to provide a platform where traders can:

- Analyse any supported market.
- Draw without artificial restrictions.
- Apply technical indicators.
- Study historical price movements.
- Replay historical market conditions.
- Backtest trading strategies.
- Record trading performance.
- Improve their trading decisions.

Backtrace: Your market. Your analysis. Your freedom.

---

END OF SOFTWARE REQUIREMENTS SPECIFICATION – VERSION 1.0