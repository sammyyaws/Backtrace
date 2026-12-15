"""
Provider credentials at rest (spec §4.1, §22): a JSON object encrypted with Fernet (AES-128-CBC + HMAC).

The key comes from MARKET_DATA_CREDENTIALS_KEY (a Fernet key: `python -c "from cryptography.fernet
import Fernet; print(Fernet.generate_key().decode())"`). Without it, a key is derived from
DJANGO_SECRET_KEY, which is fine for development but ties the stored secrets to that key: set an
explicit key in production so rotating the secret key doesn't lose them.
"""

import base64
import hashlib
import json

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


def _fernet() -> Fernet:
    key = settings.MARKET_DATA.get("CREDENTIALS_KEY")
    if not key:
        # The "backtrace-" prefix predates the SaysTicks name. Changing it would make stored keys unreadable.
        digest = hashlib.sha256(("backtrace-provider-credentials:" + settings.SECRET_KEY).encode()).digest()
        key = base64.urlsafe_b64encode(digest)
    return Fernet(key)


def encrypt(data: dict) -> str:
    return _fernet().encrypt(json.dumps(data, separators=(",", ":")).encode()).decode()


def decrypt(token: str) -> dict:
    if not token:
        return {}
    try:
        return json.loads(_fernet().decrypt(token.encode()))
    except (InvalidToken, ValueError) as exc:
        raise RuntimeError("Provider credentials can't be decrypted. Was MARKET_DATA_CREDENTIALS_KEY changed?") from exc
