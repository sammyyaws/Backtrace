"""
Auth endpoints (SRS §8.1).

  GET    /api/auth/csrf/            set the CSRF cookie (call once before the first POST)
  POST   /api/auth/register/        create an account and log in
  POST   /api/auth/login/           log in
  POST   /api/auth/token/refresh/   new access token from the refresh cookie (rotates the refresh token)
  POST   /api/auth/logout/          revoke the refresh token and clear the cookies
  GET    /api/auth/me/              the logged-in user        PATCH: change name   DELETE: delete account
  POST   /api/auth/password/        change password (logs out other devices)
  GET    /api/preferences/          per-user settings          PATCH: update them

Login, register and logout check CSRF themselves (they run without an authenticated user).
"""

from django.conf import settings
from django.contrib.auth import authenticate
from django.db import transaction
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.token_blacklist.models import OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.csrf import enforce_csrf

from .cookies import clear_auth_cookies, issue_tokens, set_auth_cookies
from .models import Preferences, User
from .serializers import LoginSerializer, PasswordChangeSerializer, PreferencesSerializer, RegisterSerializer, UserSerializer

BAD_LOGIN = "The email or password is incorrect."
SESSION_ENDED = "Your session has ended. Log in again."


class PublicAuthView(APIView):
    """Runs without authentication; enforces CSRF on POST; limited by the 'auth' throttle."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        enforce_csrf(request)


@method_decorator(ensure_csrf_cookie, name="get")
class CsrfView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    @extend_schema(summary="Set the CSRF cookie", responses={204: None})
    def get(self, request):
        return Response(status=status.HTTP_204_NO_CONTENT)


class RegisterView(PublicAuthView):
    @extend_schema(summary="Create an account", request=RegisterSerializer, responses={201: UserSerializer})
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            user = serializer.save()
        response = Response({"user": UserSerializer(user).data}, status=status.HTTP_201_CREATED)
        set_auth_cookies(response, request, issue_tokens(user, remember=True))
        return response


class LoginView(PublicAuthView):
    @extend_schema(summary="Log in", request=LoginSerializer, responses={200: UserSerializer})
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = authenticate(request, username=data["email"].strip().lower(), password=data["password"])
        if user is None or not user.is_active:
            return Response({"detail": BAD_LOGIN}, status=status.HTTP_401_UNAUTHORIZED)
        response = Response({"user": UserSerializer(user).data})
        set_auth_cookies(response, request, issue_tokens(user, remember=data["remember"]))
        return response


class RefreshView(APIView):
    """Exchange the refresh cookie for new tokens. The old refresh token is blacklisted (rotation)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    @extend_schema(summary="Refresh the access token", request=None, responses={200: UserSerializer})
    def post(self, request):
        enforce_csrf(request)
        raw = request.COOKIES.get(settings.AUTH_COOKIE["REFRESH"]) or request.data.get("refresh")
        if not raw:
            return self._fail()
        try:
            old = RefreshToken(raw)  # checks signature, expiry and the blacklist
            user = User.objects.get(pk=old[settings.SIMPLE_JWT.get("USER_ID_CLAIM", "user_id")], is_active=True)
            old.blacklist()
        except (TokenError, User.DoesNotExist, KeyError):
            return self._fail()
        response = Response({"user": UserSerializer(user).data})
        set_auth_cookies(response, request, issue_tokens(user, remember=bool(old.get("remember", False))))
        return response

    def _fail(self):
        response = Response({"detail": SESSION_ENDED}, status=status.HTTP_401_UNAUTHORIZED)
        clear_auth_cookies(response)
        return response


class LogoutView(APIView):
    authentication_classes: list = []
    permission_classes = [AllowAny]

    @extend_schema(summary="Log out", request=None, responses={204: None})
    def post(self, request):
        enforce_csrf(request)
        raw = request.COOKIES.get(settings.AUTH_COOKIE["REFRESH"]) or request.data.get("refresh")
        if raw:
            try:
                RefreshToken(raw).blacklist()
            except TokenError:
                pass  # already expired or revoked: nothing to do
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_auth_cookies(response)
        return response


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(summary="Current user", responses={200: UserSerializer})
    def get(self, request):
        return Response({"user": UserSerializer(request.user).data})

    @extend_schema(summary="Update the current user", request=UserSerializer, responses={200: UserSerializer})
    def patch(self, request):
        serializer = UserSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"user": serializer.data})

    @extend_schema(summary='Delete the account and all its data (body: {"password": ...})', request=None, responses={204: None})
    def delete(self, request):
        password = request.data.get("password", "")
        if not request.user.check_password(password):
            return Response({"password": ["Enter your password to delete your account."]}, status=status.HTTP_400_BAD_REQUEST)
        request.user.delete()  # cascades to workspaces, drawings, indicators, watchlists, preferences
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_auth_cookies(response)
        return response


class PasswordChangeView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    @extend_schema(summary="Change password", request=PasswordChangeSerializer, responses={200: UserSerializer})
    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = request.user
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        # Log out every other device: revoke all of this user's refresh tokens, then issue fresh ones here.
        for token in OutstandingToken.objects.filter(user=user):
            try:
                RefreshToken(token.token).blacklist()
            except TokenError:
                pass
        response = Response({"user": UserSerializer(user).data})
        set_auth_cookies(response, request, issue_tokens(user, remember=True))
        return response


class PreferencesView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(summary="Get preferences", responses={200: PreferencesSerializer})
    def get(self, request):
        return Response(PreferencesSerializer(Preferences.for_user(request.user), context={"request": request}).data)

    @extend_schema(summary="Update preferences", request=PreferencesSerializer, responses={200: PreferencesSerializer})
    def patch(self, request):
        serializer = PreferencesSerializer(
            Preferences.for_user(request.user), data=request.data, partial=True, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
