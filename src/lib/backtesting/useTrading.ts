"use client";

import { nanoid } from "@reduxjs/toolkit";
import { useCallback } from "react";
import {
  cancelOrder,
  closeTrade,
  modifyOrder,
  modifyTrade,
  placeOrder,
  type NewOrder,
  type SessionState,
} from "@/lib/api/backtesting";
import { ApiError } from "@/lib/api/client";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { engineError, engineState } from "@/store/slices/backtestSlice";

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.unreachable) return "The server can't be reached. Try again in a moment.";
    const body = e.body as Record<string, unknown> | null;
    if (body && typeof body === "object" && !("detail" in body)) {
      const first = Object.entries(body)[0];
      if (first) return `${first[0]}: ${Array.isArray(first[1]) ? first[1][0] : String(first[1])}`;
    }
    return e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong.";
}

/**
 * Trading in the open backtesting session. Every request carries the session clock; the backend runs
 * its engine up to it first. While the trader is reviewing (the clock behind what the engine has
 * processed) trading is off: those candles were already seen.
 */
export function useTrading() {
  const dispatch = useAppDispatch();
  const sessionId = useAppSelector((s) => s.replay.session?.id ?? null);
  const clock = useAppSelector((s) => s.replay.clock);
  const processedUntil = useAppSelector((s) => s.backtest.processedUntil);
  const readOnly = useAppSelector((s) => s.backtest.readOnly);
  const reviewing = clock !== null && processedUntil !== null && clock < processedUntil;
  const canTrade = sessionId !== null && clock !== null && processedUntil !== null && !readOnly && !reviewing;

  const run = useCallback(
    async (fn: (id: string, at: number) => Promise<SessionState>) => {
      if (!sessionId || clock === null) throw new Error("No session is open.");
      try {
        const state = await fn(sessionId, clock);
        dispatch(engineState(state));
        return state;
      } catch (e) {
        dispatch(engineError(errorMessage(e)));
        throw e;
      }
    },
    [sessionId, clock, dispatch],
  );

  return {
    canTrade,
    reviewing,
    readOnly,
    place: (o: Omit<NewOrder, "id" | "at">) => run((id, at) => placeOrder(id, { ...o, id: nanoid(), at })),
    cancel: (orderId: string) => run((id, at) => cancelOrder(id, orderId, at)),
    modifyOrder: (orderId: string, change: { price?: number; stopLoss?: number | null; takeProfit?: number | null }) =>
      run((id, at) => modifyOrder(id, orderId, { at, ...change })),
    modifyTrade: (trade: number, change: { stopLoss?: number | null; takeProfit?: number | null; comment?: string; setup?: string }) =>
      run((id, at) => modifyTrade(id, trade, { at, ...change })),
    close: (trade: number, quantity?: number) => run((id, at) => closeTrade(id, trade, at, quantity, nanoid())),
  };
}
