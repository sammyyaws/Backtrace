"""
Dukascopy: deep historical candles (forex since 2003, stock indices since 2011-2014, metals, oil) from
Dukascopy Bank's public historical datafeed. History only, no live stream, so it suits replay and
backtesting: SaysTicks instruments "dukascopy:EURUSD", "dukascopy:USA500IDXUSD", ...

Files (LZMA-compressed .bi5), BID side, times in UTC:
  {root}/{SYMBOL}/{YYYY}/BID_candles_day_1.bi5              daily bars of a year
  {root}/{SYMBOL}/{YYYY}/{MM}/BID_candles_hour_1.bi5        hourly bars of a month   (MM is 00-11)
  {root}/{SYMBOL}/{YYYY}/{MM}/{DD}/BID_candles_min_1.bi5    1-minute bars of a day
Each record is 24 bytes, big-endian: seconds from the file's start, open, close, low, high (integers
in points: price = value / the instrument's decimal factor) and volume (float32).

A period's file appears once the period is over, so the current month's hours and the current year's
days are built from the finer files, and today's minutes appear tomorrow: `coverage_until` tells the
engine not to record today as fetched.

Before public or commercial use, check Dukascopy's terms for storing and redistributing its data and
record the outcome on the Provider row (spec §22).
"""

import lzma
import struct
import time
from datetime import UTC, datetime
from decimal import Decimal

import httpx
from django.conf import settings

from ..schemas import Candle
from .base import ProviderAdapter, ProviderConfig, ProviderError, RateLimited

RECORD = struct.Struct(">5if")
DAY = 86_400

# Datafeed symbol -> (display symbol, name, asset class, decimal factor, price decimals).
# Decimal factors are Dukascopy's own (instrument metadata of its datafeed).
INSTRUMENTS: dict[str, tuple[str, str, str, int, int]] = {
    "EURUSD": ("EURUSD", "Euro / US Dollar", "forex", 100_000, 5),
    "GBPUSD": ("GBPUSD", "British Pound / US Dollar", "forex", 100_000, 5),
    "USDJPY": ("USDJPY", "US Dollar / Japanese Yen", "forex", 1_000, 3),
    "AUDUSD": ("AUDUSD", "Australian Dollar / US Dollar", "forex", 100_000, 5),
    "USDCAD": ("USDCAD", "US Dollar / Canadian Dollar", "forex", 100_000, 5),
    "USDCHF": ("USDCHF", "US Dollar / Swiss Franc", "forex", 100_000, 5),
    "NZDUSD": ("NZDUSD", "New Zealand Dollar / US Dollar", "forex", 100_000, 5),
    "EURGBP": ("EURGBP", "Euro / British Pound", "forex", 100_000, 5),
    "EURJPY": ("EURJPY", "Euro / Japanese Yen", "forex", 1_000, 3),
    "GBPJPY": ("GBPJPY", "British Pound / Japanese Yen", "forex", 1_000, 3),
    "AUDJPY": ("AUDJPY", "Australian Dollar / Japanese Yen", "forex", 1_000, 3),
    "EURCHF": ("EURCHF", "Euro / Swiss Franc", "forex", 100_000, 5),
    "XAUUSD": ("XAUUSD", "Gold / US Dollar", "commodity", 1_000, 3),
    "XAGUSD": ("XAGUSD", "Silver / US Dollar", "commodity", 1_000, 3),
    "BRENTCMDUSD": ("BRENT", "Brent Crude Oil", "commodity", 1_000, 3),
    "LIGHTCMDUSD": ("WTI", "US Light Crude Oil", "commodity", 1_000, 3),
    "USA500IDXUSD": ("US500", "USA 500 Index", "index", 1_000, 2),
    "USATECHIDXUSD": ("US100", "USA 100 Tech Index", "index", 1_000, 2),
    "USA30IDXUSD": ("US30", "USA 30 Index", "index", 1_000, 2),
    "DEUIDXEUR": ("GER40", "Germany 40 Index", "index", 1_000, 2),
    "GBRIDXGBP": ("UK100", "UK 100 Index", "index", 1_000, 2),
    "FRAIDXEUR": ("FRA40", "France 40 Index", "index", 1_000, 2),
    "EUSIDXEUR": ("EU50", "Europe 50 Index", "index", 1_000, 2),
    "JPNIDXJPY": ("JP225", "Japan 225 Index", "index", 1_000, 2),
    "AUSIDXAUD": ("AUS200", "Australia 200 Index", "index", 1_000, 2),
    "HKGIDXHKD": ("HK50", "Hong Kong 40 Index", "index", 1_000, 2),
}

SESSIONS = {"forex": "24x5", "commodity": "exchange", "index": "exchange"}


def _month_start(year: int, month: int) -> int:
    return int(datetime(year, month, 1, tzinfo=UTC).timestamp())


def _next_month(year: int, month: int) -> tuple[int, int]:
    return (year + 1, 1) if month == 12 else (year, month + 1)


def parse_bi5(raw: bytes, base: int, factor: int, step: int) -> list[Candle]:
    """Decode one .bi5 candle file. Bars without volume (the market closed) are left out."""
    if not raw:
        return []
    try:
        data = lzma.decompress(raw)
    except lzma.LZMAError as exc:
        raise ProviderError("Dukascopy sent a file that can't be read.") from exc
    out = []
    f = Decimal(factor)
    usable = len(data) - len(data) % RECORD.size
    for offset, o, c, lo, h, vol in RECORD.iter_unpack(data[:usable]):
        if vol <= 0 or h <= 0:
            continue
        out.append(
            Candle(
                time=base + offset - (base + offset) % step,
                open=Decimal(o) / f,
                high=Decimal(h) / f,
                low=Decimal(lo) / f,
                close=Decimal(c) / f,
                volume=Decimal(str(round(vol, 4))),
                is_closed=True,
            )
        )
    return out


def roll_up(bars: list[Candle], step: int) -> list[Candle]:
    """Combine finer bars (sorted) into bars of `step` seconds (aligned to UTC)."""
    out: list[Candle] = []
    for b in bars:
        t = b.time - b.time % step
        if out and out[-1].time == t:
            last = out[-1]
            vol = (last.volume or 0) + (b.volume or 0)
            out[-1] = Candle(t, last.open, max(last.high, b.high), min(last.low, b.low), b.close, vol, True)
        else:
            out.append(Candle(t, b.open, b.high, b.low, b.close, b.volume, True))
    return out


class DukascopyAdapter(ProviderAdapter):
    adapter = "dukascopy"
    native = {"1m": "min_1", "1H": "hour_1", "1D": "day_1"}
    live_intervals = ()
    max_per_request = 5000

    def __init__(self, config: ProviderConfig | None = None, client: httpx.Client | None = None):
        super().__init__(config or ProviderConfig(code="dukascopy"))
        cfg = settings.MARKET_DATA
        self.root = (self.config.rest_url or cfg.get("DUKASCOPY_URL") or "").rstrip("/")
        self.timeout = self.config.timeout or cfg.get("TIMEOUT_SECONDS", 8)
        self._client = client

    # ------------------------------------------------------------------ files

    def _http(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(timeout=self.timeout, headers={"User-Agent": "SaysTicks/1.0 (historical data)"})
        return self._client

    def _file(self, files: dict, url: str, base: int, factor: int, step: int) -> list[Candle] | None:
        """Bars of one file; None when Dukascopy has no such file (yet). `files` caches decoded files for
        one request (the adapter is shared between threads, so nothing is kept on it)."""
        if url in files:
            return files[url]
        try:
            res = self._http().get(url)
        except httpx.HTTPError as exc:
            raise ProviderError("Dukascopy can't be reached right now.") from exc
        if res.status_code == 404:
            bars = None
        elif res.status_code == 429 or res.status_code == 503:
            raise RateLimited("Dukascopy is limiting requests. Try again shortly.", retry_after=30)
        elif res.status_code >= 400:
            raise ProviderError(f"Dukascopy answered {res.status_code}.")
        else:
            bars = parse_bi5(res.content, base, factor, step)
        files[url] = bars
        return bars

    def _day_minutes(self, files: dict, symbol: str, factor: int, day: int) -> list[Candle]:
        d = datetime.fromtimestamp(day, UTC)
        url = f"{self.root}/{symbol}/{d.year}/{d.month - 1:02d}/{d.day:02d}/BID_candles_min_1.bi5"
        return self._file(files, url, day, factor, 60) or []

    def _month_hours(self, files: dict, symbol: str, factor: int, year: int, month: int, today: int) -> list[Candle]:
        start = _month_start(year, month)
        url = f"{self.root}/{symbol}/{year}/{month - 1:02d}/BID_candles_hour_1.bi5"
        bars = self._file(files, url, start, factor, 3600)
        if bars is None and start <= today < _month_start(*_next_month(year, month)):
            # The current month: built from its finished days.
            minutes = [b for day in range(start, today, DAY) for b in self._day_minutes(files, symbol, factor, day)]
            bars = roll_up(minutes, 3600)
        return bars or []

    def _year_days(self, files: dict, symbol: str, factor: int, year: int, today: int) -> list[Candle]:
        start = _month_start(year, 1)
        url = f"{self.root}/{symbol}/{year}/BID_candles_day_1.bi5"
        bars = self._file(files, url, start, factor, DAY)
        if bars is None and start <= today < _month_start(year + 1, 1):
            # The current year: built from its months' hours.
            current_month = datetime.fromtimestamp(today, UTC).month
            hours = [b for m in range(1, current_month + 1) for b in self._month_hours(files, symbol, factor, year, m, today)]
            bars = roll_up(hours, DAY)
        return bars or []

    # ------------------------------------------------------------------ the adapter contract

    def coverage_until(self, now: int) -> int:
        """Data is published once a day is over: nothing from today is final yet."""
        return now - now % DAY

    def get_historical_data(self, symbol, timeframe, *, start, end, limit):
        meta = INSTRUMENTS.get(symbol)
        if meta is None:
            raise ProviderError(f"Dukascopy has no instrument {symbol}.", status=400)
        if timeframe not in self.native:
            raise ProviderError(f"Dukascopy doesn't serve {timeframe} bars.", status=400)
        factor = meta[3]
        now = int(time.time())
        today = self.coverage_until(now)
        last_t = min(int(end) if end is not None else now, today - 1)
        step = {"1m": 60, "1H": 3600, "1D": DAY}[timeframe]
        first_t = int(start) if start is not None else last_t - step * limit
        files: dict = {}
        bars: list[Candle] = []
        if timeframe == "1m":
            day = first_t - first_t % DAY
            while day <= last_t and len(bars) < limit * 2:
                bars.extend(self._day_minutes(files, symbol, factor, day))
                day += DAY
        elif timeframe == "1H":
            d = datetime.fromtimestamp(first_t, UTC)
            y, m = d.year, d.month
            while _month_start(y, m) <= last_t:
                bars.extend(self._month_hours(files, symbol, factor, y, m, today))
                y, m = _next_month(y, m)
        else:
            for year in range(datetime.fromtimestamp(first_t, UTC).year, datetime.fromtimestamp(last_t, UTC).year + 1):
                bars.extend(self._year_days(files, symbol, factor, year, today))

        bars = [b for b in bars if first_t <= b.time <= last_t]
        return bars[:limit] if start is not None else bars[-limit:]

    def list_instruments(self) -> list[dict]:
        out = []
        for code, (symbol, name, asset_class, _factor, decimals) in INSTRUMENTS.items():
            out.append(
                {
                    "provider_symbol": code,
                    "symbol": symbol,
                    "name": name,
                    "asset_class": asset_class,
                    "market": asset_class,
                    "price_precision": decimals,
                    "tick_size": f"{10**-decimals:.{decimals}f}",
                    "trading_session": SESSIONS[asset_class],
                    "suspended": False,
                }
            )
        return out
