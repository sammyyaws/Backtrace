"""
Workspace operations that touch many rows. Each runs in one transaction and bumps the workspace
version once, so a half-saved workspace is never visible and other devices see one clean change.
"""

from django.db import transaction
from django.utils import timezone

from apps.core.ids import new_id

from .models import MAIN_CHART, MAX_DRAWINGS, MAX_WORKSPACES, Chart, Drawing, Indicator, Workspace
from .serializers import (
    chart_state,
    drawing_fields,
    drawing_to_api,
    indicator_fields,
    indicator_to_api,
    resolve_watchlist,
)

DRAWING_FIELDS = list(drawing_fields({"tool": "", "instrumentId": "", "anchors": [], "style": {}, "createdAt": 0, "updatedAt": 0}))
INDICATOR_FIELDS = list(indicator_fields({"type": "", "createdAt": 0, "updatedAt": 0}))


class LimitExceeded(Exception):
    pass


class VersionConflict(Exception):
    def __init__(self, current: int):
        super().__init__(f"Workspace is at version {current}.")
        self.current = current


# --------------------------------------------------------------------------- workspaces


@transaction.atomic
def create_workspace(user, *, key: str | None = None, name: str, **fields) -> Workspace:
    if Workspace.objects.filter(owner=user).count() >= MAX_WORKSPACES:
        raise LimitExceeded(f"You can have up to {MAX_WORKSPACES} workspaces.")
    if "position" not in fields:
        fields["position"] = Workspace.objects.filter(owner=user).count()
    workspace = Workspace.objects.create(owner=user, key=key or new_id(), name=name, **fields)
    Chart.objects.create(workspace=workspace, key=MAIN_CHART)
    return workspace


@transaction.atomic
def duplicate_workspace(source: Workspace, name: str | None = None) -> Workspace:
    copy = create_workspace(
        source.owner,
        name=(name or f"{source.name} copy")[:60],
        appearance=source.appearance,
        price_action=source.price_action,
        active_watchlist=source.active_watchlist,
    )
    copy.charts.all().delete()
    for chart in source.charts.prefetch_related("indicators"):
        indicators = list(chart.indicators.all())
        chart.pk, chart.workspace = None, copy
        chart.save()
        for ind in indicators:
            ind.pk, ind.chart = None, chart
        Indicator.objects.bulk_create(indicators)
    drawings = list(source.drawings.all())
    for d in drawings:
        d.pk, d.workspace = None, copy
    Drawing.objects.bulk_create(drawings, batch_size=1000)
    return copy


def snapshot(workspace: Workspace) -> dict:
    """The workspace in the frontend's WorkspaceSnapshot shape."""
    chart = workspace.main_chart()
    indicators = list(chart.indicators.all())
    drawings = list(workspace.drawings.all())
    layout = chart.indicator_layout or {}
    return {
        "chart": chart_state(chart),
        "appearance": workspace.appearance,
        "activeWatchlistId": workspace.active_watchlist.key if workspace.active_watchlist_id else None,
        "drawings": {"byId": {d.key: drawing_to_api(d) for d in drawings}, "order": [d.key for d in drawings]},
        "indicators": {
            "byId": {i.key: indicator_to_api(i) for i in indicators},
            "order": layout.get("order") or [i.key for i in indicators],
            "panes": layout.get("panes", []),
            "mainSize": layout.get("mainSize", 3),
        },
        "priceAction": workspace.price_action,
    }


@transaction.atomic
def save_snapshot(workspace: Workspace, data: dict, base_version: int | None) -> int:
    """Make the workspace exactly match a validated snapshot. Optimistic concurrency via base_version."""
    workspace = Workspace.objects.select_for_update().get(pk=workspace.pk)
    if base_version is not None and base_version != workspace.version:
        raise VersionConflict(workspace.version)

    workspace.appearance = data["appearance"]
    workspace.price_action = data["priceAction"]
    workspace.active_watchlist = resolve_watchlist(workspace.owner, data["activeWatchlistId"])
    workspace.save(update_fields=["appearance", "price_action", "active_watchlist", "updated_at"])

    chart = workspace.main_chart()
    c = data["chart"]
    chart.instrument_id, chart.timeframe = c["instrumentId"], c["timeframe"]
    chart.chart_type, chart.price_scale_mode = c["chartType"], c["priceScaleMode"]
    chart.indicator_layout = data["indicators"]["layout"]
    chart.save()

    _replace(Indicator, chart.indicators.all(), {"chart": chart}, data["indicators"]["items"], indicator_fields, INDICATOR_FIELDS)
    _replace(Drawing, workspace.drawings.all(), {"workspace": workspace}, data["drawings"], drawing_fields, DRAWING_FIELDS)
    return workspace.bump()


def _replace(model, existing_qs, parent: dict, items: list[dict], to_fields, field_names: list[str]) -> None:
    """Upsert `items` (in order) and delete every existing row not among them."""
    existing = {row.key: row for row in existing_qs}
    keep = {item["id"] for item in items}
    stale = [row.pk for key, row in existing.items() if key not in keep]
    if stale:
        model.objects.filter(pk__in=stale).delete()
    to_create, to_update = [], []
    for position, item in enumerate(items):
        fields = {**to_fields(item), "position": position}
        row = existing.get(item["id"])
        if row is None:
            to_create.append(model(key=item["id"], **parent, **fields))
        else:
            for name, value in fields.items():
                setattr(row, name, value)
            row.updated_at = timezone.now()
            to_update.append(row)
    model.objects.bulk_create(to_create, batch_size=1000)
    model.objects.bulk_update(to_update, [*field_names, "position", "updated_at"], batch_size=1000)


# --------------------------------------------------------------------------- drawings


@transaction.atomic
def sync_drawings(workspace: Workspace, upsert: list[dict], delete: list[str], order: list[str] | None, force: bool) -> dict:
    """
    Apply a batch of drawing changes (SRS §8.5 bulk-sync).

    Conflicts are resolved per drawing, last write wins by the frontend's `updatedAt`: an incoming
    drawing older than the stored one is skipped and the stored copy is returned under `conflicts`
    (unless `force`). Deleting an id that doesn't exist is not an error.
    """
    workspace = Workspace.objects.select_for_update().get(pk=workspace.pk)
    keys = {d["id"] for d in upsert}
    existing = {d.key: d for d in workspace.drawings.filter(key__in=keys)}

    deleted = list(workspace.drawings.filter(key__in=delete).values_list("key", flat=True))
    if deleted:
        workspace.drawings.filter(key__in=deleted).delete()

    current = workspace.drawings.count()
    new_count = sum(1 for d in upsert if d["id"] not in existing)
    if current + new_count > MAX_DRAWINGS:
        raise LimitExceeded(f"A workspace can hold up to {MAX_DRAWINGS} drawings.")

    next_position = (workspace.drawings.order_by("-position").values_list("position", flat=True).first() or 0) + 1
    to_create, to_update, conflicts, upserted = [], [], [], []
    for item in upsert:
        row = existing.get(item["id"])
        if row is None:
            to_create.append(Drawing(workspace=workspace, key=item["id"], position=next_position, **drawing_fields(item)))
            next_position += 1
        elif not force and row.client_updated_at > item["updatedAt"]:
            conflicts.append(drawing_to_api(row))
            continue
        else:
            for name, value in drawing_fields(item).items():
                setattr(row, name, value)
            row.updated_at = timezone.now()
            to_update.append(row)
        upserted.append(item["id"])
    Drawing.objects.bulk_create(to_create, batch_size=1000)
    Drawing.objects.bulk_update(to_update, [*DRAWING_FIELDS, "updated_at"], batch_size=1000)

    if order is not None:
        _reorder(workspace.drawings.all(), order)

    version = workspace.bump() if (upserted or deleted or order is not None) else workspace.version
    return {"upserted": upserted, "deleted": deleted, "conflicts": conflicts, "version": version}


def _reorder(queryset, order: list[str]) -> None:
    """Positions follow `order`; rows not listed keep their relative order after the listed ones."""
    rows = list(queryset)
    rank = {key: i for i, key in enumerate(dict.fromkeys(order))}
    rows.sort(key=lambda r: (rank.get(r.key, len(rank)), r.position))
    for position, row in enumerate(rows):
        row.position = position
    queryset.model.objects.bulk_update(rows, ["position"], batch_size=1000)


def next_position(queryset) -> int:
    top = queryset.order_by("-position").values_list("position", flat=True).first()
    return 0 if top is None else top + 1
