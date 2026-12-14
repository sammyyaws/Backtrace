import { STEPS } from "@/content/home";
import Section from "../Section";
import SectionHeading from "../SectionHeading";

/**
 * How it works (Homepage SRS §8). A real sequence, so it is an ordered list drawn along a time
 * axis: one tick per step. Horizontal on wide screens, vertical on phones.
 */
export default function HowItWorks() {
  return (
    <Section id="how-it-works" labelledBy="how-title" className="border-t border-white/10 bg-[#0d1118]">
      <SectionHeading id="how-title" title="From sign-up to your own read of the market" />
      <ol className="relative mt-14 grid gap-10 md:grid-cols-4 md:gap-6">
        {/* The axis */}
        <span aria-hidden className="absolute left-[11px] top-0 h-full w-px bg-white/15 md:left-0 md:top-[11px] md:h-px md:w-full" />
        {STEPS.map((s, i) => (
          <li key={s.title} className="relative pl-10 md:pl-0 md:pt-10">
            <span aria-hidden className="absolute left-0 top-0 flex h-6 w-6 items-center justify-center rounded-full border border-sky-400 bg-[#0d1118] text-xs font-bold tabular-nums text-sky-300">
              {i + 1}
            </span>
            <h3 className="text-lg font-bold tracking-tight [font-stretch:112%]">{s.title}</h3>
            <p className="mt-2 text-pretty leading-relaxed text-muted">{s.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
