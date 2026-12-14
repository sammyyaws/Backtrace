import clsx from "clsx";
import type { EngineContent } from "@/content/home";
import { CandleBullet } from "../FeatureCard";
import ProductImage from "../ProductImage";

/**
 * One analysis engine (Homepage SRS §6): title, description, what it can do, what makes it
 * different, and a real screenshot. `flip` puts the screenshot on the left, so consecutive engines
 * alternate sides. The Charting/Drawing/Indicator/PriceAction feature components are this with
 * their own content.
 */
export default function EngineFeature({ content, flip = false }: { content: EngineContent; flip?: boolean }) {
  const titleId = `${content.id}-title`;
  return (
    <article id={content.id} aria-labelledby={titleId} className={clsx("scroll-mt-24 grid items-center gap-10 py-14 lg:gap-16", flip ? "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]")}>
      <div className={clsx(flip && "lg:order-2")}>
        <h3 id={titleId} className="text-2xl font-extrabold tracking-tight [font-stretch:120%] sm:text-3xl">{content.title}</h3>
        <p className="mt-3 text-pretty text-lg leading-relaxed text-slate-300">{content.description}</p>
        <ul className="mt-6 grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {content.capabilities.map((c) => (
            <li key={c} className="flex gap-3 text-[15px]">
              <CandleBullet />
              <span>{c}</span>
            </li>
          ))}
        </ul>
        <p className="mt-7 border-l-2 border-sky-400 pl-4 text-pretty leading-relaxed text-slate-200">{content.difference}</p>
      </div>
      <ProductImage shot={content.shot} className={clsx(flip && "lg:order-1")} sizes="(min-width: 1024px) 680px, 100vw" />
    </article>
  );
}
