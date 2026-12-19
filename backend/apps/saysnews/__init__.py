"""
SaysNews: the economic calendar, central bank and news engine of SaysTicks (SaysNews PRD & SRS v1.1).

  models.py          registries (countries, currencies, institutions, sources, categories, instrument
                     links, polling windows), the calendar (events, releases, revisions, history) and the
                     pipeline layer (raw payloads, collection logs)
  adapters/          one adapter per source format, registered by key (adapters/registry.py)
  normalise.py       turns adapter output into clean values (numbers, units, periods)
  pipeline.py        fetch -> keep raw -> parse -> normalise -> store, with revisions and history
  fixtures/          seed data for `manage.py seed_saysnews`; after seeding, the admin is the source of truth

Nothing about countries, events or sources is written in code: they are rows, edited in the admin.
"""
