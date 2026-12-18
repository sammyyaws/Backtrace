import { MARKETS } from "@/content/home";
import Section from "../Section";
import SectionHeading from "../SectionHeading";

/** Markets and the data sources behind them (only sources connected today). */
export default function MarketsSection() {
  return (
    <Section id="markets" labelledBy="markets-title">
      <SectionHeading
        id="markets-title"
        title="Markets and data"
        description="Every symbol shows where its prices come from, in the search and in the chart."
      />
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {MARKETS.map((m) => (
          <article key={m.name} className="flex flex-col rounded-lg border border-line bg-panel p-5">
            <span className="text-xs font-semibold uppercase tracking-wider text-accent">{m.source}</span>
            <h3 className="mt-1 text-lg font-bold tracking-tight [font-stretch:112%]">{m.name}</h3>
            <p className="mt-2 flex-1 text-pretty text-[15px] text-fg-soft">{m.detail}</p>
            <p className="mt-4 border-t border-line pt-3 text-xs text-muted">{m.where}</p>
          </article>
        ))}
      </div>
    </Section>
  );
}
