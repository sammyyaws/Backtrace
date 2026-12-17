# Backtesting engine

Requirements: `docs/BACKTESTING_ENGINE_SPEC.md` and `docs/TRADING_JOURNAL_SPEC.md` in the frontend repo
(`main`). This file is how the backend does it, and what is built so far.

App: `backend/apps/backtesting/`. Every endpoint needs a signed-in account and only sees its own sessions.

## Model

```
BacktestSession ─┬─ SessionSymbol      instrument, timeframe last used, spread override
                 ├─ BacktestOrder      market / limit / stop, pending until triggered
                 ├─ BacktestPosition   one trade: entries, adds, partial exits, final close
                 └─ BacktestExecution  every fill (entry, exit, stop-loss, take-profit) with its costs
```

* **Several symbols per session** on one clock (the spec says one instrument; the product decision is
  several, so a session can trade e.g. EURUSD and GBPUSD side by side).
* **A position is the trade record** (spec 12.5 `BacktestTrade`): it keeps the whole lifecycle, and its
  fills are the executions. `number` is the trade number within the session.
* Statuses: draft → in_progress ⇄ paused → completed (read-only, can be reopened) → archived.

## Two clocks, no look-ahead

* `current_time`: what the trader is looking at. Charts show bars that had closed by then.
* `processed_until`: how far the execution engine has run. Fills are worked out up to here only.

Moving forward goes through `POST advance/ {to}`: the engine walks the stored **1-minute** bars between
the two times, oldest first, across every symbol with an open trade or pending order, and fills what
they trigger. Trading requests carry `at` (the clock the trader acted at); the engine first runs up to it.

Stepping back is **review only**: `current_time < processed_until` is allowed, but orders and closes are
refused until the trader returns to the latest point. Otherwise a trader could see a move and then trade
it.

## Fill rules (`engine.py`)

* Candles are bid prices. Ask = bid + spread. Buys fill at the ask, sells at the bid. Long stops and
  targets trigger on the bid, short ones on the ask.
* Market orders fill at the close of the last 1m bar that had closed at the clock.
* Pending limit and stop orders fill when a bar reaches them. A bar that gaps through a level fills at
  the bar's open (worse for stops, better for limits).
* A bar reaching both stop-loss and take-profit: the stop-loss is taken (we can't know which came first).
* A position opened by a pending order checks only its stop-loss on the bar it opened on.
* Slippage (ticks) goes against the trader on market fills, stop orders and stop-losses.
* Commission per lot per side comes off the balance. Spread and slippage are already in the fill prices;
  they're recorded per fill for review and are **not** taken off a second time.
* Fills are dated at the bar's close.

## Contracts and money (`contracts.py`)

Worked out from asset class and symbol, not a list: forex 100,000 units per lot, XAU 100, XAG 5,000,
other commodities 100, indices / crypto / synthetics 1. P/L is made in the quote currency and converted to
USD at that moment with a XXXUSD or USDXXX pair from the catalog (USDJPY converts with its own price).
An instrument that can't be converted can't be traded yet (the error says why).
Margin = notional / leverage, checked against free margin (equity minus margin in use).
Typical spreads: 1 pip forex, 0.30 gold, 0.03 silver, else a share of the price; overridable per symbol.

Money is `Decimal` throughout. Every write to a session runs in one transaction with the session row
locked (`select_for_update`). Orders carry a client id and closes a request id, so a repeated request
does nothing new.

## API (`/api/backtesting/`)

| | |
|---|---|
| `sessions/` GET, POST | list (archived with `?archived=1`), create (checks history exists at the start) |
| `sessions/{id}/` GET, PATCH, DELETE | settings, symbols, step, speed, chart state; PATCH `currentTime` only steps back |
| `sessions/{id}/open|pause|complete|reopen|archive/` POST | status changes; complete closes trades at market and cancels orders |
| `sessions/{id}/state/` GET | account (balance, equity, unrealized, margin, free margin, open risk), open trades, pending orders |
| `sessions/{id}/quote/?instrumentId=` GET | bid, ask, spread and contract details at the engine's time (order ticket) |
| `sessions/{id}/advance/` POST `{to}` | run the engine to `to` |
| `sessions/{id}/orders/` GET, POST | place `{id, at, instrumentId, type, side, quantity, price?, stopLoss?, takeProfit?, addTo?}` |
| `sessions/{id}/orders/{oid}/` PATCH, DELETE | change or cancel a pending order |
| `sessions/{id}/trades/` GET | all trades with their fills |
| `sessions/{id}/trades/{n}/` PATCH | stop-loss, take-profit, comment, setup |
| `sessions/{id}/trades/{n}/close/` POST `{at, quantity?, requestId?}` | close all or part |
| `sessions/{id}/statistics/` GET | spec 5.2 metrics |
| `sessions/{id}/balance-curve/` GET | balance and drawdown after each fill |

Trading responses return the new state plus `events` (fills, stop-losses, take-profits, rejected orders).
Errors: 400 with `detail` (shown to the trader as is), 503 when history for the range is still loading.

## Journal side

Documentation of backtest trades lives in the journal (`apps/journal`, [JOURNAL.md](JOURNAL.md)): every
position has a JournalTrade (source BACKTEST) kept in sync by `apps/journal/sync.py` in the same
transaction as the fill. Notes, screenshots (with structured annotations), emotions, mistakes, ratings
and reviews are written there; session notes are journal notes linked to the session with a replay time.

| | |
|---|---|
| `sessions/{id}/equity-curve/` GET | balance and equity (open trades valued at bar closes) over time, equity drawdown |
| `compare/?ids=a,b` GET | spec 6.5 figures side by side |
| Export | `/api/journal/reports/export/?backtestSession={id}&type=csv|xlsx|pdf` |

## Status against the spec

All sections are built. Left for later: swap / overnight fees, versioned `/api/v1/` paths (the project
uses `/api/`), and stored session snapshots (12.12): the session row, positions, orders and fills are
the saved state, written in one transaction per change, so a reload resumes exactly.

## Tests

`tests/test_backtesting.py` replaces market data with a fake feed and checks each rule above: fills at
the ask, gaps, stop-before-target, pending triggers with slippage, partial close, adds, margin, currency
conversion, idempotency, no trading on already-seen candles, statistics, completion, privacy.
`tests/test_journal.py` covers the journal and the backtest sync. The fake feed is `tests/fake_market.py`
(fixture `market` in conftest).
