import json

import pytest

from apps.marketdata.providers.base import RateLimited
from apps.marketdata.providers.ctrader_client import CTraderClient, CTraderError, bar_from_trendbar


class FakeConn:
    """Answers each request with a canned reply; a heartbeat comes first to check it is skipped."""

    def __init__(self, replies):
        self.replies, self.sent, self.queue = replies, [], []

    def send(self, raw):
        msg = json.loads(raw)
        self.sent.append(msg)
        if msg["payloadType"] == 51:
            return
        kind, body = self.replies[msg["payloadType"]]
        self.queue += [
            json.dumps({"payloadType": 51}),
            json.dumps({"clientMsgId": msg["clientMsgId"], "payloadType": kind, "payload": body}),
        ]

    def recv(self, timeout=None):
        return self.queue.pop(0)

    def close(self):
        pass


def client(replies):
    conn = FakeConn({2100: (2101, {}), **replies})
    return CTraderClient("id", "secret", connector=lambda url: conn), conn


def test_bars_are_decoded_from_relative_prices():
    bar = bar_from_trendbar(
        {"low": 108123, "deltaOpen": 10, "deltaHigh": 50, "deltaClose": 20, "utcTimestampInMinutes": 29000000, "volume": 7}
    )
    assert bar == {"time": 29000000 * 60, "open": 1.08133, "high": 1.08173, "low": 1.08123, "close": 1.08143, "volume": 7.0}


def test_auth_accounts_and_trendbars():
    c, conn = client(
        {
            2149: (2150, {"ctidTraderAccount": [{"ctidTraderAccountId": 42, "isLive": False}]}),
            2102: (2103, {"ctidTraderAccountId": 42}),
            2137: (
                2138,
                {
                    "trendbar": [{"low": 2, "deltaClose": 1, "utcTimestampInMinutes": 2}, {"low": 1, "utcTimestampInMinutes": 1}],
                    "hasMore": True,
                },
            ),
        }
    )
    with c:
        assert conn.sent[0]["payload"] == {"clientId": "id", "clientSecret": "secret"}
        assert c.accounts("tok")[0]["ctidTraderAccountId"] == 42
        c.authorize(42, "tok")
        c.authorize(42, "tok")  # once per connection
        bars, more = c.trendbars(42, 1, "1H", 3600, 7200)
    assert [b["time"] for b in bars] == [60, 120] and more
    req = next(m for m in conn.sent if m["payloadType"] == 2137)["payload"]
    assert req["period"] == "H1" and req["fromTimestamp"] == 3_600_000
    assert sum(m["payloadType"] == 2102 for m in conn.sent) == 1
    assert any(m["payloadType"] == 51 for m in conn.sent)  # heartbeat answered


def test_errors_are_raised():
    c, _ = client({2149: (2142, {"errorCode": "CH_ACCESS_TOKEN_INVALID", "description": "Invalid token"})})
    with c, pytest.raises(CTraderError) as exc:
        c.accounts("bad")
    assert exc.value.status == 401 and "Invalid token" in str(exc.value)
    c, _ = client({2149: (50, {"errorCode": "REQUEST_FREQUENCY_EXCEEDED"})})
    with c, pytest.raises(RateLimited):
        c.accounts("x")
