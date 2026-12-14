# Backtrace — backend

The Django API for [Backtrace](https://github.com/sammyyaws/Backtrace), a free, web-based charting and
technical analysis platform. This branch holds the backend only; the Next.js frontend lives on `main`.

| Area | Technology |
| --- | --- |
| API | Django 6, Django REST Framework |
| Database | PostgreSQL 16 |
| Auth | JWT in httpOnly cookies |
| Market data | Data Engine: own historical repository, Celery jobs, live feeds, WebSockets (Channels + Redis) |
| Local stack | Docker Compose (PostgreSQL, Redis, API, feed worker, Celery) |

## Getting started

```bash
docker compose up --build                              # PostgreSQL, Redis, API on :8000, feeds, Celery
docker compose exec api python manage.py createsuperuser
```

Or run it without Docker: see [backend/README.md](backend/README.md).
Interactive API docs: `http://localhost:8000/api/docs/`.

## Layout

```
backend/            Django project (config/, apps/, Dockerfile, requirements)
docker-compose.yml  PostgreSQL + API for local development
docs/BACKEND.md     How the API works (auth, endpoints, limits)
docs/DATA_ENGINE.md Market data: providers, repository, jobs, live feeds, WebSocket protocol
docs/SRS.md         Software Requirements Specification
```

## Connecting the frontend

On `main`, set `BACKEND_URL=http://localhost:8000` in `.env.local` and run `npm run dev`; Next forwards
`/api/*` to this API so cookies stay same-origin.
