"""
Watchlists (SRS §8.3). Private to their owner.

  GET    /api/watchlists/                          list
  POST   /api/watchlists/                          create {id?, name, instrumentIds?}
  GET    /api/watchlists/{id}/                     one list
  PATCH  /api/watchlists/{id}/                     rename / reorder / replace instrumentIds
  DELETE /api/watchlists/{id}/
  POST   /api/watchlists/{id}/items/               add {instrumentId}
  DELETE /api/watchlists/{id}/items/{item_id}/     remove one item
"""

from django.db import transaction
from django.db.models import Max
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.owned import owned_or_404

from .models import MAX_ITEMS, Watchlist, WatchlistItem
from .serializers import WatchlistItemSerializer, WatchlistSerializer


def _lists(user):
    return Watchlist.objects.filter(owner=user).prefetch_related("items")


class WatchlistList(APIView):
    @extend_schema(responses={200: WatchlistSerializer(many=True)})
    def get(self, request):
        return Response(WatchlistSerializer(_lists(request.user), many=True, context={"request": request}).data)

    @extend_schema(request=WatchlistSerializer, responses={201: WatchlistSerializer})
    def post(self, request):
        serializer = WatchlistSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        watchlist = serializer.save()
        return Response(WatchlistSerializer(watchlist, context={"request": request}).data, status=status.HTTP_201_CREATED)


class WatchlistDetail(APIView):
    @extend_schema(responses={200: WatchlistSerializer})
    def get(self, request, key):
        return Response(WatchlistSerializer(owned_or_404(_lists(request.user), request.user, key)).data)

    @extend_schema(request=WatchlistSerializer, responses={200: WatchlistSerializer})
    def patch(self, request, key):
        watchlist = owned_or_404(Watchlist.objects, request.user, key)
        serializer = WatchlistSerializer(watchlist, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        return Response(WatchlistSerializer(serializer.save()).data)

    @extend_schema(responses={204: None})
    def delete(self, request, key):
        owned_or_404(Watchlist.objects, request.user, key).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class WatchlistItems(APIView):
    @extend_schema(request=WatchlistItemSerializer, responses={201: WatchlistItemSerializer})
    def post(self, request, key):
        watchlist = owned_or_404(Watchlist.objects, request.user, key)
        serializer = WatchlistItemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        instrument = serializer.validated_data["instrument"]
        with transaction.atomic():
            if watchlist.items.filter(instrument=instrument).exists():
                return Response({"instrumentId": ["Already in this watchlist."]}, status=status.HTTP_400_BAD_REQUEST)
            if watchlist.items.count() >= MAX_ITEMS:
                return Response({"detail": f"A watchlist can hold up to {MAX_ITEMS} instruments."}, status=status.HTTP_400_BAD_REQUEST)
            position = (watchlist.items.aggregate(m=Max("position"))["m"] or -1) + 1
            item = WatchlistItem.objects.create(watchlist=watchlist, instrument=instrument, position=position)
            watchlist.save(update_fields=["updated_at"])
        return Response(WatchlistItemSerializer(item).data, status=status.HTTP_201_CREATED)


class WatchlistItemDetail(APIView):
    @extend_schema(responses={204: None})
    def delete(self, request, key, item_id):
        watchlist = owned_or_404(Watchlist.objects, request.user, key)
        get_object_or_404(watchlist.items, pk=item_id).delete()
        watchlist.save(update_fields=["updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
