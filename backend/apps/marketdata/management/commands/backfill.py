import time
from datetime import UTC, datetime

from django.core.management.base import BaseCommand, CommandError

from apps.instruments.models import Instrument
from apps.marketdata import jobs
from apps.marketdata.models import BackfillJob
from apps.marketdata.providers.registry import listings_for
from apps.marketdata.timeframes import TIMEFRAMES, bucket_start


def _time(value: str) -> int:
    if value.isdigit():
        return int(value)
    return int(datetime.fromisoformat(value).replace(tzinfo=UTC).timestamp())


class Command(BaseCommand):
    help = "Queue (and optionally run) a history fetch, e.g. backfill binance:BTCUSDT 1H --days 365 --run"

    def add_arguments(self, parser):
        parser.add_argument("instrument")
        parser.add_argument("timeframe", choices=list(TIMEFRAMES))
        parser.add_argument("--days", type=int, help="This many days back from now (or from --end)")
        parser.add_argument("--start", help="ISO date/time (UTC) or Unix seconds")
        parser.add_argument("--end", help="ISO date/time (UTC) or Unix seconds; default now")
        parser.add_argument("--extend", type=int, metavar="DAYS", help="Extend stored history this many days further back")
        parser.add_argument("--provider")
        parser.add_argument("--run", action="store_true")

    def handle(self, *args, **o):
        inst = Instrument.objects.filter(id=o["instrument"]).first()
        if inst is None:
            raise CommandError("Unknown instrument id.")
        listing = next(iter(listings_for(inst, provider_code=o["provider"])), None)
        if listing is None:
            raise CommandError("No active provider listing for that instrument.")
        tf = o["timeframe"]
        if o["extend"]:
            job = jobs.extend_backwards(listing, tf, o["extend"], priority=20)
        else:
            end = _time(o["end"]) if o["end"] else int(time.time())
            if o["start"]:
                start = _time(o["start"])
            elif o["days"]:
                start = end - o["days"] * 86400
            else:
                raise CommandError("Give --days, --start or --extend.")
            job = jobs.enqueue(listing, tf, bucket_start(start, tf), end, reason=BackfillJob.Reason.MANUAL, priority=20)
        if job is None:
            self.stdout.write("Nothing to queue (already covered or queued).")
            return
        self.stdout.write(f"Queued from job #{job.pk}.")
        if o["run"]:
            while jobs.run_due(100):
                pass
            self.stdout.write(self.style.SUCCESS("Done."))
