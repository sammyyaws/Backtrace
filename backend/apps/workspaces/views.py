"""
Workspaces, charts, indicators and drawings (SRS §8.4-8.6). Private to their owner.

  GET    /api/workspaces/                              list (metadata only)
  POST   /api/workspaces/                              create {id?, name, ...}
  GET    /api/workspaces/{ws}/                         metadata
  PATCH  /api/workspaces/{ws}/                         rename, reorder, appearance, priceAction, activeWatchlistId
  DELETE /api/workspaces/{ws}/
  POST   /api/workspaces/{ws}/open/                    mark as the workspace to open next time
  POST   /api/workspaces/{ws}/duplicate/               copy everything {name?}
  GET    /api/workspaces/{ws}/snapshot/                everything, in the frontend's WorkspaceSnapshot shape
  PUT    /api/workspaces/{ws}/snapshot/                replace everything {baseVersion?, snapshot}

  GET    /api/workspaces/{ws}/drawings/                ?instrument=binance:BTCUSDT to filter
  POST   /api/workspaces/{ws}/drawings/                create one
  POST   /api/workspaces/{ws}/drawings/bulk-sync/      {upsert, delete, order?, force?}
  GET|PATCH|DELETE /api/workspaces/{ws}/drawings/{id}/

  GET    /api/workspaces/{ws}/charts/
  GET|PATCH /api/workspaces/{ws}/charts/{chart}/       instrument, timeframe, chart type, scale, indicator layout
  GET|POST  /api/workspaces/{ws}/charts/{chart}/indicators/
  GET|PATCH|DELETE /api/workspaces/{ws}/charts/{chart}/indicators/{id}/

Drawing and indicator routes sit under their workspace (the SRS sketch has /api/drawings/{id}/):
their ids come from the frontend and are unique within a workspace, not globally.

Every change raises the workspace `version`; responses to changes carry it in X-Workspace-Version.
"""

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Preferences
from apps.core.owned import owned_or_404

from . import services
from .models import MAX_DRAWINGS, MAX_INDICATORS, Chart, Drawing, Workspace
from .serializers import (
    BulkSyncSerializer,
    ChartSerializer,
    DrawingSerializer,
    IndicatorSerializer,
    SnapshotSerializer,
    WorkspaceSerializer,
    drawing_fields,
    drawing_to_api,
    indicator_fields,
    indicator_to_api,
)


def _versioned(data, workspace: Workspace, code=status.HTTP_200_OK) -> Response:
    response = Response(data, status=code)
    response["X-Workspace-Version"] = str(workspace.version)
    return response


def _workspace(request, ws: str) -> Workspace:
    return owned_or_404(Workspace.objects.select_related("active_watchlist"), request.user, ws)


# --------------------------------------------------------------------------- workspaces


class WorkspaceList(APIView):
    @extend_schema(responses={200: WorkspaceSerializer(many=True)})
    def get(self, request):
        qs = Workspace.objects.filter(owner=request.user).select_related("active_watchlist")
        return Response(WorkspaceSerializer(qs, many=True, context={"request": request}).data)

    @extend_schema(request=WorkspaceSerializer, responses={201: WorkspaceSerializer})
    def post(self, request):
        serializer = WorkspaceSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        try:
            workspace = services.create_workspace(
                request.user,
                key=data.pop("key", None),
                name=data.pop("name"),
                active_watchlist=data.pop("activeWatchlistId", None),
                **data,
            )
        except services.LimitExceeded as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return _versioned(WorkspaceSerializer(workspace, context={"request": request}).data, workspace, status.HTTP_201_CREATED)


class WorkspaceDetail(APIView):
    @extend_schema(responses={200: WorkspaceSerializer})
    def get(self, request, ws):
        workspace = _workspace(request, ws)
        return _versioned(WorkspaceSerializer(workspace, context={"request": request}).data, workspace)

    @extend_schema(request=WorkspaceSerializer, responses={200: WorkspaceSerializer})
    def patch(self, request, ws):
        workspace = _workspace(request, ws)
        serializer = WorkspaceSerializer(workspace, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        data.pop("key", None)
        if "activeWatchlistId" in data:
            workspace.active_watchlist = data.pop("activeWatchlistId")
        for field, value in data.items():
            setattr(workspace, field, value)
        workspace.save()
        workspace.bump()
        return _versioned(WorkspaceSerializer(workspace, context={"request": request}).data, workspace)

    @extend_schema(responses={204: None})
    def delete(self, request, ws):
        _workspace(request, ws).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkspaceOpen(APIView):
    @extend_schema(request=None, responses={200: WorkspaceSerializer})
    def post(self, request, ws):
        workspace = _workspace(request, ws)
        workspace.last_opened_at = timezone.now()
        workspace.save(update_fields=["last_opened_at"])
        prefs = Preferences.for_user(request.user)
        prefs.active_workspace = workspace
        prefs.save(update_fields=["active_workspace", "updated_at"])
        return _versioned(WorkspaceSerializer(workspace, context={"request": request}).data, workspace)


class WorkspaceDuplicate(APIView):
    @extend_schema(
        request=inline_serializer("DuplicateRequest", {"name": serializers.CharField(required=False)}), responses={201: WorkspaceSerializer}
    )
    def post(self, request, ws):
        source = _workspace(request, ws)
        name = str(request.data.get("name") or "").strip() or None
        try:
            copy = services.duplicate_workspace(source, name)
        except services.LimitExceeded as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return _versioned(WorkspaceSerializer(copy, context={"request": request}).data, copy, status.HTTP_201_CREATED)


class WorkspaceSnapshot(APIView):
    @extend_schema(summary="Load a whole workspace", responses={200: dict})
    def get(self, request, ws):
        workspace = _workspace(request, ws)
        return _versioned(
            {"id": workspace.key, "name": workspace.name, "version": workspace.version, "snapshot": services.snapshot(workspace)}, workspace
        )

    @extend_schema(
        summary="Save a whole workspace",
        description="Replaces the workspace's chart, indicators, drawings and settings with the snapshot. "
        "Send baseVersion (the version you loaded) to be told with 409 if another device saved first.",
        request=inline_serializer(
            "SnapshotSave", {"baseVersion": serializers.IntegerField(required=False), "snapshot": SnapshotSerializer()}
        ),
        responses={200: dict, 409: dict},
    )
    def put(self, request, ws):
        workspace = _workspace(request, ws)
        serializer = SnapshotSerializer(data=request.data.get("snapshot"))
        serializer.is_valid(raise_exception=True)
        base = request.data.get("baseVersion")
        if base is not None and (not isinstance(base, int) or isinstance(base, bool)):
            return Response({"baseVersion": ["Must be a whole number."]}, status=status.HTTP_400_BAD_REQUEST)
        try:
            version = services.save_snapshot(workspace, serializer.validated_data, base)
        except services.VersionConflict as exc:
            return Response(
                {"detail": "This workspace was changed on another device.", "version": exc.current}, status=status.HTTP_409_CONFLICT
            )
        workspace.refresh_from_db()
        return _versioned({"version": version, "updatedAt": workspace.updated_at}, workspace)


# --------------------------------------------------------------------------- drawings


class DrawingList(APIView):
    @extend_schema(parameters=[OpenApiParameter("instrument", str)], responses={200: DrawingSerializer(many=True)})
    def get(self, request, ws):
        workspace = _workspace(request, ws)
        qs = workspace.drawings.all()
        if instrument := request.query_params.get("instrument"):
            qs = qs.filter(instrument_id=instrument)
        return _versioned([drawing_to_api(d) for d in qs], workspace)

    @extend_schema(request=DrawingSerializer, responses={201: DrawingSerializer})
    def post(self, request, ws):
        workspace = _workspace(request, ws)
        serializer = DrawingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            if workspace.drawings.filter(key=data["id"]).exists():
                return Response({"id": ["A drawing with this id already exists in this workspace."]}, status=status.HTTP_400_BAD_REQUEST)
            if workspace.drawings.count() >= MAX_DRAWINGS:
                return Response({"detail": f"A workspace can hold up to {MAX_DRAWINGS} drawings."}, status=status.HTTP_400_BAD_REQUEST)
            drawing = Drawing.objects.create(
                workspace=workspace, key=data["id"], position=services.next_position(workspace.drawings), **drawing_fields(data)
            )
            workspace.bump()
        return _versioned(drawing_to_api(drawing), workspace, status.HTTP_201_CREATED)


class DrawingBulkSync(APIView):
    @extend_schema(
        summary="Apply many drawing changes at once",
        request=BulkSyncSerializer,
        responses={
            200: inline_serializer(
                "BulkSyncResult",
                {
                    "upserted": serializers.ListField(child=serializers.CharField()),
                    "deleted": serializers.ListField(child=serializers.CharField()),
                    "conflicts": DrawingSerializer(many=True),
                    "version": serializers.IntegerField(),
                },
            )
        },
    )
    def post(self, request, ws):
        workspace = _workspace(request, ws)
        serializer = BulkSyncSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        d = serializer.validated_data
        try:
            result = services.sync_drawings(workspace, d["upsert"], d["delete"], d["order"], d["force"])
        except services.LimitExceeded as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        workspace.version = result["version"]
        return _versioned(result, workspace)


class DrawingDetail(APIView):
    def _get(self, request, ws, key):
        workspace = _workspace(request, ws)
        return workspace, get_object_or_404(workspace.drawings, key=key)

    @extend_schema(responses={200: DrawingSerializer})
    def get(self, request, ws, key):
        workspace, drawing = self._get(request, ws, key)
        return _versioned(drawing_to_api(drawing), workspace)

    @extend_schema(request=DrawingSerializer, responses={200: DrawingSerializer})
    def patch(self, request, ws, key):
        workspace, drawing = self._get(request, ws, key)
        merged = {**drawing_to_api(drawing), "updatedAt": None, **request.data, "id": drawing.key}
        if merged["updatedAt"] is None:
            merged.pop("updatedAt")
        serializer = DrawingSerializer(data=merged)
        serializer.is_valid(raise_exception=True)
        for name, value in drawing_fields(serializer.validated_data).items():
            setattr(drawing, name, value)
        drawing.save()
        workspace.bump()
        return _versioned(drawing_to_api(drawing), workspace)

    @extend_schema(responses={204: None})
    def delete(self, request, ws, key):
        workspace, drawing = self._get(request, ws, key)
        drawing.delete()
        workspace.bump()
        return _versioned(None, workspace, status.HTTP_204_NO_CONTENT)


# --------------------------------------------------------------------------- charts and indicators


class ChartList(APIView):
    @extend_schema(responses={200: ChartSerializer(many=True)})
    def get(self, request, ws):
        workspace = _workspace(request, ws)
        workspace.main_chart()  # every workspace has at least its main chart
        return _versioned(ChartSerializer(workspace.charts.all(), many=True).data, workspace)


class ChartDetail(APIView):
    def _get(self, request, ws, chart):
        workspace = _workspace(request, ws)
        return workspace, get_object_or_404(workspace.charts, key=chart)

    @extend_schema(responses={200: ChartSerializer})
    def get(self, request, ws, chart):
        workspace, obj = self._get(request, ws, chart)
        return _versioned(ChartSerializer(obj).data, workspace)

    @extend_schema(request=ChartSerializer, responses={200: ChartSerializer})
    def patch(self, request, ws, chart):
        workspace, obj = self._get(request, ws, chart)
        serializer = ChartSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        workspace.bump()
        return _versioned(ChartSerializer(obj).data, workspace)


class IndicatorList(APIView):
    def _chart(self, request, ws, chart) -> tuple[Workspace, Chart]:
        workspace = _workspace(request, ws)
        if chart == "main":
            return workspace, workspace.main_chart()
        return workspace, get_object_or_404(workspace.charts, key=chart)

    @extend_schema(responses={200: IndicatorSerializer(many=True)})
    def get(self, request, ws, chart):
        workspace, obj = self._chart(request, ws, chart)
        return _versioned([indicator_to_api(i) for i in obj.indicators.all()], workspace)

    @extend_schema(request=IndicatorSerializer, responses={201: IndicatorSerializer})
    def post(self, request, ws, chart):
        workspace, obj = self._chart(request, ws, chart)
        serializer = IndicatorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            if obj.indicators.filter(key=data["id"]).exists():
                return Response({"id": ["An indicator with this id already exists on this chart."]}, status=status.HTTP_400_BAD_REQUEST)
            if obj.indicators.count() >= MAX_INDICATORS:
                return Response({"detail": f"A chart can hold up to {MAX_INDICATORS} indicators."}, status=status.HTTP_400_BAD_REQUEST)
            indicator = obj.indicators.create(key=data["id"], position=services.next_position(obj.indicators), **indicator_fields(data))
            workspace.bump()
        return _versioned(indicator_to_api(indicator), workspace, status.HTTP_201_CREATED)


class IndicatorDetail(APIView):
    def _get(self, request, ws, chart, key):
        workspace = _workspace(request, ws)
        obj = get_object_or_404(workspace.charts, key=chart)
        return workspace, get_object_or_404(obj.indicators, key=key)

    @extend_schema(responses={200: IndicatorSerializer})
    def get(self, request, ws, chart, key):
        workspace, ind = self._get(request, ws, chart, key)
        return _versioned(indicator_to_api(ind), workspace)

    @extend_schema(request=IndicatorSerializer, responses={200: IndicatorSerializer})
    def patch(self, request, ws, chart, key):
        workspace, ind = self._get(request, ws, chart, key)
        merged = {**indicator_to_api(ind), "updatedAt": None, **request.data, "id": ind.key}
        if merged["updatedAt"] is None:
            merged.pop("updatedAt")
        serializer = IndicatorSerializer(data=merged)
        serializer.is_valid(raise_exception=True)
        for name, value in indicator_fields(serializer.validated_data).items():
            setattr(ind, name, value)
        ind.save()
        workspace.bump()
        return _versioned(indicator_to_api(ind), workspace)

    @extend_schema(responses={204: None})
    def delete(self, request, ws, chart, key):
        workspace, ind = self._get(request, ws, chart, key)
        ind.delete()
        workspace.bump()
        return _versioned(None, workspace, status.HTTP_204_NO_CONTENT)
