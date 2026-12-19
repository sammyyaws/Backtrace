import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import User

PASSWORD = "chart1234"


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()  # throttle counters and cached candles must not leak between tests
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _plain_static_files(settings):
    # Production storage needs `collectstatic` output (hashed names); tests render admin pages without it.
    settings.STORAGES = {**settings.STORAGES, "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"}}


@pytest.fixture
def placeholders(db):
    """Unavailable instruments (no data provider), as the old catalog listed them."""
    from apps.instruments.catalog import _pending
    from apps.instruments.models import Instrument

    for row in (_pending("EURUSD", "Euro / US Dollar", "forex", 5), _pending("XAUUSD", "Gold / US Dollar", "commodity", 2)):
        Instrument.objects.update_or_create(id=row["id"], defaults=row)


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture
def make_user(db):
    def make(email="sam@example.com", name="Sam", password=PASSWORD):
        return User.objects.create_user(email=email, password=password, name=name)

    return make


@pytest.fixture
def user(make_user):
    return make_user()


def login(client: APIClient, email: str, password: str = PASSWORD, remember: bool = True):
    response = client.post("/api/auth/login/", {"email": email, "password": password, "remember": remember}, format="json")
    assert response.status_code == 200, response.content
    return response


@pytest.fixture
def auth_client(user):
    """A client logged in through the real login endpoint (cookies set by the server)."""
    c = APIClient()
    login(c, user.email)
    return c


@pytest.fixture
def other_client(make_user):
    other = make_user(email="other@example.com", name="Other")
    c = APIClient()
    login(c, other.email)
    return c


# ---------------------------------------------------------------- market data


@pytest.fixture
def frozen(monkeypatch):
    """Freeze time.time() at marketdata_fakes.NOW (a Wednesday, 12:00:30 UTC)."""
    from tests.marketdata_fakes import NOW

    class Clock:  # a callable object, not a function: classes keeping `time.time` as an attribute (DRF throttles) mustn't bind it
        def __call__(self):
            return float(NOW)

    monkeypatch.setattr("time.time", Clock())
    return NOW


@pytest.fixture
def fake_binance(db, frozen):
    """The seeded `binance` provider served by FakeAdapter instead of the network."""
    from apps.marketdata.providers import registry
    from tests.marketdata_fakes import FakeAdapter

    FakeAdapter.calls, FakeAdapter.quotes, FakeAdapter.fail = [], {}, False
    registry.register("binance", FakeAdapter)
    yield FakeAdapter
    registry._overrides.clear()
    registry.clear_cache()


@pytest.fixture
def staff_client(make_user):
    staff = make_user(email="staff@example.com", name="Staff")
    staff.is_staff = True
    staff.save()
    c = APIClient()
    login(c, staff.email)
    return c


@pytest.fixture
def market(monkeypatch, db):
    """Instruments for BTC, ETH and USDJPY, and market data from tests/fake_market.py."""
    from apps.backtesting import engine
    from apps.instruments.models import Instrument

    from .fake_market import BTC, ETH, USDJPY, FakeMarket

    for iid, symbol, cls, tick in [
        (BTC, "BTCUSD", "crypto", "0.01"),
        (ETH, "ETHUSD", "crypto", "0.01"),
        (USDJPY, "USDJPY", "forex", "0.001"),
    ]:
        Instrument.objects.update_or_create(
            id=iid,
            defaults={
                "symbol": symbol, "provider_symbol": iid.split(":")[1], "name": symbol, "asset_class": cls,
                "exchange": iid.split(":")[0], "provider": iid.split(":")[0], "price_precision": 3, "tick_size": tick,
                "trading_session": "24x7", "status": "active",
            },
        )  # fmt: skip
    from django.conf import settings

    monkeypatch.setattr(settings, "BACKTESTING_PROVIDERS", sorted({i.split(":")[0] for i in (BTC, ETH, USDJPY)}))
    fake = FakeMarket()
    monkeypatch.setattr(engine.market, "get_candles", fake.get_candles)
    monkeypatch.setattr(engine.market, "max_candles", lambda: 5000)
    return fake
