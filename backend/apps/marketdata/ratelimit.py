"""
Our own cap on REST calls per provider (spec §5.2, §21), shared by every process through the cache
(Redis in production): a fixed one-minute window per provider.
"""

import time

from django.core.cache import cache

from .providers.base import RateLimited


def acquire(provider, *, wait: bool = False, max_wait: float = 75.0) -> None:
    """Take one request slot. Raises RateLimited when the window is full (after waiting, if `wait`)."""
    limit = provider.requests_per_minute
    if not limit:
        return
    deadline = time.monotonic() + max_wait
    while True:
        now = time.time()
        key = f"md:rl:{provider.code}:{int(now // 60)}"
        cache.add(key, 0, 120)
        try:
            used = cache.incr(key)
        except ValueError:  # expired between add and incr
            cache.set(key, 1, 120)
            used = 1
        if used <= limit:
            return
        retry_after = 60 - now % 60 + 0.05
        if not wait or time.monotonic() + retry_after > deadline:
            raise RateLimited(f"Our request budget for {provider.code} is used up for this minute.", retry_after=retry_after)
        time.sleep(retry_after)
