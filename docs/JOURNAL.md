# Trading journal

Requirements: `docs/TRADING_JOURNAL_SPEC.md` in the frontend repo. App: `backend/apps/journal/`.
Everything needs a signed-in account and is private to its owner.

## Model

```
JournalTrade ─┬─ JournalExecution   entries / exits (manual and imported trades)
              ├─ Note, Screenshot   (also per backtest session, per daily journal, or general)
              ├─ Emotion, Mistake
              ├─ Review             ratings (never from P/L) and the review questions
              ├─ AuditEntry         changes to prices, size, P/L, status, strategy
              └─ MarketSession      groups of trades (Asian, London, ...)
TradingAccount, Strategy, Setup, MistakeCategory, EmotionCategory, DailyJournal
```

* Sources: `manual`, `backtest`, `live`, `imported`. The same (source, external id) can't be imported twice.
* Backtest trades are created and updated by `sync.py` (see BACKTESTING.md); their prices, size and
  results can't be edited in the journal, their documentation can. Fills are read from the backtest,
  not copied. Deleting a backtest session keeps its journal trades.
* Manual trades: P/L from executions (`pnl.py`): weighted averages, contract size from the instrument,
  quote currency converted to USD at the exit where a price exists (otherwise the trade stays in the
  quote currency). Or the result typed in (`pnlIsManual`). R-multiple only with a known risk amount.
* Default mistake and emotion categories have no owner (migration 0002); users add their own.
* Screenshots: PNG / JPEG / WebP up to `JOURNAL_MAX_IMAGE_BYTES` (8 MB), checked with Pillow, stored in
  Django's default storage under `journal/<user>/`, served only to the owner by
  `screenshots/{id}/image/`. Annotations are a validated list of typed boxes in 0-1 image coordinates.
  Docker keeps them in the `media` volume; object storage can replace the storage backend.

## API (`/api/journal/`)

| | |
|---|---|
| `trades/` GET, POST | filters: from, to, source, symbol, direction, status, session, timeframe, strategy, setup, account, backtestSession, emotion, mistake, minRating, result, minPnl, maxPnl, q; sort; page, pageSize |
| `trades/{id}/` GET, PATCH, DELETE | detail with executions, notes, screenshots, emotions, mistakes, review |
| `trades/{id}/close/` POST | exit an open manual trade |
| `trades/{id}/executions|emotions|mistakes/` GET, POST | and `executions|emotions|mistakes/{pk}/` PATCH, DELETE |
| `trades/{id}/review/` GET, PUT | |
| `trades/{id}/audit/` GET | |
| `notes/`, `screenshots/` | list (filters trade, backtestSession, daily, strategy, category, general, q), create; `{id}/` PATCH, DELETE |
| `accounts/`, `strategies/`, `setups/`, `daily/`, `sessions/` | CRUD; strategy and session detail include performance |
| `mistake-categories/`, `emotion-categories/` | defaults + own; add, delete own |
| `analytics/overview|equity-curve|breakdown?by=…|emotions|mistakes|risk|calendar?month=YYYY-MM/` | with the trade filters |
| `imports/backtesting/` POST `{sessionId?}` | bring backtest trades in again (no duplicates) |
| `imports/mt5/` POST multipart `{file, utcOffset, dryRun?}` | an MT5 history report (HTML or Excel); `dryRun` previews |
| `reports/export/?type=csv|xlsx|pdf&title=` | with the trade filters (`type`, because DRF keeps `format`) |

Analytics count closed trades with a net P/L in USD; trades in another currency are reported as left out,
never added. Emotion and mistake figures are associations with results, not causes.

## MT5 history reports (`mt5.py`)

The trader saves a report in MetaTrader 5 (History tab, right-click, Report, HTML or Open XML) and
uploads it with the broker server's offset from UTC (most brokers and prop firms: UTC+2, UTC+3 in
summer). The file is read as a grid; sections ("Positions", "Deals", ...) are found by their title row
and columns by their header names, so builds with extra columns (Fee) still read. HTML is UTF-16 as
MT5 saves it (UTF-8 works too); Excel through openpyxl.

* Trades come from the closed Positions section (open and close in one row, with S/L and T/P). Without
  it they're rebuilt from Deals (in / out, FIFO per symbol and side), without S/L and T/P.
* The header gives login, server, currency and real/demo; the first deposit in Deals is the starting
  balance. Each login gets a journal account `mt5-<login>`.
* Profit, commission, swap and fee are the broker's (MT5 shows costs as negative numbers; the journal
  keeps them as positive costs). Nothing is recalculated, and these figures can't be edited.
* Risk from the stop-loss uses the trade's own money per point (profit / price move), so no contract
  table is needed: 1R is exact for the broker's contract.
* Symbols: broker suffixes are stripped (`EURUSD.m`, `XAUUSDm`, `US30.cash`) and index names have aliases
  (US30/DJ30/WS30, NAS100/USTEC/US100, ...). Unmatched symbols are kept under their MT5 name.
* Duplicates: external id `mt5:<login>:<position>`; uploading a newer report adds only new trades.
  (A report rebuilt from Deals uses deal tickets, so don't mix the two layouts for the same account.)
* Open positions are left out until they close.

Sample reports (made up, in MT5's layout) are in `backend/tests/fixtures/mt5/`, written by
`make_samples.py`; the tests read them. Try a real report before relying on a new broker's layout.

Not built: automatic MT5 sync (an Expert Advisor posting closed trades, or a broker bridge), cTrader
account connection (waiting for the app approval), stored report history (reports are made on request).
