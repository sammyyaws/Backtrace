import type { Timeframe } from "@/lib/market/timeframes";
import { apiRequest } from "./client";

/**
 * Backtesting (account required): /api/backtesting/ on the backend.
 *
 * The backend runs the execution engine: fills, stop-losses and pending orders are worked out from
 * stored 1-minute candles up to the session clock, never later. Trading requests carry `at`, the clock
 * the trader acted at; the backend first runs the engine up to it.
 */

export interface SessionSymbol {
  instrumentId: string;
  /** The chart timeframe last used for this symbol in the session. */
  timeframe: Timeframe;
  /** Spread in price; null: the instrument's typical spread. */
  spread?: number | null;
}

export type SessionStatus = "draft" | "in_progress" | "paused" | "completed" | "archived";

export interface BacktestSession {
  id: string;
  name: string;
  description: string;
  strategy: string;
  symbols: SessionSymbol[];
  /** Unix seconds (UTC). */
  startTime: number;
  endTime: number | null;
  /** The clock the trader is looking at. */
  currentTime: number;
  /** How far the execution engine has run. Trading happens here; before it is review only. */
  processedUntil: number;
  step: Timeframe;
  speed: string;
  startingBalance: number;
  balance: number;
  currency: string;
  riskPercent: number;
  leverage: number;
  commissionPerLot: number;
  slippageTicks: number;
  chartState: Record<string, unknown>;
  status: SessionStatus;
  readOnly: boolean;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
}

export interface NewSession {
  name: string;
  description?: string;
  strategy?: string;
  symbols: SessionSymbol[];
  startTime: number;
  endTime?: number | null;
  step: Timeframe;
  startingBalance: number;
  leverage?: number;
  riskPercent?: number;
  commissionPerLot?: number;
  slippageTicks?: number;
}

export type SessionPatch = Partial<
  Pick<
    BacktestSession,
    | "name"
    | "description"
    | "strategy"
    | "currentTime"
    | "step"
    | "speed"
    | "symbols"
    | "leverage"
    | "riskPercent"
    | "commissionPerLot"
    | "slippageTicks"
    | "chartState"
  >
>;

export type Side = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop";

export interface Account {
  balance: number;
  equity: number | null;
  unrealized: number | null;
  marginUsed: number | null;
  freeMargin: number | null;
  openRisk: number | null;
  time: number;
}

export interface Order {
  id: string;
  instrumentId: string;
  type: OrderType;
  side: Side;
  quantity: number;
  price: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  status: "pending" | "filled" | "cancelled" | "rejected";
  rejectReason: string;
  addTo: number | null;
  trade: number | null;
  placedAt: number;
  filledAt: number | null;
  cancelledAt: number | null;
  comment: string;
  setup: string;
}

export interface Execution {
  kind: "entry" | "exit" | "stop_loss" | "take_profit";
  side: Side;
  price: number;
  quantity: number;
  pnl: number;
  commission: number;
  spreadCost: number;
  slippageCost: number;
  balanceAfter: number;
  time: number;
}

export interface Trade {
  trade: number;
  instrumentId: string;
  side: Side;
  status: "open" | "closed";
  entryPrice: number;
  quantity: number;
  remaining: number;
  stopLoss: number | null;
  takeProfit: number | null;
  initialStopLoss: number | null;
  initialTakeProfit: number | null;
  riskAmount: number | null;
  exitPrice: number | null;
  grossPnl: number;
  commission: number;
  spreadCost: number;
  slippageCost: number;
  netPnl: number;
  unrealizedPnl: number | null;
  rMultiple: number | null;
  openedAt: number;
  closedAt: number | null;
  comment: string;
  setup: string;
  executions?: Execution[];
}

export interface EngineEvent {
  kind: "filled" | "stop_loss" | "take_profit" | "rejected";
  trade: number | null;
  order: string | null;
  symbol: string;
  instrumentId: string;
  price: number;
  quantity: number;
  time: number;
}

export interface SessionState {
  session: BacktestSession;
  account: Account;
  /** False when a price at the clock wasn't available (equity and unrealized P/L unknown). */
  priced: boolean;
  positions: Trade[];
  orders: Order[];
  events: EngineEvent[];
}

export interface Quote {
  instrumentId: string;
  time: number;
  bid: number;
  ask: number;
  spread: number;
  contractSize: number;
  minLot: number;
  lotStep: number;
  quoteCurrency: string;
  /** Account currency (USD) per unit of the quote currency. */
  usdPerQuote: number;
  tickSize: number;
}

export interface NewOrder {
  id: string;
  at: number;
  instrumentId: string;
  type: OrderType;
  side: Side;
  quantity: number;
  price?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  addTo?: number | null;
  comment?: string;
  setup?: string;
}

export interface Statistics {
  initialBalance: number;
  balance: number;
  totalTrades: number;
  openTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  winRate: number | null;
  netProfit: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  expectancy: number | null;
  averageWin: number | null;
  averageLoss: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  averageRMultiple: number | null;
  averagePlannedRiskReward: number | null;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  totalCommission: number;
  totalSpreadCost: number;
  totalSlippageCost: number;
  averageHoldingSeconds: number | null;
  returnPercent: number | null;
}

export interface CurvePoint {
  time: number;
  balance: number;
  drawdown: number;
  drawdownPercent: number;
}

const enc = encodeURIComponent;
const S = (id: string) => `/backtesting/sessions/${enc(id)}`;

export const listSessions = (archived = false) =>
  apiRequest<BacktestSession[]>("GET", `/backtesting/sessions${archived ? "?archived=1" : ""}`);
export const createSession = (s: NewSession) => apiRequest<BacktestSession>("POST", "/backtesting/sessions", s);
export const getSession = (id: string) => apiRequest<BacktestSession>("GET", S(id));
export const updateSession = (id: string, patch: SessionPatch) => apiRequest<BacktestSession>("PATCH", S(id), patch);
export const deleteSession = (id: string) => apiRequest<void>("DELETE", S(id));
export const openSession = (id: string) => apiRequest<BacktestSession>("POST", `${S(id)}/open`);
export const pauseSession = (id: string) => apiRequest<BacktestSession>("POST", `${S(id)}/pause`);
export const reopenSession = (id: string) => apiRequest<BacktestSession>("POST", `${S(id)}/reopen`);
export const archiveSession = (id: string) => apiRequest<BacktestSession>("POST", `${S(id)}/archive`);
export const completeSession = (id: string) => apiRequest<SessionState | BacktestSession>("POST", `${S(id)}/complete`);

export const getState = (id: string) => apiRequest<SessionState>("GET", `${S(id)}/state`);
export const getQuote = (id: string, instrumentId: string) =>
  apiRequest<Quote>("GET", `${S(id)}/quote?instrumentId=${enc(instrumentId)}`);
export const advance = (id: string, to: number) => apiRequest<SessionState>("POST", `${S(id)}/advance`, { to });

export const placeOrder = (id: string, o: NewOrder) => apiRequest<SessionState & { order: Order }>("POST", `${S(id)}/orders`, o);
export const modifyOrder = (
  id: string,
  orderId: string,
  change: { at: number; price?: number; quantity?: number; stopLoss?: number | null; takeProfit?: number | null },
) => apiRequest<SessionState>("PATCH", `${S(id)}/orders/${enc(orderId)}`, change);
export const cancelOrder = (id: string, orderId: string, at: number) =>
  apiRequest<SessionState>("DELETE", `${S(id)}/orders/${enc(orderId)}?at=${at}`);

export const listTrades = (id: string) => apiRequest<Trade[]>("GET", `${S(id)}/trades`);
export const modifyTrade = (
  id: string,
  trade: number,
  change: { at: number; stopLoss?: number | null; takeProfit?: number | null; comment?: string; setup?: string },
) => apiRequest<SessionState>("PATCH", `${S(id)}/trades/${trade}`, change);
export const closeTrade = (id: string, trade: number, at: number, quantity?: number, requestId?: string) =>
  apiRequest<SessionState>("POST", `${S(id)}/trades/${trade}/close`, { at, quantity: quantity ?? null, requestId });

export const getStatistics = (id: string) => apiRequest<Statistics>("GET", `${S(id)}/statistics`);
export const getBalanceCurve = (id: string) => apiRequest<CurvePoint[]>("GET", `${S(id)}/balance-curve`);

export interface EquityPoint {
  time: number;
  balance: number;
  equity: number;
  drawdown: number;
  drawdownPercent: number;
}

export interface ComparisonRow {
  id: string;
  name: string;
  strategy: string;
  status: SessionStatus;
  symbols: string[];
  startTime: number;
  processedUntil: number;
  netProfit: number;
  returnPercent: number | null;
  winRate: number | null;
  profitFactor: number | null;
  maxDrawdown: number;
  maxDrawdownPercent: number;
  totalTrades: number;
  averagePlannedRiskReward: number | null;
  averageRMultiple: number | null;
  averageHoldingSeconds: number | null;
  expectancy: number | null;
  totalCosts: number;
}

export const getEquityCurve = (id: string) => apiRequest<EquityPoint[]>("GET", `${S(id)}/equity-curve`);
export const compareSessions = (ids: string[]) =>
  apiRequest<ComparisonRow[]>("GET", `/backtesting/compare?ids=${ids.map(enc).join(",")}`);

/** Steps a session can move by (same list as the backend's STEPS). */
export const SESSION_STEPS: readonly Timeframe[] = ["1m", "5m", "15m", "30m", "1H", "4H", "1D"];
