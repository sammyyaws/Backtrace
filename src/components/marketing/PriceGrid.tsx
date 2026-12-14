import clsx from "clsx";

/**
 * The page's signature backdrop: a chart pane. Faint price and time grid lines, a price scale down
 * the right edge, and a dashed "last price" line with its price tag. Purely decorative (aria-hidden);
 * the numbers are illustrative scale labels, not market data.
 *
 * `lastPriceRow` puts the last-price line on one of the grid rows, so a headline can sit on it.
 */
export const PRICE_GRID_ROW = 72; // px between price lines
const ROW = PRICE_GRID_ROW;

export default function PriceGrid({ rows = 9, top = 68400, step = 200, lastPriceRow = 3, className }: {
  rows?: number;
  top?: number;
  step?: number;
  lastPriceRow?: number | null;
  className?: string;
}) {
  return (
    <div aria-hidden className={clsx("pointer-events-none absolute inset-0 overflow-hidden", className)}>
      <div
        className="absolute inset-0 right-20 max-sm:right-14"
        style={{
          backgroundImage: `linear-gradient(to bottom, rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(to right, rgba(148,163,184,0.05) 1px, transparent 1px)`,
          backgroundSize: `100% ${ROW}px, 120px 100%`,
        }}
      />
      {/* Price scale */}
      <div className="absolute inset-y-0 right-0 w-20 border-l border-white/10 max-sm:w-14">
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-slate-500 max-sm:text-[9px]" style={{ top: i * ROW }}>
            {formatPrice(top - i * step)}
          </span>
        ))}
      </div>
      {/* Last price (omit with lastPriceRow={null} when the page draws its own, e.g. under a headline) */}
      {lastPriceRow !== null && (
        <>
          <div className="absolute left-0 right-20 border-t border-dashed border-sky-400/60 max-sm:right-14" style={{ top: lastPriceRow * ROW + ROW / 2 }} />
          <span className={PRICE_TAG_CLASS} style={{ top: lastPriceRow * ROW + ROW / 2 }}>
            {formatPrice(top - (lastPriceRow + 0.5) * step)}
          </span>
        </>
      )}
    </div>
  );
}

export const formatPrice = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const PRICE_TAG_CLASS =
  "absolute right-0 w-20 -translate-y-1/2 bg-sky-400 py-0.5 pr-2 text-right text-[11px] font-semibold tabular-nums text-[#06131c] max-sm:w-14 max-sm:text-[9px]";
