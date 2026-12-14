from django.db import transaction
from rest_framework import serializers

from apps.core.ids import CLIENT_ID_RE, new_id
from apps.instruments.models import Instrument

from .models import MAX_ITEMS, MAX_WATCHLISTS, Watchlist, WatchlistItem


class WatchlistItemSerializer(serializers.ModelSerializer):
    instrumentId = serializers.PrimaryKeyRelatedField(source="instrument", queryset=Instrument.objects.all())

    class Meta:
        model = WatchlistItem
        fields = ["id", "instrumentId", "position"]
        read_only_fields = ["id", "position"]


class WatchlistSerializer(serializers.ModelSerializer):
    """`instrumentIds` is the ordered list of instruments; writing it replaces the list's contents."""

    id = serializers.RegexField(CLIENT_ID_RE, source="key", required=False)
    instrumentIds = serializers.ListField(child=serializers.CharField(max_length=64), required=False, max_length=MAX_ITEMS)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    updatedAt = serializers.DateTimeField(source="updated_at", read_only=True)

    class Meta:
        model = Watchlist
        fields = ["id", "name", "position", "instrumentIds", "createdAt", "updatedAt"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["instrumentIds"] = instance.instrument_ids()
        return data

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give the watchlist a name.")
        return value

    def validate_id(self, value: str) -> str:
        if self.instance is not None and value != self.instance.key:
            raise serializers.ValidationError("A watchlist's id can't be changed.")
        user = self.context["request"].user
        if self.instance is None and Watchlist.objects.filter(owner=user, key=value).exists():
            raise serializers.ValidationError("You already have a watchlist with this id.")
        return value

    def validate_instrumentIds(self, value: list[str]) -> list[str]:  # noqa: N802 - API field name
        unique = list(dict.fromkeys(value))  # drop repeats, keep order
        known = set(Instrument.objects.filter(id__in=unique).values_list("id", flat=True))
        missing = [i for i in unique if i not in known]
        if missing:
            raise serializers.ValidationError(f"Unknown instrument: {', '.join(missing[:5])}.")
        return unique

    def validate(self, attrs):
        if self.instance is None and Watchlist.objects.filter(owner=self.context["request"].user).count() >= MAX_WATCHLISTS:
            raise serializers.ValidationError({"detail": f"You can have up to {MAX_WATCHLISTS} watchlists."})
        return attrs

    @transaction.atomic
    def create(self, validated):
        instrument_ids = validated.pop("instrumentIds", [])
        validated.setdefault("key", new_id())
        watchlist = Watchlist.objects.create(owner=self.context["request"].user, **validated)
        watchlist.replace_items(instrument_ids)
        return watchlist

    @transaction.atomic
    def update(self, instance, validated):
        instrument_ids = validated.pop("instrumentIds", None)
        validated.pop("key", None)
        instance = super().update(instance, validated)
        if instrument_ids is not None:
            instance.replace_items(instrument_ids)
            instance.save(update_fields=["updated_at"])
        return instance
