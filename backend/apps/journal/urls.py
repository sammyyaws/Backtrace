from django.urls import path

from . import views

T = "trades/<str:key>/"

urlpatterns = [
    path("accounts/", views.AccountList.as_view()),
    path("accounts/<str:key>/", views.AccountDetail.as_view()),
    path("strategies/", views.StrategyList.as_view()),
    path("strategies/<str:key>/", views.StrategyDetail.as_view()),
    path("setups/", views.SetupList.as_view()),
    path("setups/<str:key>/", views.SetupDetail.as_view()),
    path("mistake-categories/", views.MistakeCategoryList.as_view()),
    path("mistake-categories/<str:key>/", views.MistakeCategoryDetail.as_view()),
    path("emotion-categories/", views.EmotionCategoryList.as_view()),
    path("emotion-categories/<str:key>/", views.EmotionCategoryDetail.as_view()),
    path("trades/", views.TradeList.as_view(), name="journal-trades"),
    path(T, views.TradeDetail.as_view(), name="journal-trade"),
    path(T + "close/", views.TradeClose.as_view()),
    path(T + "executions/", views.ExecutionList.as_view()),
    path("executions/<int:pk>/", views.ExecutionDetail.as_view()),
    path(T + "emotions/", views.EmotionList.as_view()),
    path("emotions/<int:pk>/", views.EmotionDetail.as_view()),
    path(T + "mistakes/", views.MistakeList.as_view()),
    path("mistakes/<int:pk>/", views.MistakeDetail.as_view()),
    path(T + "review/", views.TradeReview.as_view()),
    path(T + "audit/", views.TradeAudit.as_view()),
    path("notes/", views.NoteList.as_view()),
    path("notes/<str:key>/", views.NoteDetail.as_view()),
    path("screenshots/", views.ScreenshotList.as_view()),
    path("screenshots/<str:key>/", views.ScreenshotDetail.as_view()),
    path("screenshots/<str:key>/image/", views.ScreenshotImage.as_view(), name="journal-screenshot-image"),
    path("daily/", views.DailyList.as_view()),
    path("daily/<str:key>/", views.DailyDetail.as_view()),
    path("sessions/", views.MarketSessionList.as_view()),
    path("sessions/<str:key>/", views.MarketSessionDetail.as_view()),
    path("analytics/<str:kind>/", views.Analytics.as_view()),
    path("imports/backtesting/", views.ImportBacktesting.as_view()),
    path("imports/mt5/", views.ImportMT5.as_view()),
    path("reports/export/", views.ReportExport.as_view()),
]
