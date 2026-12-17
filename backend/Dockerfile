# SaysTicks API (Django). Build from backend/:  docker build -t saysticks-api .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
RUN useradd --create-home --uid 1000 app && DJANGO_DEBUG=true python manage.py collectstatic --noinput --clear >/dev/null
USER app

EXPOSE 8000
# Apply migrations, then serve HTTP and WebSockets (ASGI) straight away while the provider symbol
# catalogs (Binance, Deriv, Dukascopy) refresh in the background: a slow or unreachable provider never
# holds the server back (a failure is only logged; symbols already stored stay). The same image also runs the feed worker
# (python manage.py run_feeds) and Celery (celery -A config worker / beat); see docker-compose.yml.
CMD ["sh", "-c", "python manage.py migrate --noinput || exit 1; (python manage.py sync_symbols || echo 'Symbol sync incomplete, see above') & exec uvicorn config.asgi:application --host 0.0.0.0 --port 8000 --workers ${WEB_WORKERS:-3} --proxy-headers --forwarded-allow-ips='*'"]
