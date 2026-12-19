"""
Ask Deriv directly how far back its history goes, bypassing everything stored here.

  manage.py probe_deriv                       OTC_NDX and frxEURUSD, 1m / 1H / 1D, at several past dates
  manage.py probe_deriv --symbol OTC_DJI --timeframes 1H 1D

For each date it asks for a few bars from that date forward and prints what came back: how many bars,
the first and last bar's time, or Deriv's error. Nothing is saved.
"""

from datetime import UTC, datetime

from django.core.management.base import BaseCommand

from apps.marketdata.providers.base import ProviderError
from apps.marketdata.providers.deriv import GRANULARITY
from apps.marketdata.providers.registry import get_adapter

DATES = ["2020-01-06", "2023-01-09", "2024-06-03", "2025-06-02", "2025-11-03", "2025-12-15", "2026-01-12", "2026-03-02"]


def fmt(ts: int) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%d %H:%M")


class Command(BaseCommand):
    help = "Show how far back Deriv's candle history goes for some symbols (nothing is saved)."

    def add_arguments(self, parser):
        parser.add_argument("--symbol", action="append", help="Deriv symbol, e.g. OTC_NDX (repeatable).")
        parser.add_argument("--timeframes", nargs="+", default=["1m", "1H", "1D"])

    def handle(self, *args, **options):
        adapter = get_adapter("deriv")
        for symbol in options["symbol"] or ["OTC_NDX", "frxEURUSD"]:
            for tf in options["timeframes"]:
                granularity = GRANULARITY[tf]
                self.stdout.write(self.style.MIGRATE_HEADING(f"{symbol} {tf}"))
                for day in DATES:
                    start = int(datetime.fromisoformat(day).replace(tzinfo=UTC).timestamp())
                    payload = {
                        "ticks_history": symbol,
                        "style": "candles",
                        "granularity": granularity,
                        "start": start,
                        "end": str(start + 50 * granularity),
                        "count": 50,
                    }
                    try:
                        bars = adapter.request(payload).get("candles") or []
                    except ProviderError as exc:
                        self.stdout.write(f"  from {day}: error: {exc}")
                        continue
                    if bars:
                        self.stdout.write(f"  from {day}: {len(bars)} bars, {fmt(bars[0]['epoch'])} .. {fmt(bars[-1]['epoch'])}")
                    else:
                        self.stdout.write(f"  from {day}: no bars")
                # And the newest bars with no start, for comparison.
                try:
                    bars = (
                        adapter.request(
                            {"ticks_history": symbol, "style": "candles", "granularity": granularity, "end": "latest", "count": 5000}
                        ).get("candles")
                        or []
                    )
                    if bars:
                        self.stdout.write(f"  latest 5000: {fmt(bars[0]['epoch'])} .. {fmt(bars[-1]['epoch'])} ({len(bars)} bars)")
                except ProviderError as exc:
                    self.stdout.write(f"  latest 5000: error: {exc}")
