import { FAQ } from "@/content/home";
import FAQItem from "../FAQItem";
import Section from "../Section";

/**
 * Frequently asked questions (Homepage SRS §10). Also emitted as FAQPage structured data (on the
 * page) so search engines can show answers. Answers live in content/home.ts and must match the
 * product.
 */
export default function FAQSection() {
  return (
    <Section id="faq" labelledBy="faq-title" className="border-t border-white/10 bg-[#0d1118]" inner="grid gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
      <div>
        <h2 id="faq-title" className="text-3xl font-extrabold tracking-tight [font-stretch:118%] sm:text-4xl lg:sticky lg:top-24">Questions, answered</h2>
      </div>
      <div className="border-t border-white/10">
        {FAQ.map((f, i) => (
          <FAQItem key={f.q} question={f.q} answer={f.a} defaultOpen={i === 0} />
        ))}
      </div>
    </Section>
  );
}

export const faqJsonLd = () => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
});
