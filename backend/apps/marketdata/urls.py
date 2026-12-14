from django.urls import path, re_path

from . import views

urlpatterns = [
    path("candles/", views.CandlesQueryView.as_view(), name="candles-query"),
    path("candles/latest/", views.LatestCandleView.as_view(), name="candles-latest"),
    path("quotes/", views.QuotesView.as_view(), name="quotes"),
    re_path(rf"^quotes/(?P<symbol>{views.SYMBOL})/$", views.QuoteView.as_view(), name="quote"),
    path("timeframes/", views.TimeframesView.as_view(), name="timeframes"),
    path("providers/", views.ProvidersView.as_view(), name="providers"),
    path("providers/status/", views.ProviderStatusView.as_view(), name="providers-status"),
    path("feeds/status/", views.FeedStatusView.as_view(), name="feeds-status"),
    path("availability/", views.AvailabilityView.as_view(), name="availability"),
    re_path(rf"^availability/(?P<symbol>{views.SYMBOL})/$", views.InstrumentAvailabilityView.as_view(), name="availability-detail"),
    path("coverage/", views.CoverageView.as_view(), name="coverage"),
    path("backfills/", views.BackfillsView.as_view(), name="backfills"),
    path("quality/", views.QualityView.as_view(), name="quality"),
    path("storage/", views.StorageView.as_view(), name="storage"),
    # Kept from before the Data Engine; the frontend's contract (SRS §8.7).
    re_path(rf"^(?P<symbol>{views.SYMBOL})/candles/$", views.CandlesView.as_view(), name="candles"),
]
