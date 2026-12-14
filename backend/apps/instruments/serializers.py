from rest_framework import serializers

from .models import Instrument


class InstrumentSerializer(serializers.ModelSerializer):
    """camelCase field names, matching the frontend's Instrument type."""

    providerSymbol = serializers.CharField(source="provider_symbol")
    assetClass = serializers.CharField(source="asset_class")
    pricePrecision = serializers.IntegerField(source="price_precision")
    tickSize = serializers.FloatField(source="tick_size")
    tradingSession = serializers.CharField(source="trading_session")

    class Meta:
        model = Instrument
        fields = [
            "id",
            "symbol",
            "providerSymbol",
            "name",
            "assetClass",
            "exchange",
            "provider",
            "pricePrecision",
            "tickSize",
            "tradingSession",
            "status",
        ]
