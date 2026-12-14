"""
Keep the provider registry in step with the instrument catalog: an instrument whose `provider` is a
registered Provider always has a mapping to it (its primary listing), so `sync_instruments` and the
admin keep working as before.
"""

from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.instruments.models import Instrument

from .models import Provider, ProviderInstrument
from .providers.registry import clear_cache


@receiver(post_save, sender=Instrument)
def ensure_primary_listing(sender, instance: Instrument, raw=False, **kwargs):
    if raw or not Provider.objects.filter(code=instance.provider).exists():
        return
    listing, created = ProviderInstrument.objects.get_or_create(
        instrument=instance,
        provider_id=instance.provider,
        defaults={"provider_symbol": instance.provider_symbol, "priority": 10},
    )
    if not created and listing.provider_symbol != instance.provider_symbol:
        listing.provider_symbol = instance.provider_symbol
        listing.save(update_fields=["provider_symbol", "updated_at"])


@receiver(post_save, sender=Provider)
def provider_changed(sender, **kwargs):
    clear_cache()
