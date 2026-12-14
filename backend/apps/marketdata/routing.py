"""WebSocket routes and connection middleware (origin check, login cookie)."""

from urllib.parse import urlparse

from channels.db import database_sync_to_async
from channels.middleware import BaseMiddleware
from django.conf import settings
from django.contrib.auth.models import AnonymousUser
from django.urls import path

from .consumers import MarketDataConsumer

websocket_urlpatterns = [path("ws/market-data/", MarketDataConsumer.as_asgi())]


def _cookies(scope) -> dict[str, str]:
    for name, value in scope.get("headers", []):
        if name == b"cookie":
            out = {}
            for part in value.decode("latin-1").split(";"):
                if "=" in part:
                    k, v = part.strip().split("=", 1)
                    out[k] = v
            return out
    return {}


@database_sync_to_async
def _user_from_token(raw: str):
    from rest_framework.exceptions import AuthenticationFailed
    from rest_framework_simplejwt.authentication import JWTAuthentication
    from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

    auth = JWTAuthentication()
    try:
        return auth.get_user(auth.get_validated_token(raw.encode()))
    except (InvalidToken, TokenError, AuthenticationFailed):
        return AnonymousUser()


class CookieJWTAuthMiddleware(BaseMiddleware):
    """scope["user"] from the httpOnly access cookie (anonymous when absent or expired)."""

    async def __call__(self, scope, receive, send):
        raw = _cookies(scope).get(settings.AUTH_COOKIE["ACCESS"])
        scope["user"] = await _user_from_token(raw) if raw else AnonymousUser()
        return await super().__call__(scope, receive, send)


class OriginCheckMiddleware(BaseMiddleware):
    """Browsers always send Origin on WebSockets: accept our frontend's origins and our own hosts only,
    so other sites can't open sockets with a visitor's cookies. Non-browser clients send no Origin."""

    async def __call__(self, scope, receive, send):
        origin = dict(scope.get("headers", [])).get(b"origin")
        if origin is not None and not self.allowed(origin.decode("latin-1")):
            await send({"type": "websocket.close", "code": 4403})
            return None
        return await super().__call__(scope, receive, send)

    @staticmethod
    def allowed(origin: str) -> bool:
        if origin in settings.FRONTEND_ORIGINS:
            return True
        host = urlparse(origin).hostname or ""
        hosts = settings.ALLOWED_HOSTS
        return "*" in hosts or host in hosts or any(h.startswith(".") and (host == h[1:] or host.endswith(h)) for h in hosts)


def websocket_application():
    from channels.routing import URLRouter

    return OriginCheckMiddleware(CookieJWTAuthMiddleware(URLRouter(websocket_urlpatterns)))
