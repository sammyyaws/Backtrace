from django.urls import path

from . import views

S = "sessions/<str:key>/"

urlpatterns = [
    path("compare/", views.SessionCompare.as_view(), name="backtest-compare"),
    path("sessions/", views.SessionList.as_view(), name="backtest-session-list"),
    path(S, views.SessionDetail.as_view(), name="backtest-session-detail"),
    path(S + "open/", views.SessionOpen.as_view(), name="backtest-session-open"),
    path(S + "pause/", views.SessionPause.as_view(), name="backtest-session-pause"),
    path(S + "complete/", views.SessionComplete.as_view(), name="backtest-session-complete"),
    path(S + "reopen/", views.SessionReopen.as_view(), name="backtest-session-reopen"),
    path(S + "archive/", views.SessionArchive.as_view(), name="backtest-session-archive"),
    path(S + "state/", views.SessionState.as_view(), name="backtest-session-state"),
    path(S + "quote/", views.SessionQuote.as_view(), name="backtest-session-quote"),
    path(S + "advance/", views.SessionAdvance.as_view(), name="backtest-session-advance"),
    path(S + "orders/", views.OrderList.as_view(), name="backtest-orders"),
    path(S + "orders/<str:order>/", views.OrderDetail.as_view(), name="backtest-order"),
    path(S + "trades/", views.TradeList.as_view(), name="backtest-trades"),
    path(S + "trades/<int:number>/", views.TradeDetail.as_view(), name="backtest-trade"),
    path(S + "trades/<int:number>/close/", views.TradeClose.as_view(), name="backtest-trade-close"),
    path(S + "statistics/", views.SessionStatistics.as_view(), name="backtest-statistics"),
    path(S + "equity-curve/", views.SessionEquityCurve.as_view(), name="backtest-equity-curve"),
    path(S + "balance-curve/", views.SessionBalanceCurve.as_view(), name="backtest-balance-curve"),
]
