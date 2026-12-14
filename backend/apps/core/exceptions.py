"""
One error format for the whole API (SRS §5.7 "centralised error handling").

DRF's own shapes are kept, because the frontend maps them onto form fields:
  {"field": ["message"]}          validation errors
  {"detail": "message"}           everything else
A database integrity error (e.g. an id that already exists) becomes 409 Conflict instead of a 500.
"""

import logging

from django.db import IntegrityError
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger("backtrace.api")


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is not None:
        return response
    if isinstance(exc, IntegrityError):
        logger.info("Integrity error in %s: %s", context.get("view").__class__.__name__, exc)
        return Response(
            {"detail": "That conflicts with existing data (for example, an id already in use)."}, status=status.HTTP_409_CONFLICT
        )
    logger.exception("Unhandled error in %s", context.get("view").__class__.__name__)
    return None  # Django returns a 500
