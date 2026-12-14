from django.urls import path

from . import views

urlpatterns = [
    path("", views.WorkspaceList.as_view(), name="workspace-list"),
    path("<str:ws>/", views.WorkspaceDetail.as_view(), name="workspace-detail"),
    path("<str:ws>/open/", views.WorkspaceOpen.as_view(), name="workspace-open"),
    path("<str:ws>/duplicate/", views.WorkspaceDuplicate.as_view(), name="workspace-duplicate"),
    path("<str:ws>/snapshot/", views.WorkspaceSnapshot.as_view(), name="workspace-snapshot"),
    path("<str:ws>/drawings/", views.DrawingList.as_view(), name="drawing-list"),
    path("<str:ws>/drawings/bulk-sync/", views.DrawingBulkSync.as_view(), name="drawing-bulk-sync"),
    path("<str:ws>/drawings/<str:key>/", views.DrawingDetail.as_view(), name="drawing-detail"),
    path("<str:ws>/charts/", views.ChartList.as_view(), name="chart-list"),
    path("<str:ws>/charts/<str:chart>/", views.ChartDetail.as_view(), name="chart-detail"),
    path("<str:ws>/charts/<str:chart>/indicators/", views.IndicatorList.as_view(), name="indicator-list"),
    path("<str:ws>/charts/<str:chart>/indicators/<str:key>/", views.IndicatorDetail.as_view(), name="indicator-detail"),
]
