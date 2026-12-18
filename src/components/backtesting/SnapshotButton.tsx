"use client";

import { useState } from "react";
import { MdPhotoCamera } from "react-icons/md";
import { listTrades, uploadScreenshot } from "@/lib/api/journal";
import { captureChart } from "@/lib/chart/activeChart";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { useAppSelector } from "@/store/hooks";

/**
 * Backtesting: saves the chart as it is now (drawings, indicators, trade lines) to the journal, linked
 * to the session and, when one is open on this symbol, to the latest open trade ("during"); otherwise
 * it's a "before entry" shot for the session.
 */
export default function SnapshotButton({ className }: { className?: string }) {
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const clock = useAppSelector((s) => s.replay.clock);
  const instrumentId = useAppSelector((s) => s.chart.instrumentId);
  const timeframe = useAppSelector((s) => s.chart.timeframe);
  const positions = useAppSelector((s) => s.backtest.positions);
  const [state, setState] = useState<{ busy: boolean; text: string | null }>({ busy: false, text: null });

  const snap = async () => {
    if (!sessionId) return;
    setState({ busy: true, text: null });
    try {
      const image = await captureChart();
      if (!image) throw new Error("The chart isn't ready.");
      const open = positions.filter((p) => p.instrumentId === instrumentId).at(-1);
      let tradeId: string | undefined;
      if (open) {
        const found = await listTrades({ backtestSession: sessionId }, { pageSize: 500 });
        tradeId = found.results.find((t) => t.backtestTrade === open.trade)?.id;
      }
      await uploadScreenshot(image, {
        backtestSessionId: sessionId, tradeId, stage: open ? "during" : "before", instrumentId, timeframe, chartTime: clock ?? undefined,
      });  // prettier-ignore
      setState({ busy: false, text: open ? `Saved to trade #${open.trade}` : "Saved to the session" });
    } catch (e) {
      setState({ busy: false, text: errorMessage(e) });
    }
    setTimeout(() => setState((s) => ({ ...s, text: null })), 3000);
  };

  return (
    <span className="relative">
      <button type="button" title="Save a screenshot of the chart to the journal" aria-label="Screenshot" disabled={state.busy} onClick={() => void snap()} className={className}>
        <MdPhotoCamera size={18} />
      </button>
      {state.text && (
        <span role="status" className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded bg-raised px-2 py-0.5 text-[11px] text-fg shadow">
          {state.text}
        </span>
      )}
    </span>
  );
}
