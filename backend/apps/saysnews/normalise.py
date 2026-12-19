"""
Normalisation (SaysNews SRS v1.1 §4, §7.1): adapter output -> clean values.

  to_decimal(value, event)    "1,234.5", "0.3%", 0.3, "-" -> Decimal or None
  clean_period(text)          "2026-11", "2026-q3", "2026-11-28" -> canonical form
  to_utc(dt)                  aware datetime -> UTC (naive datetimes are refused)
"""

import re
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation


class NormalisationError(ValueError):
    pass


# Markers sources use for "no value".
_EMPTY = {"", ".", "-", "--", "—", "n/a", "na", "nan", "none", "null"}
_SCALES = {"K", "M", "B", "T"}
_PERIOD = re.compile(r"^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?|-Q[1-4]|-H[12]|-W(0[1-9]|[1-4]\d|5[0-3]))?$")


def to_decimal(value, event=None) -> Decimal | None:
    if value is None:
        return None
    if isinstance(value, bool):
        raise NormalisationError("A yes/no value is not a number.")
    if isinstance(value, Decimal):
        number = value
    elif isinstance(value, int | float):
        number = Decimal(str(value))
    else:
        text = str(value).strip().replace("\u2212", "-").replace(",", "").replace(" ", "")
        if text.lower() in _EMPTY:
            return None
        if text.endswith("%"):
            if event is not None and event.unit != event.Unit.PERCENT:
                raise NormalisationError(f"{value!r} is a percentage but {event.code} is not measured in %.")
            text = text[:-1]
        if text[-1:].upper() in _SCALES:
            suffix, text = text[-1].upper(), text[:-1]
            if event is not None and suffix != event.scale:
                raise NormalisationError(f"{value!r} is in {suffix} but {event.code} is stored in {event.scale or 'units'}.")
        try:
            number = Decimal(text)
        except InvalidOperation as exc:
            raise NormalisationError(f"{value!r} is not a number.") from exc
    if not number.is_finite():
        raise NormalisationError(f"{value!r} is not a finite number.")
    return number


def clean_period(text: str) -> str:
    period = str(text).strip().upper()
    if not _PERIOD.match(period):
        raise NormalisationError(f"{text!r} is not a reference period (use 2026, 2026-11, 2026-Q3, 2026-H1, 2026-W48 or 2026-11-28).")
    return period


def to_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise NormalisationError("Times from adapters must carry a timezone.")
    return value.astimezone(UTC)
