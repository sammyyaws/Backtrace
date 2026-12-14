# Backtrace API

Django + Django REST Framework + PostgreSQL. Accounts, workspaces (charts, indicators, drawings),
watchlists, preferences, the instrument catalog and market data for the Backtrace web app.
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

## Docker

```bash
docker compose up --build        # from the repo root: PostgreSQL + API on :8000
```

## Tests and checks

```bash
pytest                           # runs against PostgreSQL (creates a test database)
ruff check . && ruff format --check .
python manage.py makemigrations --check --dry-run
```

## Production checklist

- `DJANGO_DEBUG=false`, a long random `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` set.
- `FRONTEND_ORIGINS` = the site's exact origin (e.g. `https://backtrace.app`), or CSRF checks fail.
- HTTPS everywhere (auth cookies are `Secure` when DEBUG is off). Consider `SECURE_HSTS_SECONDS`.
- `REDIS_URL` when running more than one API process (shared cache and rate limits).
