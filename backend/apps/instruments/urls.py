from django.urls import path, re_path

from . import views

urlpatterns = [
    path("", views.InstrumentList.as_view(), name="instrument-list"),
    path("search/", views.InstrumentSearch.as_view(), name="instrument-search"),
    re_path(r"^(?P<pk>[A-Za-z0-9_:.\-]+)/$", views.InstrumentDetail.as_view(), name="instrument-detail"),
]
