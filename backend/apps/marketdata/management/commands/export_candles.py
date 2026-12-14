import csv
import sys

from django.core.management.base import BaseCommand, CommandError

from apps.marketdata.models import Candle, Provider
from apps.marketdata.timeframes import TIMEFRAMES


class Command(BaseCommand):
    help = "Export stored bars as CSV (spec §8.4, §9.6). Refuses providers whose licence doesn't allow redistribution unless --internal."

    def add_arguments(self, parser):
        parser.add_argument("instrument")
        parser.add_argument("timeframe", choices=list(TIMEFRAMES))
        parser.add_argument("--provider", required=True)
        parser.add_argument("--start", type=int, default=0)
        parser.add_argument("--end", type=int)
        parser.add_argument("--output", help="File path (default: stdout)")
        parser.add_argument("--internal", action="store_true", help="For internal use only (e.g. backtesting); skips the licence check")

    def handle(self, *args, **o):
        provider = Provider.objects.filter(code=o["provider"]).first()
        if provider is None:
            raise CommandError("Unknown provider.")
        if not provider.allow_redistribution and not o["internal"]:
            raise CommandError(f"{provider.code}'s licence (as recorded) doesn't allow redistribution. Use --internal for internal use.")
        qs = Candle.objects.filter(
            instrument_id=o["instrument"], provider=provider, timeframe=o["timeframe"], time__gte=o["start"], is_closed=True
        )
        if o["end"] is not None:
            qs = qs.filter(time__lte=o["end"])
        out = open(o["output"], "w", newline="") if o["output"] else sys.stdout  # noqa: SIM115
        try:
            writer = csv.writer(out)
            writer.writerow(["time", "open", "high", "low", "close", "volume", "provider", "source"])
            n = 0
            for row in (
                qs.order_by("time").values_list("time", "open", "high", "low", "close", "volume", "source").iterator(chunk_size=5000)
            ):
                writer.writerow([*row[:6], provider.code, row[6]])
                n += 1
        finally:
            if out is not sys.stdout:
                out.close()
        self.stderr.write(f"{n} bars exported.")
