import re

from django.core.exceptions import ValidationError


class LetterAndNumberValidator:
    """Passwords need at least one letter and one number (matches the frontend's rule list)."""

    def validate(self, password: str, user=None) -> None:
        if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
            raise ValidationError("Include at least one letter and one number.", code="password_letter_number")

    def get_help_text(self) -> str:
        return "Your password must contain at least one letter and one number."
