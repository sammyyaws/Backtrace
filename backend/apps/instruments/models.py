"""
Tradable instruments (SRS §3.4, §8.2). Mirrors the frontend's Instrument type
(src/lib/market/types.ts). The id is provider-qualified ("binance:BTCUSDT") so the same symbol
from two providers never collides. (Placeholders "unassigned:..." from before any forex/index provider
existed were removed in migration 0004.)
"""

from django.db import models


class Instrument(models.Model):
    class AssetClass(models.TextChoices):
        FOREX = "forex"
        COMMODITY = "commodity"
        INDEX = "index"
        CRYPTO = "crypto"
        STOCK = "stock"
        SYNTHETIC = "synthetic"  # Deriv's synthetic indices (generated markets, open 24/7)

    class Status(models.TextChoices):
        ACTIVE = "active"  # data is available
        UNAVAILABLE = "unavailable"  # listed, but no data provider yet

    id = models.CharField(primary_key=True, max_length=64)
    symbol = models.CharField(max_length=32, db_index=True)
    provider_symbol = models.CharField(max_length=32)
    name = models.CharField(max_length=120)
    asset_class = models.CharField(max_length=16, choices=AssetClass.choices)
    exchange = models.CharField(max_length=64)
    provider = models.CharField(max_length=32)
    price_precision = models.PositiveSmallIntegerField(default=2)
    tick_size = models.DecimalField(max_digits=20, decimal_places=10)
    trading_session = models.CharField(max_length=32)
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "symbol"]

    def __str__(self) -> str:
        return f"{self.symbol} ({self.id})"
