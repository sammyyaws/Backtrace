from django.urls import path

from . import views

urlpatterns = [
    path("", views.WatchlistList.as_view(), name="watchlist-list"),
    path("<str:key>/", views.WatchlistDetail.as_view(), name="watchlist-detail"),
    path("<str:key>/items/", views.WatchlistItems.as_view(), name="watchlist-items"),
    path("<str:key>/items/<int:item_id>/", views.WatchlistItemDetail.as_view(), name="watchlist-item-detail"),
]
