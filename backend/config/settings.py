"""
Django settings for the SaysTicks API.

Everything that differs between machines comes from environment variables (see .env.example);
nothing secret is written here. A local `backend/.env` file is loaded when present.
"""

import os
from datetime import timedelta
from pathlib import Path

import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Minimal .env loader (KEY=value lines). Real environment variables always win."""
    if not path.exists():
        return
    for raw in path.read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(BASE_DIR / ".env")


def env(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


def env_bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    return default if value in (None, "") else value.strip().lower() in ("1", "true", "yes", "on")


def env_list(name: str, default: str = "") -> list[str]:
    return [v.strip() for v in env(name, default).split(",") if v.strip()]


# --------------------------------------------------------------------------- core

DEBUG = env_bool("DJANGO_DEBUG", False)
SECRET_KEY = env("DJANGO_SECRET_KEY") or ("django-insecure-development-only-key-never-use-in-production" if DEBUG else "")
if not SECRET_KEY:
    raise RuntimeError("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is false.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    # Third party
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "drf_spectacular",
    "channels",
    # SaysTicks
    "apps.core",
    "apps.accounts",
    "apps.instruments",
    "apps.watchlists",
    "apps.workspaces",
    "apps.marketdata",
    "apps.backtesting",
    "apps.journal",
    "apps.saysnews",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",  # serves /static/ (admin CSS/JS) under uvicorn
    "apps.core.middleware.ApiTrailingSlashMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

# --------------------------------------------------------------------------- database

DATABASES = {
    "default": dj_database_url.parse(
        env("DATABASE_URL", "postgres://backtrace:backtrace@localhost:5432/backtrace"),
        conn_max_age=60,
        conn_health_checks=True,
    )
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --------------------------------------------------------------------------- auth

AUTH_USER_MODEL = "accounts.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    # Keep in step with PASSWORD_RULES in the frontend (src/lib/validation/auth.ts).
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "apps.accounts.validators.LetterAndNumberValidator"},
]

ACCESS_TOKEN_LIFETIME = timedelta(minutes=int(env("ACCESS_TOKEN_MINUTES", "15")))
REFRESH_TOKEN_LIFETIME = timedelta(days=int(env("REFRESH_TOKEN_DAYS", "30")))

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": ACCESS_TOKEN_LIFETIME,
    "REFRESH_TOKEN_LIFETIME": REFRESH_TOKEN_LIFETIME,
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "SIGNING_KEY": SECRET_KEY,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

# JWTs travel in httpOnly cookies (page scripts can't read them). See apps/accounts/cookies.py.
AUTH_COOKIE = {
    "ACCESS": "bt_access",
    "REFRESH": "bt_refresh",
    "SECURE": env_bool("AUTH_COOKIE_SECURE", not DEBUG),
    "DOMAIN": env("AUTH_COOKIE_DOMAIN") or None,
    "SAMESITE": "Lax",
    # Access cookie goes to every API call; the refresh cookie only to the auth endpoints.
    "ACCESS_PATH": "/api/",
    "REFRESH_PATH": "/api/auth/",
    # Without "keep me logged in" the refresh token is short-lived and the cookie ends with the browser session.
    "SHORT_REFRESH_LIFETIME": timedelta(days=1),
}

# --------------------------------------------------------------------------- cross-origin

FRONTEND_ORIGINS = env_list("FRONTEND_ORIGINS", "http://localhost:3000")
CORS_ALLOWED_ORIGINS = FRONTEND_ORIGINS
CORS_ALLOW_CREDENTIALS = True
CSRF_TRUSTED_ORIGINS = FRONTEND_ORIGINS
CSRF_COOKIE_SECURE = AUTH_COOKIE["SECURE"]
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_HTTPONLY = False  # the frontend reads it and echoes it in X-CSRFToken
SESSION_COOKIE_SECURE = AUTH_COOKIE["SECURE"]

# --------------------------------------------------------------------------- security (production)

SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_HSTS_SECONDS = int(env("SECURE_HSTS_SECONDS", "0"))
    SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", False)

# --------------------------------------------------------------------------- REST framework

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.authentication.CookieJWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "apps.core.exceptions.exception_handler",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": env("THROTTLE_ANON", "120/min"),
        "user": env("THROTTLE_USER", "1200/min"),
        "auth": env("THROTTLE_AUTH", "10/min"),  # login / register attempts per IP
        "market": env("THROTTLE_MARKET", "240/min"),
    },
}
if DEBUG:
    REST_FRAMEWORK["DEFAULT_RENDERER_CLASSES"].append("rest_framework.renderers.BrowsableAPIRenderer")

SPECTACULAR_SETTINGS = {
    "TITLE": "SaysTicks API",
    "DESCRIPTION": "Accounts, workspaces, drawings, indicators, watchlists and market data for SaysTicks.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# Largest request body Django accepts (bulk drawing sync can be big).
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024

# --------------------------------------------------------------------------- cache

REDIS_URL = env("REDIS_URL")
CACHES = {
    "default": (
        {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": REDIS_URL}
        if REDIS_URL
        else {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "saysticks"}
    )
}

# --------------------------------------------------------------------------- market data (docs/DATA_ENGINE.md)

MARKET_DATA = {
    "BINANCE_API_URL": env("BINANCE_API_URL", "https://api.binance.com/api/v3"),
    "BINANCE_WS_URL": env("BINANCE_WS_URL", "wss://stream.binance.com:9443/stream"),
    # Deriv: synthetic indices (plus forex, indices, commodities). Public prices need only the app id;
    # the token is for account features added later. "{app_id}" in the URL is replaced by the app id.
    "DERIV_WS_URL": env("DERIV_WS_URL", "wss://api.derivws.com/trading/v1/options/ws/public"),
    "DERIV_APP_ID": env("DERIV_APP_ID"),
    "DERIV_API_TOKEN": env("DERIV_API_TOKEN"),
    # Deriv markets brought into the catalog by `manage.py sync_symbols` (crypto comes from Binance).
    "DERIV_MARKETS": env_list("DERIV_MARKETS", "synthetic_index,derived,basket_index,forex,indices,stock_index,commodities"),
    # Binance pairs brought into the catalog by `manage.py sync_symbols` (most traded USDT pairs first).
    "BINANCE_MAX_SYMBOLS": int(env("BINANCE_MAX_SYMBOLS", "200")),
    # Sources only for signed-in backtesting (their candles need an account).
    "BACKTEST_ONLY_PROVIDERS": env_list("MARKET_DATA_BACKTEST_ONLY_PROVIDERS", "dukascopy"),
    # cTrader Open API (Spotware): the app's client id and secret, and the tokens of the cTrader ID that
    # granted access (Open API portal > Applications > Playground, scope "accounts"). The account is the
    # ctidTraderAccountId to read prices with; empty: the first one the token can use.
    "CTRADER_CLIENT_ID": env("CTRADER_CLIENT_ID"),
    "CTRADER_CLIENT_SECRET": env("CTRADER_CLIENT_SECRET"),
    "CTRADER_ACCESS_TOKEN": env("CTRADER_ACCESS_TOKEN"),
    "CTRADER_REFRESH_TOKEN": env("CTRADER_REFRESH_TOKEN"),
    "CTRADER_ACCOUNT_ID": env("CTRADER_ACCOUNT_ID"),
    # Single stocks too (brokers list thousands; off by default: forex, metals, energy, indices, crypto).
    "CTRADER_STOCKS": env("CTRADER_STOCKS", "false").lower() in ("1", "true", "yes"),
    # Dukascopy: deep history (forex, indices, metals, oil) from its public datafeed. No live data.
    "DUKASCOPY_URL": env("DUKASCOPY_URL", "https://datafeed.dukascopy.com/datafeed"),
    "TIMEOUT_SECONDS": float(env("MARKET_DATA_TIMEOUT", "8")),
    # Most bars one chart request returns (5000 1m bars is about 3.5 days).
    "MAX_CANDLES": int(env("MARKET_DATA_MAX_CANDLES", "5000")),
    # Kept in the historical repository. Other timeframes are built from these when read.
    "STORED_TIMEFRAMES": env_list("MARKET_DATA_STORED_TIMEFRAMES", "1m,5m,15m,30m,1H,4H,1D,1W,1M"),
    # Built from stored 1m bars rather than requested separately (daily and up keep the provider's own
    # session boundaries, so they are fetched natively).
    "ROLLUP_TIMEFRAMES": env_list("MARKET_DATA_ROLLUP_TIMEFRAMES", "5m,15m,30m,1H,4H"),
    # A chart request waits for at most this many missing bars to be fetched; larger gaps are returned
    # partially and filled in the background.
    "SYNC_FETCH_MAX_BARS": int(env("MARKET_DATA_SYNC_FETCH_MAX_BARS", "6000")),
    # Timeframes that aren't stored (1s, and those built from it) are read straight from the provider:
    # at most this many requests per chart load (30 × 1000 1s bars fills 1000 30s bars).
    "PASSTHROUGH_MAX_PAGES": int(env("MARKET_DATA_PASSTHROUGH_MAX_PAGES", "30")),
    # Bars per background job (longer ranges are split).
    "JOB_MAX_BARS": int(env("MARKET_DATA_JOB_MAX_BARS", "50000")),
    # Days to keep per timeframe, e.g. "1s=7". Unlisted timeframes are kept forever.
    "RETENTION_DAYS": {
        k.strip(): int(v) for k, v in (item.split("=", 1) for item in env_list("MARKET_DATA_RETENTION_DAYS") if "=" in item)
    },
    "CREDENTIALS_KEY": env("MARKET_DATA_CREDENTIALS_KEY"),
    # Live feeds
    "STALE_FEED_SECONDS": int(env("MARKET_DATA_STALE_SECONDS", "30")),
    "FAILOVER_AFTER_SECONDS": int(env("MARKET_DATA_FAILOVER_SECONDS", "60")),
    "QUOTE_FRESH_SECONDS": 30,
    # WebSockets
    "WS_MAX_SUBSCRIPTIONS": int(env("MARKET_DATA_WS_MAX_SUBSCRIPTIONS", "20")),
    "WS_REQUIRE_AUTH": env_bool("MARKET_DATA_WS_REQUIRE_AUTH", False),
    # A close-to-close move larger than this fraction is flagged as an outlier (kept, not dropped).
    "OUTLIER_THRESHOLDS": {"crypto": 0.25, "forex": 0.05, "commodity": 0.1, "index": 0.1, "stock": 0.25, "synthetic": 0.25},
}

# --------------------------------------------------------------------------- SaysNews (apps/saysnews)
# Defaults only: sources, events and per-source or per-event polling windows are rows in the admin.

SAYSNEWS = {
    "HTTP_TIMEOUT_SECONDS": float(env("SAYSNEWS_HTTP_TIMEOUT_SECONDS", "10")),
    # Release calendars: how far ahead to load, and how often to refresh them.
    "SCHEDULE_DAYS_AHEAD": int(env("SAYSNEWS_SCHEDULE_DAYS_AHEAD", "90")),
    "SCHEDULE_REFRESH_SECONDS": int(env("SAYSNEWS_SCHEDULE_REFRESH_SECONDS", str(6 * 60 * 60))),
    # Used for a release whose event and source have no PollingWindow row.
    "DEFAULT_WINDOW": {
        "lead_seconds": int(env("SAYSNEWS_WINDOW_LEAD_SECONDS", "60")),
        "interval_seconds": int(env("SAYSNEWS_WINDOW_INTERVAL_SECONDS", "3")),
        "timeout_seconds": int(env("SAYSNEWS_WINDOW_TIMEOUT_SECONDS", str(30 * 60))),
    },
}

# --------------------------------------------------------------------------- live (Channels) and jobs (Celery)

CHANNEL_LAYERS = {
    "default": (
        {"BACKEND": "channels_redis.core.RedisChannelLayer", "CONFIG": {"hosts": [REDIS_URL], "capacity": 1500, "expiry": 30}}
        if REDIS_URL
        else {"BACKEND": "channels.layers.InMemoryChannelLayer"}
    )
}

CELERY_BROKER_URL = env("CELERY_BROKER_URL", REDIS_URL)
CELERY_RESULT_BACKEND = None
CELERY_TASK_IGNORE_RESULT = True
CELERY_TASK_ACKS_LATE = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_TIMEZONE = "UTC"
CELERY_BEAT_SCHEDULE = {
    "marketdata-dispatch-jobs": {"task": "marketdata.dispatch_jobs", "schedule": 30.0},
    "marketdata-plan-preload": {"task": "marketdata.plan_preload", "schedule": 15 * 60.0},
    "marketdata-roll-up": {"task": "marketdata.roll_up", "schedule": 5 * 60.0},
    "marketdata-scan-gaps": {"task": "marketdata.scan_gaps", "schedule": 60 * 60.0},
    "marketdata-refresh-coverage": {"task": "marketdata.refresh_coverage", "schedule": 60 * 60.0},
    "marketdata-retention": {"task": "marketdata.apply_retention", "schedule": 24 * 60 * 60.0},
    "marketdata-sync-symbols": {"task": "marketdata.sync_symbols", "schedule": 24 * 60 * 60.0},
    # SaysNews: each source's own interval decides when it is due (Source.collection_interval_seconds).
    "saysnews-dispatch-latest": {"task": "saysnews.dispatch_latest", "schedule": 60.0},
    "saysnews-refresh-schedules": {"task": "saysnews.refresh_schedules", "schedule": float(SAYSNEWS["SCHEDULE_REFRESH_SECONDS"])},
}
# Without a broker, queued jobs wait for `manage.py run_jobs`.
MARKET_DATA["USE_CELERY"] = bool(CELERY_BROKER_URL) and not env_bool("MARKET_DATA_DISABLE_CELERY", False)

# --------------------------------------------------------------------------- i18n / static

LANGUAGE_CODE = "en-gb"
TIME_ZONE = "UTC"  # stored times are UTC (SRS §6.2); display zones are a user preference
USE_I18N = True
USE_TZ = True

# Static files (the admin's CSS/JS) are served by WhiteNoise from the API process itself; uvicorn and
# gunicorn don't serve them. In production they come from STATIC_ROOT (`collectstatic`, done in the
# Dockerfile) with hashed, compressed, long-cached names. In DEBUG they are read straight from the apps,
# so nothing goes stale after a Django upgrade or a code change.
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
# Uploaded files (journal screenshots). Never served as public static files: the API hands them out
# only to their owner (apps/journal/views.py ScreenshotImage). In Docker, MEDIA_ROOT is a volume.
# Object storage (S3 and alike) can replace the default backend here without code changes.
MEDIA_ROOT = Path(env("MEDIA_ROOT", str(BASE_DIR / "media")))
MEDIA_URL = "/media/"
# Sources new backtesting sessions may use (deep history; live-only sources don't reach far enough back).
BACKTESTING_PROVIDERS = env_list("BACKTESTING_PROVIDERS", "dukascopy,ctrader")
JOURNAL_MAX_IMAGE_BYTES = int(env("JOURNAL_MAX_IMAGE_BYTES", str(8 * 1024 * 1024)))
DATA_UPLOAD_MAX_MEMORY_SIZE = JOURNAL_MAX_IMAGE_BYTES + 1024 * 1024
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}
WHITENOISE_USE_FINDERS = DEBUG
WHITENOISE_AUTOREFRESH = DEBUG
WHITENOISE_MANIFEST_STRICT = False  # a missing manifest entry falls back to the plain name instead of a 500

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    # Secrets in request URLs (FRED's api_key) are masked before anything is written.
    "filters": {"redact_secrets": {"()": "apps.core.logfilters.RedactSecrets"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain", "filters": ["redact_secrets"]}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", "INFO")},
}
