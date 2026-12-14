import { INTRO } from "@/content/home";
import { CandleBullet } from "../FeatureCard";
import Section from "../Section";

/** What Backtrace is and the problem it solves (Homepage SRS §5). */
export default function PlatformIntroduction() {
  return (
    <Section id="about-platform" labelledBy="intro-title" inner="grid gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-20">
      <h2 id="intro-title" className="text-balance text-3xl font-extrabold leading-[1.1] tracking-tight [font-stretch:118%] sm:text-[2.6rem]">
        {INTRO.title}
      </h2>
      <div>
        <p className="text-pretty text-lg leading-relaxed text-slate-300">{INTRO.body}</p>
        <ul className="mt-8 grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {INTRO.points.map((p) => (
            <li key={p} className="flex gap-3 text-[15px]">
              <CandleBullet />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
