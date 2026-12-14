"""
Accept API URLs with or without the trailing slash.

Django's routes end in "/", but Next.js (which proxies /api/* to Django) removes trailing slashes,
and APPEND_SLASH can't redirect a POST. So for /api/ paths the slash is added internally, before
routing; nothing is redirected and the request body is untouched.
"""


class ApiTrailingSlashMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path_info
        if path.startswith("/api/") and not path.endswith("/"):
            request.path_info = path + "/"
            request.path = request.path + "/"
        return self.get_response(request)
