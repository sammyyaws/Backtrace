"""Default mistake and emotion categories (journal spec 7.1, 8.1; backtesting spec 7.5, 7.6)."""

import re

from django.db import migrations

MISTAKES = {
    "entry": ["Early entry", "Late entry", "Poor entry location", "No confirmation", "Chasing price", "Entering against market structure"],
    "risk": ["Overleveraging", "Excessive risk", "Incorrect position sizing", "Moving stop-loss", "Removing stop-loss",
             "Poor risk-to-reward ratio", "Risked more than planned"],
    "management": ["Premature exit", "Late exit", "Closing winners too early", "Holding losers too long", "Unnecessary partial closure",
                   "Interfering with a valid setup"],
    "psychology": ["Revenge trading", "Fear of missing out", "Fear-based exit", "Greed", "Impatience", "Overconfidence",
                   "Emotional trading", "Overtrading"],
    "strategy": ["Trading outside strategy rules", "Ignoring higher timeframe bias", "Ignoring confirmation",
                 "Trading during prohibited sessions", "Taking low-quality setups", "Trading without a defined plan"],
}  # fmt: skip
EMOTIONS = ["Confident", "Calm", "Fearful", "Anxious", "Greedy", "Frustrated", "Impatient", "Excited", "Hesitant", "Revenge",
            "Overconfident", "Uncertain", "Disciplined"]  # fmt: skip


def slug(name):
    return "d-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def seed(apps, schema_editor):
    Mistake = apps.get_model("journal", "MistakeCategory")
    Emotion = apps.get_model("journal", "EmotionCategory")
    for group, names in MISTAKES.items():
        for name in names:
            Mistake.objects.get_or_create(owner=None, key=slug(name), defaults={"name": name, "group": group})
    for name in EMOTIONS:
        Emotion.objects.get_or_create(owner=None, key=slug(name), defaults={"name": name})


def unseed(apps, schema_editor):
    apps.get_model("journal", "MistakeCategory").objects.filter(owner=None).delete()
    apps.get_model("journal", "EmotionCategory").objects.filter(owner=None).delete()


class Migration(migrations.Migration):
    dependencies = [("journal", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
