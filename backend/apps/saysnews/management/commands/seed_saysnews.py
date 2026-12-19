"""
Load the SaysNews registries from apps/saysnews/fixtures/*.json.

  manage.py seed_saysnews            create what is missing; rows already there are left as the admin has them
  manage.py seed_saysnews --update   also overwrite existing rows with the fixture values

The fixtures are a starting point. After seeding, the admin is the source of truth (SRS v1.1 §2.3).
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.saysnews.models import Category, Country, Currency, EconomicEvent, Institution, InstrumentLink, Source

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def _load(name: str) -> list[dict]:
    path = FIXTURES / f"{name}.json"
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise CommandError(f"Can't read {path}: {exc}") from exc


def _category(ref: str, default_kind: str = Category.Kind.EVENT) -> Category:
    kind, _, slug = ref.rpartition(":")
    try:
        return Category.objects.get(kind=kind or default_kind, slug=slug)
    except Category.DoesNotExist as exc:
        raise CommandError(f"Unknown category {ref!r}.") from exc


class Command(BaseCommand):
    help = "Seed SaysNews countries, currencies, institutions, categories, sources, events and instrument links."

    def add_arguments(self, parser):
        parser.add_argument("--update", action="store_true", help="Overwrite existing rows with the fixture values.")

    def handle(self, *args, update: bool = False, **options):
        self.update = update
        self.counts = {"created": 0, "updated": 0, "kept": 0}
        with transaction.atomic():
            for row in _load("currencies"):
                self._put(Currency, {"code": row.pop("code")}, row)
            for row in _load("countries"):
                row["currency_id"] = row.pop("currency")
                self._put(Country, {"code": row.pop("code")}, row)
            for row in _load("institutions"):
                row["country_id"] = row.pop("country")
                row["currency_id"] = row.pop("currency", None)
                self._put(Institution, {"code": row.pop("code")}, row)
            for row in _load("categories"):
                self._put(Category, {"kind": row.pop("kind"), "slug": row.pop("slug")}, row)
            for row in _load("sources"):
                row["institution_id"] = row.pop("institution", None)
                self._put(Source, {"code": row.pop("code")}, row)
            for row in _load("events"):
                row["country_id"] = row.pop("country")
                row["currency_id"] = row.pop("currency")
                row["category"] = _category(row.pop("category"))
                row["institution_id"] = row.pop("institution")
                row["source_id"] = row.pop("source", None)
                self._put(EconomicEvent, {"code": row.pop("code")}, row)
            for group in _load("instrument_links"):
                target = {"currency_id": group["currency"]} if "currency" in group else {"category": _category(group["category"])}
                for order, symbol in enumerate(group["symbols"], start=1):
                    self._put(InstrumentLink, {**target, "symbol": symbol}, {"display_order": order * 10})
        c = self.counts
        self.stdout.write(
            self.style.SUCCESS(f"SaysNews seed: {c['created']} created, {c['updated']} updated, {c['kept']} kept as they were.")
        )

    def _put(self, model, keys: dict, values: dict) -> None:
        obj = model.objects.filter(**keys).first()
        if obj is None:
            model.objects.create(**keys, **values)
            self.counts["created"] += 1
        elif self.update:
            for name, value in values.items():
                setattr(obj, name, value)
            obj.save()
            self.counts["updated"] += 1
        else:
            self.counts["kept"] += 1
