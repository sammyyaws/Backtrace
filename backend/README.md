# SaysTicks API

Django + Django REST Framework + PostgreSQL. Accounts, workspaces (charts, indicators, drawings),
watchlists, preferences, the instrument catalog and market data for the SaysTicks web app.
Full reference: [docs/BACKEND.md](../docs/BACKEND.md). Interactive docs at `/api/docs/` while running.

## Run locally

Needs Python 3.13 and PostgreSQL 16 (or use Docker, below).

```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                    # then edit DATABASE_URL if needed

createdb backtrace                                      # or: psql -c "CREATE DATABASE backtrace"
python manage.py migrate                                # creates tables and the instrument catalog
python manage.py createsuperuser                        # for /admin/
python manage.py runserver 8000
```

Then in the frontend (`main` branch), create `.env.local` with `BACKEND_URL=http://localhost:8000` and run `npm run dev`.
The site forwards `/api/*` to Django, so login cookies work on `http://localhost:3000`.

Market data (docs/DATA_ENGINE.md) also uses Redis and two more processes:

```bash
# with REDIS_URL=redis://localhost:6379/0 in .env
python manage.py run_feeds                              # live provider feeds
celery -A config worker -l info                         # history jobs (or: python manage.py run_jobs --loop)
celery -A config beat -l info                           # schedules preloads, gap scans, roll-ups
python manage.py preload --run                          # fill the preload universe now
```

SaysNews (economic calendar, central banks, news; `apps/saysnews`) starts from seed data, then lives in the admin:

```bash
python manage.py seed_saysnews                          # countries, currencies, institutions, sources, events
python manage.py seed_saysnews --update                 # also overwrite rows with the fixture values
python manage.py reprocess_saysnews --source fred       # parse stored raw documents again (after an adapter fix)

# FRED (US data): set FRED_API_KEY in .env, tick "Is active" on the FRED source in the admin, then
python manage.py backfill_saysnews --source fred        # history since 2000, with every revision (re-run to resume)
python manage.py collect_saysnews --source fred --kind schedule   # release calendar, next 90 days
python manage.py collect_saysnews --source fred         # latest values and revisions
python manage.py collect_saysnews --loop                # keep collecting without Celery (beat does this with Celery)
```

Sources, events, categories, instrument links and polling windows are rows under *SaysNews* in `/admin/`.
API keys go in environment variables; a Source row names the variable (e.g. `FRED_API_KEY`).

`runserver` doesn't serve WebSockets. For live updates in development use
`uvicorn config.asgi:application --reload --port 8000` instead.

## Docker

```bash
docker compose up --build        # from the repo root: PostgreSQL, Redis, API on :8000, feeds, Celery
```

## Tests and checks

```bash
pytest                           # runs against PostgreSQL (creates a test database)
ruff check . && ruff format --check .
python manage.py makemigrations --check --dry-run
```

## Production checklist

- `DJANGO_DEBUG=false`, a long random `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` set.
- `FRONTEND_ORIGINS` = the site's exact origin (e.g. `https://saysticks.app`), or CSRF checks fail.
- Static files (admin styling) are served by WhiteNoise from the API itself; the Docker build runs `collectstatic`. Without Docker, run `python manage.py collectstatic --noinput --clear` after each deploy.
- HTTPS everywhere (auth cookies are `Secure` when DEBUG is off). Consider `SECURE_HSTS_SECONDS`.
- `REDIS_URL` (required for live data, WebSockets across processes and Celery).
- `MARKET_DATA_CREDENTIALS_KEY` set once and kept (encrypts provider credentials).
- Run `run_feeds` once (one process), Celery worker(s) and exactly one Celery beat.
- Record each provider's licence terms in the admin before public launch.
