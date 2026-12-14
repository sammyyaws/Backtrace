"""
Capture the product screenshots used on the public homepage (Homepage SRS §9).

    npm run dev                       # in another terminal (port 3000 by default)
    pip install playwright pillow && playwright install chromium
    python3 scripts/marketing/capture_screenshots.py            # live Binance candles
    python3 scripts/marketing/capture_screenshots.py --sample   # generated sample candles (offline)

Writes optimised WebP images to public/marketing/. Every image is the real application: the
script opens /chart and uses the actual UI (indicator library, tool picker, settings dialogs).
--sample replaces Binance responses with a realistic generated BTC-like series so the screenshots
can be made without network access; use live data for published images when possible.
"""
import argparse, io, json, math, os, random, re, time
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "public", "marketing")
IV = {"1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000}


def sample_klines(symbol, interval, limit):
    """Geometric random walk with changing volatility and trend regimes, volume tied to range."""
    ms = IV.get(interval, 3_600_000)
    rnd = random.Random(f"{symbol}{interval}")
    end = int(time.time() * 1000) // ms * ms
    price = 64000.0 if symbol.startswith("BTC") else 3100.0
    vol, drift, out = 0.004, 0.0, []
    for i in range(limit):
        if i % 120 == 0:
            drift = rnd.choice([-1, 1]) * rnd.uniform(0.00005, 0.0004)
            vol = rnd.uniform(0.002, 0.0045)
        o = price
        c = o * math.exp(drift + rnd.gauss(0, vol))
        h = max(o, c) * (1 + abs(rnd.gauss(0, vol * 0.45)))
        l = min(o, c) * (1 - abs(rnd.gauss(0, vol * 0.45)))
        v = (h - l) / o * 1e5 * rnd.uniform(0.6, 1.4)
        t = end - (limit - 1 - i) * ms
        out.append([t, f"{o:.2f}", f"{h:.2f}", f"{l:.2f}", f"{c:.2f}", f"{v:.3f}", t + ms - 1, "0", 0, "0", "0", "0"])
        price = c
    return out


def save(png: bytes, name: str, width: int):
    img = Image.open(io.BytesIO(png)).convert("RGB")
    if img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    path = os.path.join(OUT, f"{name}.webp")
    img.save(path, "WEBP", quality=82, method=6)
    print(f"{path}  {img.width}x{img.height}  {os.path.getsize(path) // 1024} KB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:3000")
    ap.add_argument("--sample", action="store_true")
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)

    with sync_playwright() as p:
        browser = p.chromium.launch()

        def page(w, h, mobile=False):
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, has_touch=mobile, is_mobile=mobile)
            pg = ctx.new_page()
            if args.sample:
                def kl(r):
                    q = parse_qs(urlparse(r.request.url).query)
                    body = sample_klines(q.get("symbol", ["BTCUSDT"])[0], q.get("interval", ["1h"])[0], int(q.get("limit", ["500"])[0]))
                    r.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(body))
                pg.route("**/api.binance.com/api/v3/klines*", kl)
                pg.route("**/api.binance.com/api/v3/ticker/24hr*", lambda r: r.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body="[]"))
            pg.goto(f"{args.url}/chart")
            pg.wait_for_selector("header")
            pg.wait_for_timeout(2500)
            return pg

        def add_indicator(pg, name):
            pg.get_by_role("button", name="Indicators", exact=True).first.click()
            pg.get_by_label("Search indicators").fill(name)
            pg.get_by_role("list", name="Indicator list").get_by_role("button", name=re.compile("^Add ")).first.click()
            pg.keyboard.press("Escape")
            pg.wait_for_timeout(300)

        def chart_box(pg):
            return pg.locator("main .relative").first.bounding_box()

        def zoom(pg, steps, at=0.75):
            b = chart_box(pg)
            pg.mouse.move(b["x"] + b["width"] * at, b["y"] + b["height"] * 0.3)
            for _ in range(steps):
                pg.mouse.wheel(0, -250)
                pg.wait_for_timeout(60)
            pg.wait_for_timeout(400)

        def draw(pg, category, tool, points):
            pg.get_by_role("button", name=category, exact=True).click()
            pg.locator('section[aria-label="Drawing tools"] li button', has_text=tool).first.click()
            b = chart_box(pg)
            for x, y in points:
                pg.mouse.click(b["x"] + x * b["width"], b["y"] + y * b["height"])
            pg.wait_for_timeout(200)
            pg.keyboard.press("Escape")

        # 1. Main interface: indicators, drawings and price action together.
        pg = page(1440, 900)
        for name in ["Exponential Moving Average", "Exponential Moving Average", "Relative Strength Index"]:
            add_indicator(pg, name)
        # Second EMA: length 50, so the two lines tell a story.
        pg.get_by_role("tab", name=re.compile("^Indicators")).click()
        pg.get_by_role("button", name=re.compile("^EMA 20 close")).nth(1).click()
        pg.get_by_label("Length").fill("50")
        pg.get_by_role("button", name="Save").click()
        pg.get_by_role("tab", name="Watchlist").click()
        pg.get_by_role("button", name=re.compile("^Price action: off")).click()
        pg.wait_for_timeout(1200)
        zoom(pg, 5)
        # Points are fractions of the chart area; the price pane is the top ~70%.
        draw(pg, "Fibonacci", "Fibonacci Retracement", [(0.35, 0.55), (0.8, 0.12)])
        pg.mouse.click(10, 10)
        pg.wait_for_timeout(600)
        save(pg.screenshot(), "interface", 1600)

        # 2. Drawing tools: the picker and a styled drawing.
        draw(pg, "Lines", "Trend Line", [(0.12, 0.6), (0.4, 0.35)])
        pg.get_by_role("button", name="Lines", exact=True).click()
        pg.wait_for_timeout(400)
        save(pg.screenshot(), "drawing-tools", 1600)
        # Escape leaves the picker open behind the next dialog; use its close button.
        pg.get_by_role("button", name="Close tool picker").click()
        pg.wait_for_timeout(300)

        # 3. Indicator settings (Bollinger Bands style tab).
        add_indicator(pg, "Bollinger Bands")
        pg.get_by_role("tab", name=re.compile("^Indicators")).click()
        pg.get_by_role("button", name=re.compile("^BB 20 close")).last.click()
        pg.get_by_role("tab", name="Style").click()
        pg.wait_for_timeout(400)
        save(pg.screenshot(), "indicator-settings", 1600)
        pg.keyboard.press("Escape")

        # 4. Price action panel with detections.
        pg.get_by_role("tab", name="Price action").click()
        pg.wait_for_timeout(500)
        save(pg.screenshot(), "price-action", 1600)

        # 5. Chart customisation (chart settings dialog).
        pg.get_by_role("button", name=re.compile("^Chart settings")).first.click()
        pg.wait_for_timeout(500)
        save(pg.screenshot(), "chart-settings", 1600)

        # 6. Phone.
        m = page(390, 844, mobile=True)
        for name in ["Exponential Moving Average", "Relative Strength Index"]:
            add_indicator(m, name)
        m.get_by_role("button", name=re.compile("^Price action: off")).tap()
        m.wait_for_timeout(1200)
        zoom(m, 3, 0.6)
        save(m.screenshot(), "interface-phone", 780)
        browser.close()


if __name__ == "__main__":
    main()
