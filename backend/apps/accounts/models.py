"""
Accounts (SRS §2.2 backend: authentication, profile, user preferences).

Users sign in with their email address; there is no separate username.
"""

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create(self, email: str, password: str | None, **extra):
        if not email:
            raise ValueError("Users need an email address.")
        user = self.model(email=self.normalize_email(email).lower(), **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email: str, password: str | None = None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create(email, password, **extra)

    def create_superuser(self, email: str, password: str | None = None, **extra):
        extra.update(is_staff=True, is_superuser=True)
        return self._create(email, password, **extra)

    def get_by_natural_key(self, email: str):
        return self.get(email__iexact=email)


class User(AbstractBaseUser, PermissionsMixin):
    email = models.EmailField(max_length=254, unique=True)
    name = models.CharField(max_length=50)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = "email"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS = ["name"]

    class Meta:
        constraints = [models.UniqueConstraint(Lower("email"), name="accounts_user_email_ci_unique")]

    def __str__(self) -> str:
        return self.email


class Preferences(models.Model):
    """
    Settings that belong to the person, not to one workspace: theme, time zone, the drawing
    preferences (colours, templates, favourite tools) and indicator favourites, and which
    workspace to open. The JSON parts mirror the frontend's drawingPrefs / indicatorPrefs slices.
    """

    class Theme(models.TextChoices):
        DARK = "dark"
        LIGHT = "light"

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="preferences", primary_key=True)
    theme = models.CharField(max_length=10, choices=Theme.choices, default=Theme.DARK)
    timezone = models.CharField(max_length=64, default="UTC")
    drawing_prefs = models.JSONField(default=dict, blank=True)
    indicator_prefs = models.JSONField(default=dict, blank=True)
    active_workspace = models.ForeignKey("workspaces.Workspace", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "preferences"

    def __str__(self) -> str:
        return f"Preferences for {self.user}"

    @classmethod
    def for_user(cls, user: User) -> "Preferences":
        prefs, _ = cls.objects.get_or_create(user=user)
        return prefs
