"""
Generate independent reference values for the indicator engine tests.

    pip install TA-Lib numpy
    python3 scripts/indicators/generate_reference.py

Writes src/lib/indicators/__fixtures__/reference.json with:
  - a deterministic OHLCV dataset (and a second "compare" instrument for correlation/beta)
  - reference outputs from TA-Lib (C library, widely used) where TA-Lib has the indicator
  - plain NumPy implementations (whole-array formulas, no streaming state) for the rest

The TypeScript engine computes bar-by-bar with incremental state, so agreeing with whole-array
reference code is a real cross-check, not the same code run twice (Indicator Engine SRS section 22).

Warm-up conventions differ slightly between libraries (how the first EMA/RMA value is seeded), so
the tests compare the tail of the series, after every indicator has long converged.
"""
import json
import math
import os

import numpy as np
import talib

N = 600
rng = np.random.default_rng(42)

# Hourly bars starting at a day boundary (2024-01-01 00:00 UTC) so period-based indicators line up.
t0 = 1704067200
time = np.array([t0 + i * 3600 for i in range(N)], dtype=float)
ret = rng.normal(0, 0.01, N)
close = 100 * np.exp(np.cumsum(ret))
open_ = np.concatenate([[close[0]], close[:-1]]) * (1 + rng.normal(0, 0.002, N))
high = np.maximum(open_, close) * (1 + np.abs(rng.normal(0, 0.004, N)))
low = np.minimum(open_, close) * (1 - np.abs(rng.normal(0, 0.004, N)))
volume = np.round(rng.uniform(100, 1000, N), 2)
compare = close * (1 + 0.5 * rng.normal(0, 0.01, N).cumsum() / 10)
# Round the inputs to what the JSON stores, so both sides compute from exactly the same numbers.
open_, high, low, close, volume, compare = (np.round(a, 10) for a in (open_, high, low, close, volume, compare))

R = lambda a: [None if (v is None or (isinstance(v, float) and math.isnan(v))) else round(float(v), 10) for v in a]
ref = {}

# ---- TA-Lib --------------------------------------------------------------------------------------
ref["sma"] = R(talib.SMA(close, 20))
ref["ema"] = R(talib.EMA(close, 20))
ref["wma"] = R(talib.WMA(close, 20))
ref["dema"] = R(talib.DEMA(close, 20))
ref["tema"] = R(talib.TEMA(close, 20))
ref["rsi"] = R(talib.RSI(close, 14))
m, s, h = talib.MACD(close, 12, 26, 9)
ref["macd.macd"], ref["macd.signal"], ref["macd.hist"] = R(m), R(s), R(h)
u, mid, lo = talib.BBANDS(close, 20, 2, 2, 0)
ref["bb.upper"], ref["bb.basis"], ref["bb.lower"] = R(u), R(mid), R(lo)
ref["atr"] = R(talib.ATR(high, low, close, 14))
k, d = talib.STOCH(high, low, close, fastk_period=14, slowk_period=1, slowk_matype=0, slowd_period=3, slowd_matype=0)
ref["stoch.k"], ref["stoch.d"] = R(k), R(d)
ref["cci"] = R(talib.CCI(high, low, close, 20))
ref["willr"] = R(talib.WILLR(high, low, close, 14))
ref["roc"] = R(talib.ROC(close, 9))
ref["mom"] = R(talib.MOM(close, 10))
ref["obv"] = R(talib.OBV(close, volume))
ref["mfi"] = R(talib.MFI(high, low, close, volume, 14))
ref["ad"] = R(talib.AD(high, low, close, volume))
ref["adx"] = R(talib.ADX(high, low, close, 14))
ref["dmi.plus"] = R(talib.PLUS_DI(high, low, close, 14))
ref["dmi.minus"] = R(talib.MINUS_DI(high, low, close, 14))
ad, au = talib.AROON(high, low, 14)
ref["aroon.up"], ref["aroon.down"] = R(au), R(ad)
ref["uo"] = R(talib.ULTOSC(high, low, close, 7, 14, 28))
ref["stdev"] = R(talib.STDDEV(close, 20, 1))
ref["linreg"] = R(talib.LINEARREG(close, 25))
ref["linreg-slope"] = R(talib.LINEARREG_SLOPE(close, 20))
ref["correlation"] = R(talib.CORREL(close, compare, 20))
ref["dc.upper"] = R(talib.MAX(high, 20))
ref["dc.lower"] = R(talib.MIN(low, 20))
ref["psar"] = R(talib.SAR(high, low, 0.02, 0.2))

# ---- NumPy whole-array references -----------------------------------------------------------------
def nan(n=N):
    return np.full(n, np.nan)

def ema_np(x, n):
    """EMA seeded with the SMA of the first n valid values (same convention as Pine and TA-Lib)."""
    out = nan(len(x))
    idx = np.where(~np.isnan(x))[0]
    if len(idx) < n:
        return out
    start = idx[0]
    a = 2 / (n + 1)
    v = np.mean(x[start:start + n])
    out[start + n - 1] = v
    for i in range(start + n, len(x)):
        v = a * x[i] + (1 - a) * v
        out[i] = v
    return out

def rma_np(x, n):
    out = nan(len(x))
    idx = np.where(~np.isnan(x))[0]
    start = idx[0]
    v = np.mean(x[start:start + n])
    out[start + n - 1] = v
    for i in range(start + n, len(x)):
        v = (x[i] + (n - 1) * v) / n
        out[i] = v
    return out

def rolling(x, n, fn):
    out = nan(len(x))
    for i in range(n - 1, len(x)):
        w = x[i - n + 1:i + 1]
        if not np.isnan(w).any():
            out[i] = fn(w)
    return out

prev_close = np.concatenate([[np.nan], close[:-1]])
tr = np.where(np.isnan(prev_close), high - low, np.maximum(high - low, np.maximum(abs(high - prev_close), abs(low - prev_close))))

# HMA
def wma_np(x, n):
    wts = np.arange(1, n + 1)
    return rolling(x, n, lambda w: np.dot(w, wts) / wts.sum())
half = wma_np(close, 10); full = wma_np(close, 20)
ref["hma"] = R(wma_np(2 * half - full, int(math.sqrt(20))))

# VWMA
ref["vwma"] = R(rolling(close * volume, 20, np.sum) / rolling(volume, 20, np.sum))

# Keltner (EMA basis, ATR = RMA of TR over 10), mult 2
kb = ema_np(close, 20); katr = rma_np(tr, 10)
ref["kc.upper"], ref["kc.basis"], ref["kc.lower"] = R(kb + 2 * katr), R(kb), R(kb - 2 * katr)

# TSI 25/13
pc = np.concatenate([[np.nan], np.diff(close)])
num = ema_np(ema_np(pc, 25), 13); den = ema_np(ema_np(np.abs(pc), 25), 13)
ref["tsi"] = R(100 * num / den)

# CMF 20
clv = np.where(high == low, 0, ((close - low) - (high - close)) / (high - low))
ref["cmf"] = R(rolling(clv * volume, 20, np.sum) / rolling(volume, 20, np.sum))

# Force index 13
ref["force"] = R(ema_np(pc * volume, 13))

# Vortex 14
pl = np.concatenate([[np.nan], low[:-1]]); ph = np.concatenate([[np.nan], high[:-1]])
trv = np.where(np.isnan(prev_close), np.nan, tr)
ref["vortex.plus"] = R(rolling(np.abs(high - pl), 14, np.sum) / rolling(trv, 14, np.sum))
ref["vortex.minus"] = R(rolling(np.abs(low - ph), 14, np.sum) / rolling(trv, 14, np.sum))

# Z-score 20 (population std)
ref["zscore"] = R((close - rolling(close, 20, np.mean)) / rolling(close, 20, np.std))

# Standard error of regression 20
def stderr(w):
    x = np.arange(len(w)); b, a = np.polyfit(x, w, 1)
    return math.sqrt(np.sum((w - (a + b * x)) ** 2) / (len(w) - 2))
ref["std-error"] = R(rolling(close, 20, stderr))

# Beta 20 on simple returns: cov(close returns, compare returns) / var(compare returns)
ra = np.concatenate([[np.nan], np.diff(close) / close[:-1]])
rb = np.concatenate([[np.nan], np.diff(compare) / compare[:-1]])
beta = nan()
for i in range(20, N):
    a = ra[i - 19:i + 1]; b = rb[i - 19:i + 1]
    beta[i] = np.mean((a - a.mean()) * (b - b.mean())) / np.var(b)
ref["beta"] = R(beta)

# VWAP, daily anchor, hlc3
tp = (high + low + close) / 3
day = (time // 86400).astype(int)
vw = nan()
for dd in np.unique(day):
    m_ = day == dd
    vw[m_] = np.cumsum((tp * volume)[m_]) / np.cumsum(volume[m_])
ref["vwap"] = R(vw)

# Standard pivots, daily: levels from the previous complete UTC day
P = nan(); R1 = nan(); S1 = nan()
days = np.unique(day)
for j in range(1, len(days)):
    pm = day == days[j - 1]; cm = day == days[j]
    H, L, Cc = high[pm].max(), low[pm].min(), close[pm][-1]
    p = (H + L + Cc) / 3
    P[cm], R1[cm], S1[cm] = p, 2 * p - L, 2 * p - H
ref["pivots.P"], ref["pivots.R1"], ref["pivots.S1"] = R(P), R(R1), R(S1)

# Ichimoku conversion / base (Donchian midpoints)
mid9 = (rolling(high, 9, np.max) + rolling(low, 9, np.min)) / 2
mid26 = (rolling(high, 26, np.max) + rolling(low, 26, np.min)) / 2
ref["ichimoku.conv"], ref["ichimoku.base"] = R(mid9), R(mid26)

out = {
    "description": "Generated by scripts/indicators/generate_reference.py (TA-Lib %s + NumPy). Do not edit by hand." % talib.__version__,
    "data": {"time": time.tolist(), "open": R(open_), "high": R(high), "low": R(low), "close": R(close), "volume": R(volume), "compare": R(compare)},
    "reference": ref,
}
path = os.path.join(os.path.dirname(__file__), "..", "..", "src", "lib", "indicators", "__fixtures__", "reference.json")
os.makedirs(os.path.dirname(path), exist_ok=True)
with open(path, "w") as f:
    json.dump(out, f)
print("wrote", os.path.normpath(path), len(ref), "reference series")
