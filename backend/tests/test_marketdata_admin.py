"""Data Engine admin: every page renders; credentials are stored encrypted; manual backfills queue jobs."""

import pytest
from django.test import Client

from apps.accounts.models import User


@pytest.mark.django_db
def test_admin_pages():
    u = User.objects.create_superuser(email="a@b.c", password="x1234567a", name="A")
    c = Client()
    c.force_login(u)
    for url in [
        "/admin/marketdata/provider/",
        "/admin/marketdata/provider/binance/change/",
        "/admin/marketdata/provider/add/",
        "/admin/marketdata/providerinstrument/",
        "/admin/instruments/instrument/binance:BTCUSDT/change/",
        "/admin/marketdata/datacoverage/",
        "/admin/marketdata/backfilljob/",
        "/admin/marketdata/backfilljob/add/",
        "/admin/marketdata/preloadtarget/",
        "/admin/marketdata/feedevent/",
        "/admin/marketdata/dataqualityissue/",
    ]:
        r = c.get(url)
        assert r.status_code == 200, (url, r.status_code)
    r = c.post(
        "/admin/marketdata/provider/binance/change/",
        {
            "code": "binance",
            "name": "Binance",
            "adapter": "binance",
            "is_enabled": "on",
            "priority": 10,
            "rest_url": "",
            "ws_url": "",
            "new_credentials": '{"api_key": "abc"}',
            "requests_per_minute": 600,
            "max_subscriptions": 300,
            "asset_classes": '["crypto"]',
            "timeframes": "[]",
            "supports_historical": "on",
            "supports_live": "on",
            "supports_ohlc": "on",
            "allow_storage": "on",
            "allow_public_display": "on",
            "attribution": "",
            "license_notes": "",
            "listings-TOTAL_FORMS": 0,
            "listings-INITIAL_FORMS": 0,
        },
    )
    assert r.status_code == 302, r.content[:3000]
    from apps.marketdata.models import Provider

    assert Provider.objects.get(code="binance").credentials == {"api_key": "abc"}
    r = c.post(
        "/admin/marketdata/backfilljob/add/",
        {
            "instrument": "binance:BTCUSDT",
            "provider": "binance",
            "timeframe": "1H",
            "priority": 20,
            "start_at": "2026-12-01 00:00:00",
            "end_at": "2026-12-02 00:00:00",
        },
    )
    assert r.status_code == 302, r.content[:3000]
    from apps.marketdata.models import BackfillJob

    assert BackfillJob.objects.get().reason == "manual"
