import type { Quote, Side } from "@/lib/api/backtesting";

/**
 * Order-ticket maths, from the contract details the backend sends with a quote. Money is in the
 * account currency (USD). These are estimates for the ticket; the backend's fill is what counts.
 */

/** Money gained or lost when the price moves `distance` on `lots`. */
export function moneyFor(quote: Quote, distance: number, lots: number): number {
  return Math.abs(distance) * lots * quote.contractSize * quote.usdPerQuote;
}

/** The price a market order fills at, before slippage: buys at the ask, sells at the bid. */
export function marketEntry(quote: Quote, side: Side): number {
  return side === "buy" ? quote.ask : quote.bid;
}

/** Rounds lots down to the contract's step (and keeps float noise out). */
export function roundLots(quote: Quote, lots: number): number {
  const steps = Math.floor(lots / quote.lotStep + 1e-9);
  const decimals = Math.max(0, Math.ceil(-Math.log10(quote.lotStep) - 1e-9));
  return Number((steps * quote.lotStep).toFixed(decimals));
}

/** The size that risks `riskMoney` between entry and stop-loss; null if no stop or under the minimum. */
export function lotsForRisk(quote: Quote, entry: number, stopLoss: number | null, riskMoney: number): number | null {
  if (stopLoss === null || !(riskMoney > 0)) return null;
  const perLot = moneyFor(quote, entry - stopLoss, 1);
  if (!(perLot > 0)) return null;
  const lots = roundLots(quote, riskMoney / perLot);
  return lots >= quote.minLot ? lots : null;
}

/** Reward to risk (e.g. 2 for 1:2); null without both levels. */
export function riskReward(entry: number, stopLoss: number | null, takeProfit: number | null): number | null {
  if (stopLoss === null || takeProfit === null) return null;
  const risk = Math.abs(entry - stopLoss);
  return risk > 0 ? Math.abs(takeProfit - entry) / risk : null;
}

/** Margin the position ties up at the session's leverage. */
export function marginFor(quote: Quote, price: number, lots: number, leverage: number): number {
  return (price * lots * quote.contractSize * quote.usdPerQuote) / Math.max(1, leverage);
}

/** Whether stop-loss and take-profit are on the right side of the entry. */
export function levelProblem(side: Side, entry: number, stopLoss: number | null, takeProfit: number | null): string | null {
  if (side === "buy") {
    if (stopLoss !== null && stopLoss >= entry) return "A buy's stop-loss must be below the entry.";
    if (takeProfit !== null && takeProfit <= entry) return "A buy's take-profit must be above the entry.";
  } else {
    if (stopLoss !== null && stopLoss <= entry) return "A sell's stop-loss must be above the entry.";
    if (takeProfit !== null && takeProfit >= entry) return "A sell's take-profit must be below the entry.";
  }
  return null;
}
