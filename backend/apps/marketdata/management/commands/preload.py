from django.core.management.base import BaseCommand

from apps.marketdata import jobs


class Command(BaseCommand):
    help = "Queue history the preload universe is missing (Admin > Market data > Preload targets). --run to fetch it now."

    def add_arguments(self, parser):
        parser.add_argument("--run", action="store_true", help="Run the queued jobs in this process")

    def handle(self, *args, **options):
        queued = jobs.plan_preload()
        self.stdout.write(f"Queued {queued} job(s).")
        if options["run"]:
            total = 0
            while ran := jobs.run_due(100):
                total += ran
                self.stdout.write(f"Ran {total} job(s)...")
            jobs.roll_up_all()
            self.stdout.write(self.style.SUCCESS("Preload finished."))
