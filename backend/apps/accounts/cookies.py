"""
Setting and clearing the auth cookies.

  bt_access   short-lived access JWT, sent to every /api/ request      httpOnly
  bt_refresh  refresh JWT, sent only to /api/auth/                       httpOnly
  csrftoken   Django's CSRF token, readable by the page (double submit)

"Keep me logged in" makes the refresh cookie persistent (REFRESH_TOKEN_DAYS); otherwise it is a
browser-session cookie holding a one-day token.
"""

from django.conf import settings
from django.middleware.csrf import get_token
from rest_framework_simplejwt.tokens import RefreshToken

CFG = settings.AUTH_COOKIE


def issue_tokens(user, remember: bool) -> RefreshToken:
    refresh = RefreshToken.for_user(user)
    refresh["remember"] = bool(remember)
    if not remember:
        refresh.set_exp(lifetime=CFG["SHORT_REFRESH_LIFETIME"])
    return refresh


def set_auth_cookies(response, request, refresh: RefreshToken) -> None:
    remember = bool(refresh.get("remember", False))
    common = {"httponly": True, "secure": CFG["SECURE"], "samesite": CFG["SAMESITE"], "domain": CFG["DOMAIN"]}
    response.set_cookie(
        CFG["ACCESS"],
        str(refresh.access_token),
        max_age=int(settings.SIMPLE_JWT["ACCESS_TOKEN_LIFETIME"].total_seconds()),
        path=CFG["ACCESS_PATH"],
        **common,
    )
    response.set_cookie(
        CFG["REFRESH"],
        str(refresh),
        max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()) if remember else None,
        path=CFG["REFRESH_PATH"],
        **common,
    )
    get_token(request)  # make sure a CSRF cookie goes out with the response
    response["Cache-Control"] = "no-store"


def clear_auth_cookies(response) -> None:
    response.delete_cookie(CFG["ACCESS"], path=CFG["ACCESS_PATH"], domain=CFG["DOMAIN"], samesite=CFG["SAMESITE"])
    response.delete_cookie(CFG["REFRESH"], path=CFG["REFRESH_PATH"], domain=CFG["DOMAIN"], samesite=CFG["SAMESITE"])
