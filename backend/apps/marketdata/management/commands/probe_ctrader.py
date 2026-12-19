"""
Check the cTrader Open API set-up and how far back its history goes (nothing is saved).

  manage.py probe_ctrader                      accounts, then EURUSD / gold / US indices on 1m, 1H, 1D
  manage.py probe_ctrader --symbol GER40 --symbol BTCUSD
  manage.py probe_ctrader --list               every symbol the account offers
  manage.py probe_ctrader --refresh            new tokens from CTRADER_REFRESH_TOKEN (put them in .env)
  manage.py probe_ctrader --spans              check the request window used per timeframe comes back whole

Needs CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET and CTRADER_ACCESS_TOKEN in backend/.env.
"""

import time
from datetime import UTC, datetime

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.marketdata.providers.base import ProviderError
from apps.marketdata.providers.ctrader_client import CTraderClient, refresh_tokens

DATES = ["2015-01-05", "2020-01-06", "2023-01-09", "2024-06-03", "2025-06-02", "2025-11-03", "2026-03-02", "2026-11-02"]
# How long a window to ask for per timeframe, starting at each date.
WINDOW = {"1m": 2 * 86400, "1H": 10 * 86400, "1D": 90 * 86400}
# Names brokers use for these markets; the first that exists on the account is probed.
DEFAULT_SYMBOLS = [
    ["EURUSD"],
    ["XAUUSD", "GOLD"],
    ["US500", "US 500", "SPX500", "US500.cash", "USA500"],
    ["NAS100", "USTEC", "US100", "NAS100.cash", "USTECH"],
    ["US30", "DJ30", "US30.cash", "WALLSTREET30"],
]


def fmt(ts: int) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%d %H:%M")


class Command(BaseCommand):
    help = "Check the cTrader Open API set-up and how far back its history goes (nothing is saved)."

    def add_arguments(self, parser):
        parser.add_argument("--symbol", action="append", help="Symbol name as the broker writes it (repeatable).")
        parser.add_argument("--timeframes", nargs="+", default=["1m", "1H", "1D"], choices=sorted(WINDOW))
        parser.add_argument("--list", action="store_true", help="List the account's symbols and stop.")
        parser.add_argument("--refresh", action="store_true", help="Get new tokens with the refresh token.")
        parser.add_argument("--spans", action="store_true", help="Check that each request window SaysTicks uses comes back whole.")

    def handle(self, *args, **options):
        conf = settings.MARKET_DATA
        cid, secret, token = conf["CTRADER_CLIENT_ID"], conf["CTRADER_CLIENT_SECRET"], conf["CTRADER_ACCESS_TOKEN"]
        if not cid or not secret:
            raise CommandError("Set CTRADER_CLIENT_ID and CTRADER_CLIENT_SECRET in backend/.env, then rebuild.")

        if options["refresh"]:
            if not conf["CTRADER_REFRESH_TOKEN"]:
                raise CommandError("Set CTRADER_REFRESH_TOKEN in backend/.env first.")
            tokens = refresh_tokens(cid, secret, conf["CTRADER_REFRESH_TOKEN"])
            self.stdout.write("New tokens (the old ones no longer work). Put them in backend/.env and rebuild:")
            self.stdout.write(f"CTRADER_ACCESS_TOKEN={tokens['accessToken']}")
            self.stdout.write(f"CTRADER_REFRESH_TOKEN={tokens['refreshToken']}")
            return
        if not token:
            raise CommandError("Set CTRADER_ACCESS_TOKEN in backend/.env (Open API portal > Applications > Playground).")

        # The account list is the same on either host; each account is then used on its own host.
        try:
            with CTraderClient(cid, secret, host="live") as c:
                self.stdout.write(self.style.SUCCESS("Application authenticated (client id and secret are right)."))
                accounts = c.accounts(token)
        except ProviderError as exc:
            raise CommandError(str(exc)) from exc
        if not accounts:
            raise CommandError(
                "The access token has no trading accounts. Open a demo account with a cTrader broker "
                "(e.g. at app.ctrader.com) under the same cTrader ID, then get a new token."
            )
        self.stdout.write(self.style.MIGRATE_HEADING("Accounts"))
        for a in accounts:
            kind = "live" if a.get("isLive") else "demo"
            self.stdout.write(f"  {a['ctidTraderAccountId']}  login {a.get('traderLogin', '?')}  ({kind})")

        wanted = conf["CTRADER_ACCOUNT_ID"]
        account = next((a for a in accounts if str(a["ctidTraderAccountId"]) == str(wanted)), None) if wanted else accounts[0]
        if account is None:
            raise CommandError(f"CTRADER_ACCOUNT_ID={wanted} isn't one of the accounts above.")
        account_id = int(account["ctidTraderAccountId"])
        host = "live" if account.get("isLive") else "demo"
        self.stdout.write(f"Using account {account_id} on the {host} server.")

        try:
            with CTraderClient(cid, secret, host=host) as c:
                c.authorize(account_id, token)
                symbols = [s for s in c.symbols(account_id) if s.get("enabled", True)]
                by_name = {s["symbolName"].upper(): s for s in symbols if s.get("symbolName")}
                self.stdout.write(f"{len(symbols)} symbols on this account.")
                if options["spans"]:
                    self.check_spans(c, account_id, by_name.get("EURUSD") or symbols[0])
                    return
                if options["list"]:
                    for name in sorted(by_name):
                        self.stdout.write(f"  {name}  {by_name[name].get('description', '')}")
                    return
                groups = [[n] for n in options["symbol"]] if options["symbol"] else DEFAULT_SYMBOLS
                for names in groups:
                    symbol = next((by_name[n.upper()] for n in names if n.upper() in by_name), None)
                    if symbol is None:
                        self.stdout.write(self.style.WARNING(f"Not on this account: {' / '.join(names)} (see --list)"))
                        continue
                    self.probe(c, account_id, symbol, options["timeframes"])
        except ProviderError as exc:
            raise CommandError(str(exc)) from exc

    def check_spans(self, c, account_id, symbol):
        """A full window per timeframe from a Monday: the first bar must be at its start (cTrader
        silently drops the older part of a range that is too long)."""
        from apps.marketdata.providers.ctrader import SPANS

        start = int(datetime(2024, 1, 8, tzinfo=UTC).timestamp())
        self.stdout.write(self.style.MIGRATE_HEADING(f"Request windows, {symbol['symbolName']} from 2024-01-08"))
        for tf, span in SPANS.items():
            try:
                bars, more = c.trendbars(account_id, symbol["symbolId"], tf, start, start + span)
            except ProviderError as exc:
                self.stdout.write(f"  {tf} ({span // 86400} days): error: {exc}")
                continue
            ok = bool(bars) and bars[0]["time"] - start < 86400 and not more
            label = self.style.SUCCESS("whole") if ok else self.style.ERROR("CUT SHORT")
            first = fmt(bars[0]["time"]) if bars else "-"
            last = fmt(bars[-1]["time"]) if bars else "-"
            self.stdout.write(f"  {tf} ({span // 86400} days): {len(bars)} bars, {first} .. {last}  {label}")
            time.sleep(0.5)

    def probe(self, c, account_id, symbol, timeframes):
        for tf in timeframes:
            self.stdout.write(self.style.MIGRATE_HEADING(f"{symbol['symbolName']} {tf}"))
            for day in DATES:
                start = int(datetime.fromisoformat(day).replace(tzinfo=UTC).timestamp())
                try:
                    bars, _ = c.trendbars(account_id, symbol["symbolId"], tf, start, start + WINDOW[tf])
                except ProviderError as exc:
                    self.stdout.write(f"  from {day}: error: {exc}")
                    time.sleep(1)
                    continue
                if bars:
                    self.stdout.write(
                        f"  from {day}: {len(bars)} bars, {fmt(bars[0]['time'])} .. {fmt(bars[-1]['time'])}, close {bars[-1]['close']}"
                    )
                else:
                    self.stdout.write(f"  from {day}: no bars")
                time.sleep(0.25)  # stay well under the request limits
