import type { ChartPalette } from "@/config/theme";
import type { Timeframe } from "@/lib/market/timeframes";
import type { Candle, Instrument } from "@/lib/market/types";

interface Props {
  instrument?: Instrument;
  timeframe: Timeframe;
  candle?: Candle;
  palette: ChartPalette;
}

/** Candle information on hover (SRS §3.2.1). */
export default function OhlcLegend({ instrument, timeframe, candle, palette }: Props) {
  const p = instrument?.pricePrecision ?? 2;
  const fmt = (n: number) => n.toFixed(p);
  const color = candle && candle.close >= candle.open ? palette.up : palette.down;

  return (
    <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap items-baseline gap-x-3 text-xs max-md:right-2 max-md:left-2 max-md:gap-x-2 max-md:text-[11px]">
      <span className="font-semibold text-fg">
        {instrument?.symbol ?? "—"} · {timeframe}
        {instrument && <span className="ml-1 font-normal text-muted">{instrument.exchange}</span>}
      </span>
      {candle && (
        <span className="flex gap-2 tabular-nums" style={{ color }}>
          <span>O {fmt(candle.open)}</span>
          <span>H {fmt(candle.high)}</span>
          <span>L {fmt(candle.low)}</span>
          <span>C {fmt(candle.close)}</span>
          {candle.volume !== undefined && <span className="max-md:hidden">V {candle.volume.toLocaleString()}</span>}
          <span className="text-muted max-md:hidden">{new Date(candle.time * 1000).toISOString().replace("T", " ").slice(0, 19)} UTC</span>
        </span>
      )}
    </div>
  );
}
