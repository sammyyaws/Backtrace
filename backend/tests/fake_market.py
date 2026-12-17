"""A fake price feed for backtesting and journal tests: flat prices with chosen 1m bars overridden."""

import time
from decimal import Decimal

BTC, ETH, USDJPY = "binance:BTCUSDT", "binance:ETHUSDT", "dukascopy:USDJPY"
START = 1_700_000_040  # 2023-11-14, on a minute
M = 60


class FakeMarket:
    """1m bars: a flat price per instrument, with chosen bars overridden. Daily bars for has_history."""

    def __init__(self):
        self.base = {BTC: Decimal(100), ETH: Decimal(2000), USDJPY: Decimal(150)}
        self.bars: dict[tuple[str, int], tuple] = {}
        self.empty: set[str] = set()

    def set(self, instrument_id, t, o, h, low, c):
        self.bars[(instrument_id, t)] = tuple(Decimal(str(x)) for x in (o, h, low, c))

    def bar(self, iid, t):
        if (iid, t) in self.bars:
            o, h, low, c = self.bars[(iid, t)]
        else:
            # flat at the close of the latest overridden bar before t, else the base price
            prior = [k[1] for k in self.bars if k[0] == iid and k[1] < t]
            p = self.bars[(iid, max(prior))][3] if prior else self.base[iid]
            o = h = low = c = p
        return {"time": t, "open": float(o), "high": float(h), "low": float(low), "close": float(c)}

    def tf_bar(self, iid, t, step):
        """A bar of any timeframe, built from the 1m bars inside it."""
        if step == M:
            return self.bar(iid, t)
        minutes = [self.bar(iid, m) for m in range(t, t + step, M)] if step <= 4 * 3600 else [self.bar(iid, t), self.bar(iid, t + step - M)]
        return {"time": t, "open": minutes[0]["open"], "high": max(x["high"] for x in minutes),
                "low": min(x["low"] for x in minutes), "close": minutes[-1]["close"]}  # fmt: skip

    def get_candles(self, instrument, timeframe, *, start=None, end=None, limit=500, **_):
        from apps.marketdata.timeframes import seconds

        iid = instrument.id
        if iid in self.empty:
            return {"candles": [], "partial": False}
        step = seconds(timeframe)
        end = end if end is not None else int(time.time())
        start = start if start is not None else end - (limit - 1) * step
        times = [t for t in range(start - start % step, end + 1, step) if t >= START - 30 * 86_400][-limit:]
        return {"candles": [self.tf_bar(iid, t, step) for t in times], "partial": False}
