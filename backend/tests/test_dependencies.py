"""Imports that only happen when a service starts (Celery's Redis transport, the ASGI app, the feed worker).
A missing package fails here instead of in the containers."""

import importlib

import pytest


@pytest.mark.parametrize(
    "module",
    ["kombu.transport.redis", "channels_redis.core", "config.asgi", "apps.marketdata.live.worker", "apps.marketdata.tasks"],
)
def test_service_modules_import(module):
    importlib.import_module(module)
