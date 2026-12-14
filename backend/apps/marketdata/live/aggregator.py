"""
Live candle aggregation (spec §13): build the forming bar of any timeframe from the stream's base bars
(1s or 1m).

A bar is: prefix (what happened in the period before we started watching, fetched once) + the base
bars seen live. Bars that start while we watch are exact. When the prefix is the provider's own forming
bar (long periods like 1D), it already contains part of the base bar we were in, so that part's volume
at seeding time is subtracted to avoid counting it twice.
"""

from dataclasses import dataclass, field
from decimal import Decimal

from ..schemas import Candle
from ..timeframes import bucket_start, next_bucket


def merge(a: Candle | None, b: Candle, time: int, *, volume_offset: Decimal = Decimal(0)) -> Candle:
    vb = None if b.volume is None else b.volume - volume_offset
    if a is None:
        return Candle(time, b.open, b.high, b.low, b.close, vb, False)
    volume = None if a.volume is None and vb is None else (a.volume or 0) + (vb or 0)
    return Candle(time, a.open, max(a.high, b.high), min(a.low, b.low), b.close, volume, False)


@dataclass
class LiveBar:
    time: int
    timeframe: str
    prefix: Candle | None = None  # before the first live part
    overlap: tuple[int, Decimal] | None = None  # (base bar time, volume already inside prefix)
    folded: Candle | None = None  # prefix + finished live parts
    current: Candle | None = None  # the base bar in progress
    seeded: bool = False
    parts: set = field(default_factory=set)

    def _offset(self, part: Candle) -> Decimal:
        if self.overlap and self.overlap[0] == part.time and part.volume is not None:
            return min(self.overlap[1], part.volume)
        return Decimal(0)

    def add(self, part: Candle) -> None:
        if self.current is not None and part.time > self.current.time:
            base = self.folded if self.folded is not None else self.prefix
            self.folded = merge(base, self.current, self.time, volume_offset=self._offset(self.current))
            self.current = None
        if self.current is None or part.time >= self.current.time:
            self.current = part
        self.parts.add(part.time)

    def candle(self, now: float) -> Candle | None:
        base = self.folded if self.folded is not None else self.prefix
        if self.current is None:
            return base
        bar = merge(base, self.current, self.time, volume_offset=self._offset(self.current))
        return Candle(bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, now >= next_bucket(self.time, self.timeframe))


class Aggregator:
    """Forming bars per (instrument, timeframe)."""

    def __init__(self):
        self.bars: dict[tuple[str, str], LiveBar] = {}

    def needs_seed(self, instrument_id: str, timeframe: str, part: Candle) -> int | None:
        """Bucket start if a new bar begins before this part (so its earlier history must be fetched)."""
        b = bucket_start(part.time, timeframe)
        bar = self.bars.get((instrument_id, timeframe))
        if bar is not None and bar.time == b:
            return None
        return b if part.time > b else None

    def update(self, instrument_id: str, timeframe: str, part: Candle, now: float, seed=None) -> tuple[Candle | None, Candle | None]:
        """
        Feed one base bar. Returns (forming bar, the bar that just closed or None).
        `seed` = (prefix, overlap) for a bar that starts before `part`.
        """
        key = (instrument_id, timeframe)
        b = bucket_start(part.time, timeframe)
        bar = self.bars.get(key)
        closed = None
        if bar is not None and part.time < bar.time:
            return None, None  # late base bar from an earlier period; the repository handles corrections
        if bar is None or bar.time != b:
            if bar is not None and bar.time < b:
                finished = bar.candle(now)
                if finished is not None:
                    closed = Candle(finished.time, finished.open, finished.high, finished.low, finished.close, finished.volume, True)
            prefix, overlap = seed if seed else (None, None)
            bar = self.bars[key] = LiveBar(
                time=b, timeframe=timeframe, prefix=prefix, overlap=overlap, seeded=part.time == b or seed is not None
            )
        bar.add(part)
        return bar.candle(now), closed

    def drop(self, instrument_id: str, timeframe: str | None = None) -> None:
        for key in [k for k in self.bars if k[0] == instrument_id and (timeframe is None or k[1] == timeframe)]:
            self.bars.pop(key, None)
