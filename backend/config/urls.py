"""
API routes. Everything lives under /api/ so the Next.js site can proxy one path to Django.

  /api/auth/...           accounts (apps/accounts)
  /api/preferences/       per-user settings
  /api/instruments/...    instrument catalog
  /api/watchlists/...     watchlists
  /api/workspaces/...     workspaces, charts, indicators, drawings
  /api/market-data/...    candles
  /api/health/            liveness check
  /api/schema/, /api/docs/  OpenAPI schema and interactive docs
  /admin/                 Django admin
"""

from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.accounts.urls import auth_urlpatterns
from apps.accounts.views import PreferencesView
from apps.core.views import health

admin.site.site_header = "SaysTicks admin"
admin.site.site_title = "SaysTicks admin"
admin.site.index_title = "MRSAYS Technologies"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health, name="health"),
    path("api/auth/", include(auth_urlpatterns)),
    path("api/preferences/", PreferencesView.as_view(), name="preferences"),
    path("api/instruments/", include("apps.instruments.urls")),
    path("api/watchlists/", include("apps.watchlists.urls")),
    path("api/workspaces/", include("apps.workspaces.urls")),
    path("api/market-data/", include("apps.marketdata.urls")),
    path("api/backtesting/", include("apps.backtesting.urls")),
    path("api/journal/", include("apps.journal.urls")),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
]
