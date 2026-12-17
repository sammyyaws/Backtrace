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
| `reports/export/?type=csv|xlsx|pdf&title=` | with the trade filters (`type`, because DRF keeps `format`) |

Analytics count closed trades with a net P/L in USD; trades in another currency are reported as left out,
never added. Emotion and mistake figures are associations with results, not causes.

Not built: live / MT5 imports (the `live` and `imported` sources and external ids are ready for them),
stored report history (reports are generated on request).
