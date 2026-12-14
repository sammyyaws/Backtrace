"""
Object ids.

The frontend is local-first: it creates workspaces, drawings and indicators offline and gives them
ids itself (nanoid). The server keeps those ids, so the same object has the same id everywhere and
syncing never has to translate ids. Objects created through the API without an id get one here.
"""

import re
import secrets

from django.core.exceptions import ValidationError

CLIENT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
CLIENT_ID_MAX = 64


def new_id() -> str:
    """A 21-character URL-safe random id, the same shape as the frontend's nanoid()."""
    return secrets.token_urlsafe(16)[:21]


def validate_client_id(value: str) -> None:
    if not isinstance(value, str) or not CLIENT_ID_RE.match(value):
        raise ValidationError("Use 1-64 letters, numbers, '-' or '_'.")
