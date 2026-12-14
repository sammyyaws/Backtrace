from django.urls import re_path

from . import views

urlpatterns = [
    re_path(r"^(?P<symbol>[A-Za-z0-9_:.\-]{1,64})/candles/$", views.CandlesView.as_view(), name="candles"),
]
