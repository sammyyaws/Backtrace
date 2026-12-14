"""
JWT authentication from the httpOnly access cookie (or an Authorization: Bearer header).

- Cookie requests that change data must pass the CSRF check (see apps/core/csrf.py).
- An expired or invalid cookie is treated as "not logged in" rather than an error, so public
  endpoints (instruments, login) keep working; protected endpoints still answer 401, which tells
  the frontend to call /api/auth/token/refresh/ and retry.
"""

from django.conf import settings
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

from apps.core.csrf import enforce_csrf


class CookieJWTAuthentication(JWTAuthentication):
    def authenticate(self, request):
        header = self.get_header(request)
        if header is not None:
            return super().authenticate(request)

        raw = request.COOKIES.get(settings.AUTH_COOKIE["ACCESS"])
        if not raw:
            return None
        try:
            token = self.get_validated_token(raw.encode())
            user = self.get_user(token)
        except (InvalidToken, TokenError, AuthenticationFailed):
            return None
        enforce_csrf(request)
        return user, token
