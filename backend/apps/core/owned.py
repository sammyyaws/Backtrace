"""
Per-user ownership (SRS §5.4: users only access their own workspaces, drawings and watchlists).

Objects the frontend creates carry the frontend's own id. That id is unique per user, not across
all users (every user has a watchlist called "default"), so models store it in `key` next to the
internal primary key, and the API exposes `key` as "id". Every lookup filters by owner first, so
another user's object is simply "not found".
"""

from django.http import Http404
from django.shortcuts import get_object_or_404


def owned_or_404(queryset, user, key: str):
    if not isinstance(key, str) or len(key) > 64:
        raise Http404
    return get_object_or_404(queryset, owner=user, key=key)
