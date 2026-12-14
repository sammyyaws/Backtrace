"""
Celery app for background market-data work: historical preloading, backfills, gap scans, roll-ups and
retention (docs/DATA_ENGINE.md). Live feeds don't run here; they have their own long-lived process
(`manage.py run_feeds`).

  celery -A config worker -l info
  celery -A config beat -l info
"""

import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("backtrace")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
