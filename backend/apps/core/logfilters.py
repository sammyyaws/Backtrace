"""Logging filter that hides secrets sent in URLs (e.g. FRED's api_key query parameter, which httpx logs)."""

import logging
import re

_SECRET = re.compile(r"(?i)\b(api_key|apikey|access_token|token|key|secret)=([^&\s\"']+)")


class RedactSecrets(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        redacted = _SECRET.sub(r"\1=***", message)
        if redacted != message:
            record.msg, record.args = redacted, ()
        return True
