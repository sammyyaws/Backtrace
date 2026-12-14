import copy

import pytest

from apps.workspaces.models import MAX_DRAWINGS

pytestmark = pytest.mark.django_db

BTC = "binance:BTCUSDT"


def drawing(id_, updated=1000, **extra):
    return {
        "id": id_,
        "tool": "trendline",
        "name": "Trend line",
        "instrumentId": BTC,
        "anchors": [{"time": 1700000000, "price": 100.5}, {"time": 1700003600, "price": 110}],
        "style": {"color": "#00e2fb", "width": 2},
        "props": {},
        "visible": True,
        "locked": False,
        "createdAt": 1000,
        "updatedAt": updated,
        **extra,
    }


def indicator(id_, **extra):
    return {
        "id": id_,
        "type": "ema",
        "name": None,
        "params": {"length": 20},
        "styles": {},
        "visible": True,
        "locked": False,
        "paneId": "main",
        "createdAt": 1000,
        "updatedAt": 1000,
        **extra,
    }


SNAPSHOT = {
    "chart": {"instrumentId": BTC, "timeframe": "4H", "chartType": "heikinAshi", "priceScaleMode": "log"},
    "appearance": {"gridVisible": False, "colors": {}},
    "activeWatchlistId": "default",
    "drawings": {"byId": {"d1": drawing("d1"), "d2": drawing("d2", groupId="g1")}, "order": ["d2", "d1"]},
    "indicators": {
        "byId": {"i1": indicator("i1"), "i2": indicator("i2", type="rsi", paneId="p1")},
        "order": ["i1", "i2"],
        "panes": [{"id": "p1", "size": 1, "collapsed": False, "visible": True}],
        "mainSize": 3,
    },
    "priceAction": {"enabled": True, "scope": "external"},
}


@pytest.fixture
def ws(auth_client):
    response = auth_client.post("/api/workspaces/", {"id": "ws1", "name": "Main"}, format="json")
    assert response.status_code == 201
    return "ws1"


def test_create_list_and_isolation(auth_client, other_client, ws):
    listed = auth_client.get("/api/workspaces/").json()
    assert [w["id"] for w in listed] == ["ws1"] and listed[0]["version"] == 1
    assert other_client.get("/api/workspaces/").json() == []
    for method in ("get", "delete"):
        assert getattr(other_client, method)("/api/workspaces/ws1/").status_code == 404
    assert other_client.get("/api/workspaces/ws1/snapshot/").status_code == 404
    assert other_client.post("/api/workspaces/ws1/drawings/bulk-sync/", {"upsert": [drawing("x")]}, format="json").status_code == 404
    # Another user may use the same id for their own workspace.
    assert other_client.post("/api/workspaces/", {"id": "ws1", "name": "Theirs"}, format="json").status_code == 201


def test_snapshot_round_trip(auth_client, ws):
    auth_client.post("/api/watchlists/", {"id": "default", "name": "Watchlist"}, format="json")
    saved = auth_client.put("/api/workspaces/ws1/snapshot/", {"baseVersion": 1, "snapshot": SNAPSHOT}, format="json")
    assert saved.status_code == 200, saved.json()
    assert saved.json()["version"] == 2 and saved["X-Workspace-Version"] == "2"

    loaded = auth_client.get("/api/workspaces/ws1/snapshot/").json()
    assert loaded["version"] == 2
    assert loaded["snapshot"] == SNAPSHOT


def test_snapshot_replaces_and_removes(auth_client, ws):
    auth_client.put("/api/workspaces/ws1/snapshot/", {"snapshot": SNAPSHOT}, format="json")
    smaller = copy.deepcopy(SNAPSHOT)
    del smaller["drawings"]["byId"]["d2"]
    smaller["drawings"]["order"] = ["d1"]
    smaller["drawings"]["byId"]["d1"]["name"] = "Renamed"
    smaller["indicators"] = {"byId": {}, "order": [], "panes": [], "mainSize": 3}
    auth_client.put("/api/workspaces/ws1/snapshot/", {"snapshot": smaller}, format="json")
    loaded = auth_client.get("/api/workspaces/ws1/snapshot/").json()["snapshot"]
    assert list(loaded["drawings"]["byId"]) == ["d1"] and loaded["drawings"]["byId"]["d1"]["name"] == "Renamed"
    assert loaded["indicators"]["byId"] == {}


def test_snapshot_version_conflict(auth_client, ws):
    assert auth_client.put("/api/workspaces/ws1/snapshot/", {"baseVersion": 1, "snapshot": SNAPSHOT}, format="json").status_code == 200
    stale = auth_client.put("/api/workspaces/ws1/snapshot/", {"baseVersion": 1, "snapshot": SNAPSHOT}, format="json")
    assert stale.status_code == 409 and stale.json()["version"] == 2


def test_snapshot_validation_points_at_the_bad_object(auth_client, ws):
    bad = copy.deepcopy(SNAPSHOT)
    bad["drawings"]["byId"]["d1"]["anchors"] = [{"time": "soon", "price": 1}]
    bad["chart"]["timeframe"] = "7m"
    errors = auth_client.put("/api/workspaces/ws1/snapshot/", {"snapshot": bad}, format="json").json()
    assert "anchors" in errors["drawings"]["d1"] and "timeframe" in errors["chart"]


def test_unknown_watchlist_is_ignored_not_an_error(auth_client, ws):
    snap = {**SNAPSHOT, "activeWatchlistId": "not-mine"}
    assert auth_client.put("/api/workspaces/ws1/snapshot/", {"snapshot": snap}, format="json").status_code == 200
    assert auth_client.get("/api/workspaces/ws1/snapshot/").json()["snapshot"]["activeWatchlistId"] is None


class TestDrawings:
    def test_crud_and_versions(self, auth_client, ws):
        created = auth_client.post("/api/workspaces/ws1/drawings/", drawing("d1"), format="json")
        assert created.status_code == 201 and created["X-Workspace-Version"] == "2"
        assert auth_client.post("/api/workspaces/ws1/drawings/", drawing("d1"), format="json").status_code == 400

        patched = auth_client.patch("/api/workspaces/ws1/drawings/d1/", {"locked": True, "updatedAt": 5000}, format="json")
        assert patched.json()["locked"] is True and patched.json()["updatedAt"] == 5000
        assert patched.json()["anchors"] == drawing("d1")["anchors"]  # untouched fields kept

        assert auth_client.get("/api/workspaces/ws1/drawings/?instrument=binance:ETHUSDT").json() == []
        assert auth_client.delete("/api/workspaces/ws1/drawings/d1/").status_code == 204
        assert auth_client.get("/api/workspaces/ws1/drawings/d1/").status_code == 404
        assert auth_client.get("/api/workspaces/ws1/").json()["version"] == 4  # created 2, edited 3, deleted 4

    def test_bulk_sync_last_write_wins(self, auth_client, ws):
        url = "/api/workspaces/ws1/drawings/bulk-sync/"
        first = auth_client.post(url, {"upsert": [drawing("a", 2000), drawing("b", 2000)]}, format="json").json()
        assert first["upserted"] == ["a", "b"] and first["conflicts"] == []

        # "a" is older than the stored copy -> conflict; "b" is newer -> applied; "c" deleted (missing is fine).
        older = drawing("a", 1500, name="old")
        newer = drawing("b", 3000, name="new")
        result = auth_client.post(url, {"upsert": [older, newer], "delete": ["c"], "order": ["b", "a"]}, format="json").json()
        assert result["upserted"] == ["b"]
        assert [c["id"] for c in result["conflicts"]] == ["a"] and result["conflicts"][0]["name"] == "Trend line"
        listed = auth_client.get("/api/workspaces/ws1/drawings/").json()
        assert [d["id"] for d in listed] == ["b", "a"] and listed[0]["name"] == "new"

        forced = auth_client.post(url, {"upsert": [older], "force": True}, format="json").json()
        assert forced["upserted"] == ["a"]

        gone = auth_client.post(url, {"delete": ["a"]}, format="json").json()
        assert gone["deleted"] == ["a"]

    def test_limit(self, auth_client, ws, monkeypatch):
        from apps.workspaces import services

        monkeypatch.setattr(services, "MAX_DRAWINGS", 2)
        url = "/api/workspaces/ws1/drawings/bulk-sync/"
        response = auth_client.post(url, {"upsert": [drawing("a"), drawing("b"), drawing("c")]}, format="json")
        assert response.status_code == 400 and "2 drawings" in response.json()["detail"]
        assert auth_client.get("/api/workspaces/ws1/drawings/").json() == []  # nothing half-applied
        assert MAX_DRAWINGS == 5000

    def test_large_sync_is_fast_enough(self, auth_client, ws):
        import time

        batch = [drawing(f"d{i}") for i in range(2000)]
        start = time.perf_counter()
        response = auth_client.post("/api/workspaces/ws1/drawings/bulk-sync/", {"upsert": batch}, format="json")
        elapsed = time.perf_counter() - start
        assert response.status_code == 200 and len(response.json()["upserted"]) == 2000
        assert elapsed < 10, f"2000 drawings took {elapsed:.1f}s"


class TestChartsAndIndicators:
    def test_chart_patch(self, auth_client, ws):
        charts = auth_client.get("/api/workspaces/ws1/charts/").json()
        assert charts[0]["id"] == "main" and charts[0]["timeframe"] == "1H"
        ok = auth_client.patch("/api/workspaces/ws1/charts/main/", {"timeframe": "45m", "priceScaleMode": "log"}, format="json")
        assert ok.json()["timeframe"] == "45m"
        bad = auth_client.patch("/api/workspaces/ws1/charts/main/", {"timeframe": "7m"}, format="json")
        assert bad.status_code == 400

    def test_indicator_crud(self, auth_client, ws):
        base = "/api/workspaces/ws1/charts/main/indicators/"
        assert auth_client.post(base, indicator("i1"), format="json").status_code == 201
        patched = auth_client.patch(f"{base}i1/", {"params": {"length": 50}}, format="json").json()
        assert patched["params"] == {"length": 50} and patched["type"] == "ema"
        assert [i["id"] for i in auth_client.get(base).json()] == ["i1"]
        assert auth_client.delete(f"{base}i1/").status_code == 204


def test_duplicate_open_and_delete(auth_client, ws):
    auth_client.put("/api/workspaces/ws1/snapshot/", {"snapshot": SNAPSHOT}, format="json")
    copy_ = auth_client.post("/api/workspaces/ws1/duplicate/", {}, format="json").json()
    assert copy_["name"] == "Main copy" and copy_["id"] != "ws1"
    duplicate = auth_client.get(f"/api/workspaces/{copy_['id']}/snapshot/").json()["snapshot"]
    assert duplicate["drawings"] == SNAPSHOT["drawings"] and duplicate["chart"] == SNAPSHOT["chart"]

    auth_client.post(f"/api/workspaces/{copy_['id']}/open/")
    assert auth_client.get("/api/preferences/").json()["active_workspace"] is not None

    assert auth_client.delete("/api/workspaces/ws1/").status_code == 204
    assert [w["id"] for w in auth_client.get("/api/workspaces/").json()] == [copy_["id"]]


def test_workspace_patch(auth_client, ws):
    data = auth_client.patch("/api/workspaces/ws1/", {"name": "Swing", "priceAction": {"scope": "both"}}, format="json").json()
    assert data["name"] == "Swing" and data["priceAction"] == {"scope": "both"} and data["version"] == 2
    assert auth_client.patch("/api/workspaces/ws1/", {"appearance": []}, format="json").status_code == 400
