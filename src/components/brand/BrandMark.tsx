/**
 * The SaysTicks "ST" mark: an S split cyan over teal, and a T cut by a diagonal slash that the S and T
 * top bars repeat. Colours come from the --color-brand-* tokens in globals.css.
 * The same artwork is at public/brand/saysticks-mark.svg for use outside React (icons are generated from it).
 *
 * Sized by `height`; width follows the 1024:815 aspect ratio. Decorative by default (aria-hidden);
 * pass `title` when the mark stands alone and must be announced.
 */
export const BRAND_MARK_RATIO = 1024 / 815;

export default function BrandMark({ height = 24, title, className }: { height?: number; title?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 1024 815"
      height={height}
      width={Math.round(height * BRAND_MARK_RATIO)}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path fill="none" stroke="var(--color-brand-teal)" strokeWidth={150} d="M275 407A166 166 0 0 1 275 739H0" />
      <path fill="none" stroke="var(--color-brand-cyan)" strokeWidth={150} d="M300 75H245A166 166 0 0 0 245 407H276" />
      <path fill="var(--color-brand-cyan)" d="M270 0H530L432 150H270Z" />
      <path fill="var(--color-brand-cyan)" d="M612 0H1024V150H836V273L683 508V150H514Z" />
      <path fill="var(--color-brand-blue)" d="M836 457V815H683V691Z" />
    </svg>
  );
}
