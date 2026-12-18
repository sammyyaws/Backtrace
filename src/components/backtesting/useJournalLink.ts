"use client";

import { useEffect, useState } from "react";
import { listTrades } from "@/lib/api/journal";
import { useAppSelector } from "@/store/hooks";

/**
 * Backtest trade number -> its journal trade id, for the open session. Reloaded after fills (the
 * journal trade is created with the backtest trade).
 */
export function useJournalLink(): Record<number, string> {
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const revision = useAppSelector((s) => s.backtest.revision);
  const positions = useAppSelector((s) => s.backtest.positions.length);
  const [map, setMap] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    listTrades({ backtestSession: sessionId }, { pageSize: 500 })
      .then((r) => {
        if (!live) return;
        setMap(Object.fromEntries(r.results.filter((t) => t.backtestTrade !== null).map((t) => [t.backtestTrade!, t.id])));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [sessionId, revision, positions]);
  return map;
}
