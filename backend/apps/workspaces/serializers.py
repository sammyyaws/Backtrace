"""
API shapes for workspaces, charts, indicators and drawings.

Field names are the frontend's (camelCase) so objects pass straight through. The server checks
types, sizes and ownership; the frontend's sanitisers handle the fine detail of styles and params
(see apps/core/validators.BoundedJSONField for why).
"""

import math
import re
import time

from rest_framework import serializers

from apps.core.ids import CLIENT_ID_RE
from apps.core.validators import BoundedJSONField, EpochMillisField
from apps.marketdata.timeframes import TIMEFRAMES
from apps.watchlists.models import Watchlist

from .models import Chart, Drawing, Indicator, Workspace

NAME_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,48}$")  # tool ids, indicator types, chart types
INSTRUMENT_RE = re.compile(r"^[A-Za-z0-9_:.\-]{1,64}$")
MAX_ANCHORS = 5000


def now_ms() -> int:
    return int(time.time() * 1000)


class ClientIdField(serializers.RegexField):
    def __init__(self, **kwargs):
        super().__init__(CLIENT_ID_RE, max_length=64, **kwargs)


# --------------------------------------------------------------------------- drawings


class DrawingSerializer(serializers.Serializer):
    """A drawing, shaped like the frontend's Drawing type (src/lib/drawing/types.ts)."""

    id = ClientIdField()
    tool = serializers.RegexField(NAME_RE)
    name = serializers.CharField(max_length=120, allow_blank=True, required=False, default="")
    instrumentId = serializers.RegexField(INSTRUMENT_RE)
    anchors = BoundedJSONField(kind=list, max_bytes=512 * 1024)
    style = BoundedJSONField(kind=dict, max_bytes=16 * 1024)
    props = BoundedJSONField(kind=dict, max_bytes=256 * 1024, required=False, default=dict)
    visible = serializers.BooleanField(default=True)
    locked = serializers.BooleanField(default=False)
    groupId = ClientIdField(required=False, allow_null=True, default=None)
    createdAt = EpochMillisField(required=False)
    updatedAt = EpochMillisField(required=False)

    def validate_anchors(self, value: list) -> list:
        if len(value) > MAX_ANCHORS:
            raise serializers.ValidationError(f"Too many points (limit {MAX_ANCHORS}).")
        for a in value:
            if not isinstance(a, dict) or not _finite(a.get("time")) or not _finite(a.get("price")):
                raise serializers.ValidationError("Each point needs a numeric time and price.")
        return value

    def validate(self, attrs):
        stamp = now_ms()
        attrs.setdefault("createdAt", attrs.get("updatedAt", stamp))
        attrs.setdefault("updatedAt", stamp)
        return attrs


def _finite(v) -> bool:
    return isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)


def drawing_fields(data: dict) -> dict:
    """Validated API data -> model field values."""
    return {
        "tool": data["tool"],
        "name": data.get("name", ""),
        "instrument_id": data["instrumentId"],
        "anchors": data["anchors"],
        "style": data["style"],
        "props": data.get("props", {}),
        "visible": data.get("visible", True),
        "locked": data.get("locked", False),
        "group_id": data.get("groupId"),
        "client_created_at": data["createdAt"],
        "client_updated_at": data["updatedAt"],
    }


def drawing_to_api(d: Drawing) -> dict:
    out = {
        "id": d.key,
        "tool": d.tool,
        "name": d.name,
        "instrumentId": d.instrument_id,
        "anchors": d.anchors,
        "style": d.style,
        "props": d.props,
        "visible": d.visible,
        "locked": d.locked,
        "createdAt": d.client_created_at,
        "updatedAt": d.client_updated_at,
    }
    if d.group_id:
        out["groupId"] = d.group_id
    return out


# --------------------------------------------------------------------------- indicators


class IndicatorSerializer(serializers.Serializer):
    """An indicator, shaped like the frontend's IndicatorInstance."""

    id = ClientIdField()
    type = serializers.RegexField(NAME_RE)
    name = serializers.CharField(max_length=80, allow_null=True, allow_blank=True, required=False, default=None)
    params = BoundedJSONField(kind=dict, max_bytes=16 * 1024, required=False, default=dict)
    styles = BoundedJSONField(kind=dict, max_bytes=32 * 1024, required=False, default=dict)
    visible = serializers.BooleanField(default=True)
    locked = serializers.BooleanField(default=False)
    paneId = ClientIdField(default="main")
    createdAt = EpochMillisField(required=False)
    updatedAt = EpochMillisField(required=False)

    def validate(self, attrs):
        stamp = now_ms()
        attrs.setdefault("createdAt", attrs.get("updatedAt", stamp))
        attrs.setdefault("updatedAt", stamp)
        return attrs


def indicator_fields(data: dict) -> dict:
    return {
        "type": data["type"],
        "name": data.get("name") or None,
        "params": data.get("params", {}),
        "styles": data.get("styles", {}),
        "visible": data.get("visible", True),
        "locked": data.get("locked", False),
        "pane_id": data.get("paneId", "main"),
        "client_created_at": data["createdAt"],
        "client_updated_at": data["updatedAt"],
    }


def indicator_to_api(i: Indicator) -> dict:
    return {
        "id": i.key,
        "type": i.type,
        "name": i.name,
        "params": i.params,
        "styles": i.styles,
        "visible": i.visible,
        "locked": i.locked,
        "paneId": i.pane_id,
        "createdAt": i.client_created_at,
        "updatedAt": i.client_updated_at,
    }


# --------------------------------------------------------------------------- charts


class PaneSerializer(serializers.Serializer):
    id = ClientIdField()
    size = serializers.FloatField(min_value=0.05, max_value=100)
    collapsed = serializers.BooleanField(default=False)
    visible = serializers.BooleanField(default=True)


class IndicatorLayoutSerializer(serializers.Serializer):
    order = serializers.ListField(child=ClientIdField(), max_length=1000, default=list)
    panes = PaneSerializer(many=True, default=list)
    mainSize = serializers.FloatField(min_value=0.05, max_value=100, default=3)


class ChartSerializer(serializers.Serializer):
    """Chart settings, shaped like the frontend's ChartState, plus the indicator layout."""

    id = serializers.CharField(source="key", read_only=True)
    instrumentId = serializers.RegexField(INSTRUMENT_RE, source="instrument_id", required=False)
    timeframe = serializers.ChoiceField(choices=list(TIMEFRAMES), required=False)
    chartType = serializers.RegexField(NAME_RE, source="chart_type", required=False)
    priceScaleMode = serializers.ChoiceField(choices=Chart.PriceScaleMode.choices, source="price_scale_mode", required=False)
    indicatorLayout = IndicatorLayoutSerializer(source="indicator_layout", required=False)

    def update(self, instance, validated):
        for field, value in validated.items():
            setattr(instance, field, value)
        instance.save()
        return instance


def chart_state(c: Chart) -> dict:
    return {"instrumentId": c.instrument_id, "timeframe": c.timeframe, "chartType": c.chart_type, "priceScaleMode": c.price_scale_mode}


# --------------------------------------------------------------------------- workspaces


class WorkspaceSerializer(serializers.ModelSerializer):
    id = ClientIdField(source="key", required=False)
    appearance = BoundedJSONField(kind=dict, max_bytes=16 * 1024, required=False)
    priceAction = BoundedJSONField(source="price_action", kind=dict, max_bytes=16 * 1024, required=False)
    activeWatchlistId = serializers.CharField(max_length=64, allow_null=True, required=False, write_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    updatedAt = serializers.DateTimeField(source="updated_at", read_only=True)
    lastOpenedAt = serializers.DateTimeField(source="last_opened_at", read_only=True)

    class Meta:
        model = Workspace
        fields = [
            "id",
            "name",
            "position",
            "appearance",
            "priceAction",
            "activeWatchlistId",
            "version",
            "createdAt",
            "updatedAt",
            "lastOpenedAt",
        ]
        read_only_fields = ["version"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["activeWatchlistId"] = instance.active_watchlist.key if instance.active_watchlist_id else None
        return data

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Give the workspace a name.")
        return value

    def validate_id(self, value: str) -> str:
        if self.instance is not None and value != self.instance.key:
            raise serializers.ValidationError("A workspace's id can't be changed.")
        if self.instance is None and Workspace.objects.filter(owner=self.context["request"].user, key=value).exists():
            raise serializers.ValidationError("You already have a workspace with this id.")
        return value

    def validate_activeWatchlistId(self, value):  # noqa: N802 - API field name
        return resolve_watchlist(self.context["request"].user, value)


def resolve_watchlist(user, key):
    """Watchlist key -> the user's Watchlist, None for null/unknown (a missing list is not an error)."""
    if not key:
        return None
    return Watchlist.objects.filter(owner=user, key=key).first()


# --------------------------------------------------------------------------- snapshot


class ChartStateSerializer(serializers.Serializer):
    instrumentId = serializers.RegexField(INSTRUMENT_RE)
    timeframe = serializers.ChoiceField(choices=list(TIMEFRAMES))
    chartType = serializers.RegexField(NAME_RE)
    priceScaleMode = serializers.ChoiceField(choices=Chart.PriceScaleMode.choices)


class SnapshotSerializer(serializers.Serializer):
    """The frontend's WorkspaceSnapshot (src/store/persistence/types.ts), validated as a whole."""

    chart = ChartStateSerializer()
    appearance = BoundedJSONField(kind=dict, max_bytes=16 * 1024, default=dict)
    activeWatchlistId = serializers.CharField(max_length=64, allow_null=True, default=None)
    drawings = BoundedJSONField(kind=dict, max_bytes=20 * 1024 * 1024)
    indicators = BoundedJSONField(kind=dict, max_bytes=4 * 1024 * 1024)
    priceAction = BoundedJSONField(kind=dict, max_bytes=16 * 1024, default=dict)

    def validate_drawings(self, value):
        by_id, order = value.get("byId", {}), value.get("order", [])
        if not isinstance(by_id, dict) or not isinstance(order, list):
            raise serializers.ValidationError("Expected {byId: {...}, order: [...]}.")
        return self._items(by_id, order, DrawingSerializer, "drawings")

    def validate_indicators(self, value):
        by_id, order = value.get("byId", {}), value.get("order", [])
        if not isinstance(by_id, dict) or not isinstance(order, list):
            raise serializers.ValidationError("Expected {byId: {...}, order: [...], panes: [...], mainSize}.")
        layout = IndicatorLayoutSerializer(data={"order": order, "panes": value.get("panes", []), "mainSize": value.get("mainSize", 3)})
        if not layout.is_valid():
            raise serializers.ValidationError(layout.errors)
        return {"items": self._items(by_id, order, IndicatorSerializer, "indicators"), "layout": layout.validated_data}

    @staticmethod
    def _items(by_id: dict, order: list, serializer_class, label: str) -> list[dict]:
        """Validate every object; return them in `order` (objects missing from order go last)."""
        from .models import MAX_DRAWINGS, MAX_INDICATORS

        limit = MAX_DRAWINGS if label == "drawings" else MAX_INDICATORS
        if len(by_id) > limit:
            raise serializers.ValidationError(f"Too many {label} (limit {limit}).")
        ordered = [k for k in dict.fromkeys(order) if k in by_id] + [k for k in by_id if k not in set(order)]
        items, errors = [], {}
        for key in ordered:
            s = serializer_class(data=by_id[key])
            if not s.is_valid():
                errors[key] = s.errors
            elif s.validated_data["id"] != key:
                errors[key] = {"id": ["Doesn't match its key in byId."]}
            else:
                items.append(s.validated_data)
            if len(errors) >= 20:
                break
        if errors:
            raise serializers.ValidationError(errors)
        return items


class BulkSyncSerializer(serializers.Serializer):
    """Drawing changes in one request (SRS §8.5 bulk-sync)."""

    upsert = DrawingSerializer(many=True, required=False, default=list, max_length=5000)
    delete = serializers.ListField(child=ClientIdField(), required=False, default=list, max_length=5000)
    order = serializers.ListField(child=ClientIdField(), required=False, allow_null=True, default=None, max_length=5000)
    force = serializers.BooleanField(default=False, help_text="Overwrite even when the server copy is newer.")
