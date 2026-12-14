import { CUSTOMIZATION, type CustomizationGroup } from "@/content/home";
import FeatureCard from "../FeatureCard";
import Section from "../Section";
import SectionHeading from "../SectionHeading";

/**
 * Customisation (Homepage SRS §7): four FeatureCards, each with a small visual of its own topic
 * (a palette, an input row, layer switches, timeframe chips), so the cards say something at a
 * glance instead of being identical boxes. The visuals are illustrations, not live controls.
 */
/** Swatches shown in the illustration: theme tokens, so they follow globals.css. */
const PALETTE = ["--color-accent", "--color-up", "--color-down", "--color-warning", "--color-brand-blue", "--color-fg"];

function Visual({ id }: { id: CustomizationGroup["id"] }) {
  switch (id) {
    case "drawings":
      return (
        <div className="flex items-center gap-2" aria-hidden>
          {PALETTE.map((c, i) => (
            <span key={c} className="h-6 w-6 rounded-full border border-line-strong" style={{ background: `var(${c})`, outline: i === 0 ? "2px solid var(--color-accent)" : undefined, outlineOffset: 2 }} />
          ))}
        </div>
      );
    case "indicators":
      return (
        <div className="flex flex-wrap gap-2 text-sm" aria-hidden>
          {[["Length", "21"], ["Source", "close"], ["Upper band", "70"]].map(([k, v]) => (
            <span key={k} className="inline-flex items-center gap-2 rounded border border-line-strong px-2 py-1">
              <span className="text-muted">{k}</span>
              <span className="font-semibold tabular-nums">{v}</span>
            </span>
          ))}
        </div>
      );
    case "priceAction":
      return (
        <div className="flex flex-wrap gap-2 text-sm" aria-hidden>
          {[["BOS & CHoCH", true], ["Liquidity", true], ["Order blocks", false]].map(([k, on]) => (
            <span key={String(k)} className="inline-flex items-center gap-2 rounded-full border border-line-strong py-1 pl-1 pr-3">
              <span className={`flex h-4 w-7 items-center rounded-full p-0.5 ${on ? "justify-end bg-accent" : "bg-line-strong"}`}>
                <span className="h-3 w-3 rounded-full bg-knob" />
              </span>
              {k}
            </span>
          ))}
        </div>
      );
    case "chart":
      return (
        <div className="flex gap-1 text-sm" aria-hidden>
          {["1m", "15m", "1H", "4H", "1D"].map((t) => (
            <span key={t} className={`rounded px-2.5 py-1 tabular-nums ${t === "1H" ? "bg-accent font-semibold text-on-accent" : "border border-line-strong text-muted"}`}>
              {t}
            </span>
          ))}
        </div>
      );
  }
}

export default function CustomizationFeature() {
  return (
    <Section id="customization" labelledBy="customization-title">
      <SectionHeading id="customization-title" title={CUSTOMIZATION.title} description={CUSTOMIZATION.description} />
      <div className="mt-12 grid gap-5 sm:grid-cols-2">
        {CUSTOMIZATION.groups.map((g) => (
          <FeatureCard key={g.id} title={g.title} description={g.description} items={g.items} visual={<Visual id={g.id} />} />
        ))}
      </div>
    </Section>
  );
}
