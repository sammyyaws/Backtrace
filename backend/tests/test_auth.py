import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Preferences, User

from .conftest import PASSWORD, login

pytestmark = pytest.mark.django_db


def register(client, **overrides):
    body = {"name": "Sam", "email": "sam@example.com", "password": PASSWORD, **overrides}
    return client.post("/api/auth/register/", body, format="json")


class TestRegister:
    def test_creates_account_and_logs_in(self, client):
        response = register(client, email="Sam@Example.com")
        assert response.status_code == 201
        assert response.json()["user"]["email"] == "sam@example.com"  # stored lower-case
        assert response.cookies["bt_access"]["httponly"]
        assert response.cookies["bt_refresh"]["httponly"]
        assert response.cookies["bt_refresh"]["path"] == "/api/auth/"
        assert "access" not in response.json()  # tokens never appear in the body
        user = User.objects.get(email="sam@example.com")
        assert Preferences.objects.filter(user=user).exists()
        assert client.get("/api/auth/me/").json()["user"]["name"] == "Sam"

    def test_duplicate_email_is_a_field_error(self, client, user):
        response = register(client, email="SAM@example.com")
        assert response.status_code == 400
        assert response.json() == {"email": ["An account with this email already exists."]}

    @pytest.mark.parametrize(
        ("password", "fragment"),
        [("short1", "too short"), ("onlyletters", "letter and one number"), ("12345678", "letter and one number")],
    )
    def test_password_rules(self, client, password, fragment):
        response = register(client, password=password)
        assert response.status_code == 400
        assert any(fragment in m for m in response.json()["password"])

    def test_name_needs_two_characters(self, client):
        assert register(client, name=" S ").json()["name"]


class TestLogin:
    def test_wrong_password_is_a_form_level_message(self, client, user):
        response = client.post("/api/auth/login/", {"email": user.email, "password": "nope12345"}, format="json")
        assert response.status_code == 401
        assert response.json() == {"detail": "The email or password is incorrect."}
        assert "bt_access" not in response.cookies

    def test_email_is_case_insensitive(self, client, user):
        login(client, "SAM@EXAMPLE.COM")

    def test_inactive_user_cannot_log_in(self, client, user):
        user.is_active = False
        user.save()
        response = client.post("/api/auth/login/", {"email": user.email, "password": PASSWORD}, format="json")
        assert response.status_code == 401

    def test_remember_me_controls_the_refresh_cookie_lifetime(self, user):
        kept = login(APIClient(), user.email, remember=True)
        assert int(kept.cookies["bt_refresh"]["max-age"]) > 86400
        session = login(APIClient(), user.email, remember=False)
        assert session.cookies["bt_refresh"]["max-age"] == ""  # ends with the browser session

    def test_protected_endpoint_without_login_is_401(self, client):
        assert client.get("/api/auth/me/").status_code == 401


class TestRefreshAndLogout:
    def test_refresh_rotates_and_revokes_the_old_token(self, auth_client):
        old = auth_client.cookies["bt_refresh"].value
        response = auth_client.post("/api/auth/token/refresh/")
        assert response.status_code == 200
        new = response.cookies["bt_refresh"].value
        assert new != old
        # Reusing the old refresh token fails (it was blacklisted).
        stale = APIClient()
        stale.cookies["bt_refresh"] = old
        assert stale.post("/api/auth/token/refresh/").status_code == 401

    def test_refresh_keeps_the_remember_choice(self, user):
        c = APIClient()
        login(c, user.email, remember=False)
        response = c.post("/api/auth/token/refresh/")
        assert response.cookies["bt_refresh"]["max-age"] == ""

    def test_refresh_without_cookie_is_401_and_clears_cookies(self, client):
        response = client.post("/api/auth/token/refresh/")
        assert response.status_code == 401
        assert response.json() == {"detail": "Your session has ended. Log in again."}

    def test_logout_revokes_and_clears(self, auth_client):
        refresh = auth_client.cookies["bt_refresh"].value
        response = auth_client.post("/api/auth/logout/")
        assert response.status_code == 204
        assert response.cookies["bt_access"].value == ""
        stale = APIClient()
        stale.cookies["bt_refresh"] = refresh
        assert stale.post("/api/auth/token/refresh/").status_code == 401


class TestCsrf:
    def test_login_needs_the_csrf_token(self, user):
        c = APIClient(enforce_csrf_checks=True)
        body = {"email": user.email, "password": PASSWORD}
        assert c.post("/api/auth/login/", body, format="json").status_code == 403
        c.get("/api/auth/csrf/")
        token = c.cookies["csrftoken"].value
        assert c.post("/api/auth/login/", body, format="json", HTTP_X_CSRFTOKEN=token).status_code == 200

    def test_cookie_authenticated_changes_need_the_csrf_token(self, user):
        c = APIClient(enforce_csrf_checks=True)
        c.get("/api/auth/csrf/")
        token = c.cookies["csrftoken"].value
        c.post("/api/auth/login/", {"email": user.email, "password": PASSWORD}, format="json", HTTP_X_CSRFTOKEN=token)
        token = c.cookies["csrftoken"].value  # Django rotates the token on login responses
        assert c.get("/api/workspaces/").status_code == 200  # reads don't need it
        assert c.post("/api/workspaces/", {"name": "A"}, format="json").status_code == 403
        assert c.post("/api/workspaces/", {"name": "A"}, format="json", HTTP_X_CSRFTOKEN=token).status_code == 201

    def test_bearer_header_requests_skip_csrf(self, user):
        from rest_framework_simplejwt.tokens import RefreshToken

        c = APIClient(enforce_csrf_checks=True)
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(user).access_token}")
        assert c.post("/api/workspaces/", {"name": "A"}, format="json").status_code == 201


class TestAccount:
    def test_invalid_access_cookie_does_not_break_public_endpoints(self, client):
        client.cookies["bt_access"] = "garbage"
        assert client.get("/api/instruments/").status_code == 200
        assert client.get("/api/auth/me/").status_code == 401

    def test_rename(self, auth_client):
        response = auth_client.patch("/api/auth/me/", {"name": "Samuel", "email": "x@y.z"}, format="json")
        assert response.json()["user"] == {**response.json()["user"], "name": "Samuel", "email": "sam@example.com"}

    def test_password_change_logs_out_other_devices(self, user, auth_client):
        other_device = APIClient()
        login(other_device, user.email)
        response = auth_client.post("/api/auth/password/", {"current_password": PASSWORD, "new_password": "newchart99"}, format="json")
        assert response.status_code == 200
        assert other_device.post("/api/auth/token/refresh/").status_code == 401
        assert auth_client.post("/api/auth/token/refresh/").status_code == 200  # this device got fresh tokens
        login(APIClient(), user.email, password="newchart99")

    def test_wrong_current_password(self, auth_client):
        response = auth_client.post("/api/auth/password/", {"current_password": "x", "new_password": "newchart99"}, format="json")
        assert response.json() == {"current_password": ["Your current password is incorrect."]}

    def test_delete_account_needs_password_and_removes_data(self, auth_client, user):
        auth_client.post("/api/workspaces/", {"name": "Mine"}, format="json")
        assert auth_client.delete("/api/auth/me/", {"password": "wrong"}, format="json").status_code == 400
        assert auth_client.delete("/api/auth/me/", {"password": PASSWORD}, format="json").status_code == 204
        assert not User.objects.filter(pk=user.pk).exists()

    def test_login_is_rate_limited(self, client, user, monkeypatch):
        from rest_framework.throttling import ScopedRateThrottle

        monkeypatch.setattr(ScopedRateThrottle, "THROTTLE_RATES", {**ScopedRateThrottle.THROTTLE_RATES, "auth": "3/min"})
        body = {"email": user.email, "password": "bad12345"}
        codes = [client.post("/api/auth/login/", body, format="json").status_code for _ in range(4)]
        assert codes[-1] == 429


class TestPreferences:
    def test_get_defaults_and_update(self, auth_client):
        assert auth_client.get("/api/preferences/").json()["theme"] == "dark"
        body = {"theme": "light", "timezone": "Africa/Accra", "drawing_prefs": {"favorites": ["trendline"]}}
        data = auth_client.patch("/api/preferences/", body, format="json").json()
        assert data["theme"] == "light" and data["drawing_prefs"] == {"favorites": ["trendline"]}

    def test_validation(self, auth_client):
        response = auth_client.patch("/api/preferences/", {"timezone": "Mars/Base", "drawing_prefs": []}, format="json")
        assert response.status_code == 400
        assert set(response.json()) == {"timezone", "drawing_prefs"}

    def test_active_workspace_must_be_your_own(self, auth_client, other_client):
        from apps.workspaces.models import Workspace

        other_client.post("/api/workspaces/", {"id": "theirs", "name": "Theirs"}, format="json")
        theirs = Workspace.objects.get(key="theirs")
        response = auth_client.patch("/api/preferences/", {"active_workspace": theirs.pk}, format="json")
        assert response.status_code == 400


def test_api_urls_work_without_the_trailing_slash(client, user):
    """Next.js strips trailing slashes when it proxies /api/*."""
    response = client.post("/api/auth/login", {"email": user.email, "password": PASSWORD}, format="json")
    assert response.status_code == 200
    assert client.get("/api/auth/me").status_code == 200
    assert client.get("/api/instruments/binance:BTCUSDT").json()["symbol"] == "BTCUSD"
