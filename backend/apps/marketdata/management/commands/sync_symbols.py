from django.core.management.base import BaseCommand, CommandError

from apps.marketdata.models import Provider
from apps.marketdata.providers.base import ProviderError
from apps.marketdata.symbols import listable_providers, sync_provider


class Command(BaseCommand):
    help = "Bring every symbol a provider offers (Deriv: synthetics, forex, indices, ...) into the instrument catalog."

    def add_arguments(self, parser):
        parser.add_argument("--provider", help="Provider code, e.g. deriv. Default: every provider that can list its symbols.")

    def handle(self, *args, **options):
        if code := options.get("provider"):
            provider = Provider.objects.filter(code=code).first()
            if provider is None:
                raise CommandError(f"No provider called {code!r}.")
            providers = [provider]
        else:
            providers = listable_providers()
        if not providers:
            self.stdout.write("No enabled provider can list its symbols.")
            return
        for provider in providers:
            try:
                result = sync_provider(provider)
            except ProviderError as exc:
                raise CommandError(f"{provider.code}: {exc}") from exc
            self.stdout.write(self.style.SUCCESS(str(result)))
