"""Watchlists (SRS §3.4.1, §8.3). Mirrors the frontend's WatchlistRecord: {id, name, instrumentIds}."""

from django.conf import settings
from django.db import models

from apps.core.ids import validate_client_id
from apps.core.models import TimestampedModel

MAX_WATCHLISTS = 50
MAX_ITEMS = 500


class Watchlist(TimestampedModel):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="watchlists")
    key = models.CharField(max_length=64, validators=[validate_client_id])  # the frontend's id
    name = models.CharField(max_length=60)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["position", "created_at"]
        constraints = [models.UniqueConstraint(fields=["owner", "key"], name="watchlist_owner_key_unique")]

    def __str__(self) -> str:
        return f"{self.name} ({self.owner_id})"

    def instrument_ids(self) -> list[str]:
        return [item.instrument_id for item in self.items.all()]

    def replace_items(self, instrument_ids: list[str]) -> None:
        """Make the list hold exactly these instruments, in this order."""
        self.items.all().delete()
        WatchlistItem.objects.bulk_create(
            [WatchlistItem(watchlist=self, instrument_id=iid, position=i) for i, iid in enumerate(instrument_ids)]
        )


class WatchlistItem(models.Model):
    watchlist = models.ForeignKey(Watchlist, on_delete=models.CASCADE, related_name="items")
    instrument = models.ForeignKey("instruments.Instrument", on_delete=models.CASCADE, related_name="+")
    position = models.PositiveIntegerField(default=0)
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position", "id"]
        constraints = [models.UniqueConstraint(fields=["watchlist", "instrument"], name="watchlist_item_unique")]

    def __str__(self) -> str:
        return f"{self.instrument_id} in {self.watchlist_id}"
