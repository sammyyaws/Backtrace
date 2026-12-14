from django.contrib.auth import password_validation
from rest_framework import serializers

from apps.core.validators import BoundedJSONField

from .models import Preferences, User

DUPLICATE_EMAIL = "An account with this email already exists."


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["id", "name", "email", "date_joined"]
        read_only_fields = ["id", "email", "date_joined"]

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if len(value) < 2:
            raise serializers.ValidationError("Your name needs at least 2 characters.")
        return value


class RegisterSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=50, trim_whitespace=True)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(max_length=128, write_only=True, trim_whitespace=False)

    def validate_name(self, value: str) -> str:
        if len(value) < 2:
            raise serializers.ValidationError("Your name needs at least 2 characters.")
        return value

    def validate_email(self, value: str) -> str:
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError(DUPLICATE_EMAIL)
        return value

    def validate(self, attrs):
        # Run Django's password validators with the user's details (catches "password = my name").
        candidate = User(email=attrs["email"], name=attrs["name"])
        try:
            password_validation.validate_password(attrs["password"], user=candidate)
        except Exception as exc:  # django.core.exceptions.ValidationError
            raise serializers.ValidationError({"password": list(getattr(exc, "messages", [str(exc)]))}) from exc
        return attrs

    def create(self, validated):
        user = User.objects.create_user(email=validated["email"], password=validated["password"], name=validated["name"])
        Preferences.for_user(user)
        return user


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(max_length=128, trim_whitespace=False)
    remember = serializers.BooleanField(default=True)


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(max_length=128, trim_whitespace=False)
    new_password = serializers.CharField(max_length=128, trim_whitespace=False)

    def validate_current_password(self, value: str) -> str:
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Your current password is incorrect.")
        return value

    def validate_new_password(self, value: str) -> str:
        password_validation.validate_password(value, user=self.context["request"].user)
        return value


class PreferencesSerializer(serializers.ModelSerializer):
    drawing_prefs = BoundedJSONField(max_bytes=256 * 1024, required=False)
    indicator_prefs = BoundedJSONField(max_bytes=32 * 1024, required=False)

    class Meta:
        model = Preferences
        fields = ["theme", "timezone", "drawing_prefs", "indicator_prefs", "active_workspace", "updated_at"]
        read_only_fields = ["updated_at"]

    def validate_timezone(self, value: str) -> str:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise serializers.ValidationError("Unknown time zone.") from exc
        return value

    def validate_active_workspace(self, value):
        if value is not None and value.owner_id != self.context["request"].user.id:
            raise serializers.ValidationError("Workspace not found.")
        return value
