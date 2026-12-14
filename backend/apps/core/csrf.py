"""
CSRF protection for cookie-authenticated requests.

Auth cookies are sent by the browser automatically, so any request that changes data must also
prove it came from our own pages: the frontend reads Django's `csrftoken` cookie and echoes it in
the X-CSRFToken header (double submit). Requests authenticated with an Authorization header are
not cookie-based and skip this check.
"""

from django.middleware.csrf import CsrfViewMiddleware
from rest_framework.exceptions import PermissionDenied


class _CSRFCheck(CsrfViewMiddleware):
    def _reject(self, request, reason):
        return reason  # return the reason instead of an HTML 403 page


def enforce_csrf(request) -> None:
    """Raise 403 if an unsafe request lacks a valid CSRF token. Safe methods always pass."""
    check = _CSRFCheck(lambda req: None)
    check.process_request(request)  # populates request.META["CSRF_COOKIE"]
    reason = check.process_view(request, None, (), {})
    if reason:
        raise PermissionDenied(f"CSRF check failed: {reason.rstrip('.')}. Reload the page and try again.")
