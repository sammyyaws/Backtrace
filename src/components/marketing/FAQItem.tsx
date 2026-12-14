/**
 * One question and answer (Homepage SRS §10, §15 "FAQItem").
 * Uses native <details>/<summary>: keyboard and screen-reader accessible, works without JavaScript,
 * and the answer text stays in the page for search engines.
 */
export default function FAQItem({ question, answer, defaultOpen = false }: { question: string; answer: string; defaultOpen?: boolean }) {
  return (
    <details className="group border-b border-white/10 py-1" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-sm py-4 text-left text-lg font-semibold focus-visible:outline-2 focus-visible:outline-sky-400 [&::-webkit-details-marker]:hidden">
        {question}
        <span aria-hidden className="relative h-4 w-4 shrink-0 text-sky-400">
          <span className="absolute left-0 top-1/2 h-0.5 w-4 -translate-y-1/2 bg-current" />
          <span className="absolute left-1/2 top-0 h-4 w-0.5 -translate-x-1/2 bg-current transition-transform group-open:scale-y-0 motion-reduce:transition-none" />
        </span>
      </summary>
      <p className="max-w-[68ch] pb-5 text-pretty leading-relaxed text-muted">{answer}</p>
    </details>
  );
}
