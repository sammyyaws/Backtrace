"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { openBacktestSession } from "@/lib/backtesting/openSession";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setBottomPanelOpen } from "@/store/slices/uiSlice";

/** /chart?backtest=<session id> (links from the journal): opens that session once signed in. */
export default function BacktestDeepLink() {
  const dispatch = useAppDispatch();
  const id = useSearchParams().get("backtest");
  const signedIn = useAppSelector((s) => s.account.status === "signedIn");
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!id || !signedIn || done.current === id) return;
    done.current = id;
    dispatch(setBottomPanelOpen(true));
    void openBacktestSession(dispatch, id).catch(() => undefined);
  }, [id, signedIn, dispatch]);
  return null;
}
