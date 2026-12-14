import time

from django.core.management.base import BaseCommand

from apps.marketdata import jobs


class Command(BaseCommand):
    help = "Process queued history jobs here (use this instead of Celery when no broker is configured)."

    def add_arguments(self, parser):
        parser.add_argument("--loop", action="store_true", help="Keep running: also plans preloads, roll-ups and gap scans")
        parser.add_argument("--limit", type=int, default=50)

    def handle(self, *args, **options):
        last_plan = last_scan = 0.0
        while True:
            now = time.monotonic()
            if options["loop"] and now - last_plan > 15 * 60:
                jobs.plan_preload()
                jobs.roll_up_all()
                last_plan = now
            if options["loop"] and now - last_scan > 60 * 60:
                jobs.scan_gaps()
                last_scan = now
            jobs.requeue_stuck()
            done = jobs.run_due(options["limit"])
            if done:
                self.stdout.write(f"Ran {done} job(s).")
            if not options["loop"]:
                return
            if not done:
                time.sleep(5)
