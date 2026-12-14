import asyncio
import signal

from django.core.management.base import BaseCommand

from apps.marketdata.live.worker import FeedWorker


class Command(BaseCommand):
    help = "Run the live market data feeds (one long-lived process; needs REDIS_URL to reach the API and WebSockets)."

    def add_arguments(self, parser):
        parser.add_argument("--poll", type=float, default=2.0, help="Seconds between subscription checks")

    def handle(self, *args, **options):
        asyncio.run(self._main(options["poll"]))

    async def _main(self, poll):
        worker = FeedWorker(poll=poll)
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, worker.stopping.set)
            except NotImplementedError:  # Windows
                pass
        self.stdout.write("Streaming live market data. Ctrl+C to stop.")
        await worker.run()
