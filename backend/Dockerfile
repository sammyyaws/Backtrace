# Backtrace API (Django). Build from backend/:  docker build -t backtrace-api .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
RUN useradd --create-home --uid 1000 app && DJANGO_DEBUG=true python manage.py collectstatic --noinput >/dev/null
USER app

EXPOSE 8000
# Apply migrations, then serve. Gunicorn workers: about 2 x CPU cores + 1.
CMD ["sh", "-c", "python manage.py migrate --noinput && gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers ${GUNICORN_WORKERS:-3} --access-logfile -"]
