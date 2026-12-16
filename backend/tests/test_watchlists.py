import pytest

pytestmark = pytest.mark.django_db

BTC, ETH, GOLD = "binance:BTCUSDT", "binance:ETHUSDT", "unassigned:XAUUSD"


def test_seed_catalog_has_no_placeholders(client):
    assert [i["id"] for i in client.get("/api/instruments/").json()] == [BTC, ETH, "binance:SOLUSDT"]


def test_instruments_are_public_and_searchable(client, placeholders):
    all_ = client.get("/api/instruments/").json()
    assert len(all_) == 5 and all_[0]["id"] == BTC and all_[0]["pricePrecision"] == 2
    assert [i["id"] for i in client.get("/api/instruments/search/?q=gold").json()] == [GOLD]
    assert client.get(f"/api/instruments/{BTC}/").json()["symbol"] == "BTCUSD"
    assert client.get("/api/instruments/?status=active").json().__len__() == 3
    assert client.get("/api/instruments/nope:X/").status_code == 404


def test_every_user_can_have_a_default_list(auth_client, other_client):
    """The frontend gives everyone a watchlist with id "default": ids are per user."""
    for c in (auth_client, other_client):
        response = c.post("/api/watchlists/", {"id": "default", "name": "Watchlist", "instrumentIds": [BTC, ETH]}, format="json")
        assert response.status_code == 201
        assert response.json()["instrumentIds"] == [BTC, ETH]
    duplicate = auth_client.post("/api/watchlists/", {"id": "default", "name": "Again"}, format="json")
    assert duplicate.status_code == 400


def test_lists_are_private(auth_client, other_client):
    auth_client.post("/api/watchlists/", {"id": "mine", "name": "Mine"}, format="json")
    assert other_client.get("/api/watchlists/").json() == []
    assert other_client.get("/api/watchlists/mine/").status_code == 404
    assert other_client.patch("/api/watchlists/mine/", {"name": "x"}, format="json").status_code == 404
    assert other_client.delete("/api/watchlists/mine/").status_code == 404


def test_replace_order_and_items(auth_client, placeholders):
    auth_client.post("/api/watchlists/", {"id": "w", "name": "W", "instrumentIds": [BTC]}, format="json")
    data = auth_client.patch("/api/watchlists/w/", {"instrumentIds": [ETH, BTC, ETH]}, format="json").json()
    assert data["instrumentIds"] == [ETH, BTC]  # repeats dropped, order kept

    item = auth_client.post("/api/watchlists/w/items/", {"instrumentId": GOLD}, format="json")
    assert item.status_code == 201 and item.json()["position"] == 2
    assert auth_client.post("/api/watchlists/w/items/", {"instrumentId": GOLD}, format="json").status_code == 400
    assert auth_client.delete(f"/api/watchlists/w/items/{item.json()['id']}/").status_code == 204
    assert auth_client.get("/api/watchlists/w/").json()["instrumentIds"] == [ETH, BTC]


def test_validation(auth_client):
    response = auth_client.post("/api/watchlists/", {"id": "bad id!", "name": " ", "instrumentIds": ["nope:X"]}, format="json")
    assert set(response.json()) == {"id", "name", "instrumentIds"}
    auth_client.post("/api/watchlists/", {"id": "w", "name": "W"}, format="json")
    assert auth_client.patch("/api/watchlists/w/", {"id": "other"}, format="json").status_code == 400


def test_server_generates_an_id_when_missing(auth_client):
    data = auth_client.post("/api/watchlists/", {"name": "Generated"}, format="json").json()
    assert len(data["id"]) == 21
