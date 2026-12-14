"""Validation helpers shared by the data apps (SRS §5.3 "validate incoming data")."""

import json
import re
from typing import Any

from rest_framework import serializers

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$")


def json_size(value: Any) -> int:
    """Size of a value once encoded as JSON, in bytes."""
    return len(json.dumps(value, separators=(",", ":"), default=str).encode())


class BoundedJSONField(serializers.JSONField):
    """
    A JSON field with a size cap and an expected top-level type.

    The frontend owns the detailed shape of things like drawing styles and indicator parameters
    (and sanitises them on load), so the server checks the outer type and size rather than
    duplicating every rule. That stops oversized or malformed payloads without blocking new
    drawing tools or indicators that the server doesn't know about yet.
    """

    def __init__(self, *args, max_bytes: int = 64 * 1024, kind: type | tuple[type, ...] = dict, **kwargs):
        self.max_bytes = max_bytes
        self.kind = kind
        super().__init__(*args, **kwargs)

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not isinstance(value, self.kind):
            names = " or ".join(k.__name__ for k in (self.kind if isinstance(self.kind, tuple) else (self.kind,)))
            expected = {"dict": "an object", "list": "a list"}.get(names, names)
            raise serializers.ValidationError(f"Must be {expected}.")
        if json_size(value) > self.max_bytes:
            raise serializers.ValidationError(f"Too large (limit {self.max_bytes // 1024} KB).")
        return value


class EpochMillisField(serializers.IntegerField):
    """Timestamps as the frontend uses them: milliseconds since the Unix epoch (UTC)."""

    def __init__(self, **kwargs):
        kwargs.setdefault("min_value", 0)
        kwargs.setdefault("max_value", 32503680000000)  # year 3000
        super().__init__(**kwargs)
