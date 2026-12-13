import type { Timeframe } from "@/lib/market/timeframes";
import type { Candle, Instrument } from "@/lib/market/types";
import { CANDLE_COLORS } from "./chartTheme";

interface Props {
  instrument?: Instrument;
  timeframe: Timeframe;
  candle?: Candle;
}

/** Candle information on hover (SRS §3.2.1). */
export default function OhlcLegend({ instrument, timeframe, candle }: Props) {
  const p = instrument?.pricePrecision ?? 2;
  const fmt = (n: number) => n.toFixed(p);
  const color = candle && candle.close >= candle.open ? CANDLE_COLORS.up : CANDLE_COLORS.down;

  return (
    <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap items-baseline gap-x-3 text-xs">
      <span className="font-semibold text-slate-800 dark:text-slate-100">
        {instrument?.symbol ?? "—"} · {timeframe}
        {instrument && <span className="ml-1 font-normal text-slate-500">{instrument.exchange}</span>}
      </span>
      {candle && (
        <span className="flex gap-2 tabular-nums" style={{ color }}>
          <span>O {fmt(candle.open)}</span>
          <span>H {fmt(candle.high)}</span>
          <span>L {fmt(candle.low)}</span>
          <span>C {fmt(candle.close)}</span>
          {candle.volume !== undefined && <span>V {candle.volume.toLocaleString()}</span>}
          <span className="text-slate-500">{new Date(candle.time * 1000).toISOString().replace("T", " ").slice(0, 19)} UTC</span>
        </span>
      )}
    </div>
  );
}
