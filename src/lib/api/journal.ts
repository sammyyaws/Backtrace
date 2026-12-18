import { apiDownload, apiRequest, apiUpload, apiUrl } from "./client";

/**
 * Trading journal (account required): /api/journal/ on the backend. Backtest trades arrive here by
 * themselves (source "backtest"); their prices and results come from the backtest and can't be edited,
 * their documentation can.
 */

export type Source = "manual" | "backtest" | "live" | "imported";
export type Direction = "long" | "short";
export type TradeStatus = "planned" | "open" | "closed" | "cancelled";
export type Phase = "before" | "during" | "after";
export type Severity = "minor" | "moderate" | "major" | "critical";
export type Stage = "before" | "entry" | "during" | "exit" | "review" | "general";
export type NoteCategory =
  | "pre_trade" | "entry" | "observation" | "management" | "exit" | "review" | "lesson" | "general"
  | "strategy" | "structure" | "levels" | "strength" | "weakness"; // prettier-ignore

export interface JournalTrade {
  id: string;
  accountId: string | null;
  source: Source;
  externalId: string;
  instrumentId: string | null;
  symbol: string;
  assetClass: string;
  direction: Direction;
  status: TradeStatus;
  strategyId: string | null;
  strategy: string | null;
  setupId: string | null;
  setup: string | null;
  tradingSession: string;
  timeframe: string;
  entryTime: number | null;
  exitTime: number | null;
  entryPrice: number | null;
  exitPrice: number | null;
  quantity: number | null;
  entries: number;
  stopLoss: number | null;
  takeProfit: number | null;
  riskPercent: number | null;
  riskAmount: number | null;
  mfe: number | null;
  mae: number | null;
  grossPnl: number | null;
  commission: number;
  swap: number;
  otherCosts: number;
  spreadCost: number;
  totalCosts: number;
  netPnl: number | null;
  currency: string;
  pnlIsManual: boolean;
  rMultiple: number | null;
  rating: number | null;
  marketCondition: string;
  higherTimeframeBias: string;
  lowerTimeframeConfirmation: string;
  entryConfirmation: string;
  confluence: string;
  entryReason: string;
  exitReason: string;
  tags: string[];
  backtestSessionId: string | null;
  backtestTrade: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface Execution {
  id?: number;
  kind: string;
  price: number;
  quantity: number;
  commission?: number;
  fees?: number;
  time: number;
  notes?: string;
  pnl?: number;
  fromBacktest?: boolean;
}

export interface Emotion {
  id: number;
  name: string;
  phase: Phase;
  intensity: number;
  description: string;
  managed: boolean | null;
}

export interface Mistake {
  id: number;
  categoryId: string;
  category: string;
  group: string;
  severity: Severity;
  description: string;
  lesson: string;
  time: number | null;
  screenshotId: string | null;
}

export interface Review {
  setupRating: number | null;
  entryRating: number | null;
  riskRating: number | null;
  managementRating: number | null;
  exitRating: number | null;
  adherenceRating: number | null;
  overallRating: number | null;
  followedPlan: boolean | null;
  takeAgain: boolean | null;
  whatHappened: string;
  whyEntered: string;
  wentWell: string;
  wentWrong: string;
  improvements: string;
  lessons: string;
  score: number | null;
  updatedAt?: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  category: NoteCategory;
  replayTime: number | null;
  instrumentId: string;
  tradeId: string | null;
  dailyId: string | null;
  backtestSessionId: string | null;
  strategyId: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AnnotationType =
  | "entry_zone" | "stop_zone" | "target_zone" | "liquidity_sweep" | "break_of_structure" | "fair_value_gap"
  | "support_resistance" | "market_structure" | "session_high_low" | "note"; // prettier-ignore

export interface Annotation {
  id: string;
  type: AnnotationType;
  /** 0-1 of the picture's width and height. */
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  label: string;
}

export interface Screenshot {
  id: string;
  stage: Stage;
  instrumentId: string;
  timeframe: string;
  chartTime: number | null;
  description: string;
  chartState: Record<string, unknown>;
  annotations: Annotation[];
  tradeId: string | null;
  backtestSessionId: string | null;
  width: number;
  height: number;
  url: string;
  createdAt: string;
}

export interface TradeDetail extends JournalTrade {
  executions: Execution[];
  emotions: Emotion[];
  mistakes: Mistake[];
  notes: Note[];
  screenshots: Screenshot[];
  review: Review | null;
  marketSessions: string[];
}

export interface Category {
  id: string;
  name: string;
  group?: string;
  description: string;
  isDefault: boolean;
}

export interface Strategy {
  id: string;
  name: string;
  description: string;
  entryRules: string;
  exitRules: string;
  riskRules: string;
  timeframes: string[];
  instruments: string[];
  sessions: string[];
  isActive: boolean;
  performance?: Summary & {
    otherCurrencyTrades: number;
    byInstrument: BreakdownRow[];
    bySession: BreakdownRow[];
    commonMistakes: MistakeRow[];
    followedPlanRate: number | null;
  };
}

export interface Setup {
  id: string;
  name: string;
  description: string;
  category: string;
  strategyId: string | null;
}

export interface Account {
  id: string;
  name: string;
  type: "backtest" | "demo" | "live" | "manual";
  broker: string;
  currency: string;
  initialBalance: number | null;
}

export interface DailyJournal {
  id: string;
  date: string;
  marketOutlook: string;
  preMarketAnalysis: string;
  objectives: string;
  plannedInstruments: string[];
  plannedSetups: string;
  maxDailyRisk: number | null;
  rules: string;
  observations: string;
  followedPlan: boolean | null;
  respectedRisk: boolean | null;
  didWell: string;
  mistakes: string;
  emotions: string;
  lessons: string;
  improveTomorrow: string;
}

export interface MarketSession {
  id: string;
  date: string;
  name: string;
  type: "asian" | "london" | "new_york" | "overlap" | "custom";
  startTime: string | null;
  endTime: string | null;
  marketConditions: string;
  notes: string;
  tradeIds: string[];
  performance?: Summary & { otherCurrencyTrades: number };
}

export interface Summary {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  winRate: number | null;
  lossRate: number | null;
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
  maxDrawdown: number;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  averageHoldingSeconds: number | null;
  totalCosts: number;
  averageExecutionRating: number | null;
}

export interface Overview extends Summary {
  otherCurrencyTrades: number;
  openTrades: number;
}

export interface EquityPoint {
  time: number;
  trade: string;
  pnl: number;
  cumulative: number;
  drawdown: number;
}

export interface BreakdownRow {
  key: string;
  totalTrades: number;
  winRate: number | null;
  netProfit: number;
  profitFactor: number | null;
  averageRMultiple: number | null;
  maxDrawdown: number;
  averageExecutionRating: number | null;
  expectancy: number | null;
}

export interface EmotionRow {
  emotion: string;
  phase: Phase;
  count: number;
  averageIntensity: number;
  winRate: number;
  netProfit: number;
  averagePnl: number;
}

export interface MistakeRow {
  mistake: string;
  group: string;
  count: number;
  netProfit: number;
  averagePnl: number;
  winRate: number;
  severe: number;
}

export interface RiskStats {
  tradesWithRisk: number;
  averageRiskPercent: number | null;
  largestRiskPercent: number | null;
  riskPercentSpread: number | null;
  averagePlannedRiskReward: number | null;
  averageRealizedR: number | null;
  lossesBeyondOneR: number;
  violations: string[];
}

export interface CalendarDay {
  date: string;
  netProfit: number;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
}

export type Breakdown = "instrument" | "strategy" | "setup" | "session" | "weekday" | "timeframe" | "source" | "direction" | "month";

/** Filters shared by the trade list, analytics and reports (journal spec 15). */
export type TradeFilters = Partial<{
  from: number;
  to: number;
  source: string;
  symbol: string;
  direction: string;
  status: string;
  session: string;
  timeframe: string;
  strategy: string;
  setup: string;
  account: string;
  backtestSession: string;
  emotion: string;
  mistake: string;
  minRating: number;
  result: "win" | "loss" | "breakeven";
  q: string;
}>;

export function query(params: Record<string, string | number | null | undefined>): string {
  const q = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
  return q ? `?${q}` : "";
}

const J = "/journal";
const enc = encodeURIComponent;

// Trades
export const listTrades = (filters: TradeFilters, opts: { page?: number; pageSize?: number; sort?: string } = {}) =>
  apiRequest<{ count: number; page: number; pageSize: number; results: JournalTrade[] }>("GET", `${J}/trades${query({ ...filters, ...opts })}`);
export const getTrade = (id: string) => apiRequest<TradeDetail>("GET", `${J}/trades/${enc(id)}`);
export const createTrade = (t: Partial<JournalTrade> & { executions?: Execution[] }) => apiRequest<TradeDetail>("POST", `${J}/trades`, t);
export const updateTrade = (id: string, patch: Partial<JournalTrade>) => apiRequest<TradeDetail>("PATCH", `${J}/trades/${enc(id)}`, patch);
export const deleteTrade = (id: string) => apiRequest<void>("DELETE", `${J}/trades/${enc(id)}`);
export const closeTrade = (id: string, exit: { price: number; time: number; quantity?: number; commission?: number }) =>
  apiRequest<TradeDetail>("POST", `${J}/trades/${enc(id)}/close`, exit);
export const addExecution = (id: string, e: Execution) => apiRequest<Execution>("POST", `${J}/trades/${enc(id)}/executions`, e);
export const deleteExecution = (pk: number) => apiRequest<void>("DELETE", `${J}/executions/${pk}`);
export const addEmotion = (id: string, e: Omit<Emotion, "id">) => apiRequest<Emotion>("POST", `${J}/trades/${enc(id)}/emotions`, e);
export const deleteEmotion = (pk: number) => apiRequest<void>("DELETE", `${J}/emotions/${pk}`);
export const addMistake = (id: string, m: { categoryId: string; severity: Severity; description?: string; lesson?: string }) =>
  apiRequest<Mistake>("POST", `${J}/trades/${enc(id)}/mistakes`, m);
export const deleteMistake = (pk: number) => apiRequest<void>("DELETE", `${J}/mistakes/${pk}`);
export const saveReview = (id: string, r: Partial<Review>) => apiRequest<Review>("PUT", `${J}/trades/${enc(id)}/review`, r);
export const getAudit = (id: string) =>
  apiRequest<{ at: string; changes: Record<string, [string | null, string | null]>; bySync: boolean }[]>("GET", `${J}/trades/${enc(id)}/audit`);

// Notes and screenshots
export const listNotes = (filters: Record<string, string | undefined>) => apiRequest<Note[]>("GET", `${J}/notes${query(filters)}`);
export const createNote = (n: Partial<Note> & { content: string }) => apiRequest<Note>("POST", `${J}/notes`, n);
export const updateNote = (id: string, patch: Partial<Note>) => apiRequest<Note>("PATCH", `${J}/notes/${enc(id)}`, patch);
export const deleteNote = (id: string) => apiRequest<void>("DELETE", `${J}/notes/${enc(id)}`);
export const listScreenshots = (filters: Record<string, string | undefined>) => apiRequest<Screenshot[]>("GET", `${J}/screenshots${query(filters)}`);
export function uploadScreenshot(image: Blob, meta: Partial<Omit<Screenshot, "id" | "url" | "width" | "height">>) {
  const form = new FormData();
  form.append("image", image, "chart.png");
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined || v === null) continue;
    form.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  return apiUpload<Screenshot>(`${J}/screenshots`, form);
}
export const updateScreenshot = (id: string, patch: Partial<Pick<Screenshot, "description" | "stage" | "annotations" | "tradeId">>) =>
  apiRequest<Screenshot>("PATCH", `${J}/screenshots/${enc(id)}`, patch);
export const deleteScreenshot = (id: string) => apiRequest<void>("DELETE", `${J}/screenshots/${enc(id)}`);
export const screenshotUrl = (s: Screenshot) => apiUrl(`${J}/screenshots/${enc(s.id)}/image`);

// Labels
export const listStrategies = () => apiRequest<Strategy[]>("GET", `${J}/strategies`);
export const getStrategy = (id: string) => apiRequest<Strategy>("GET", `${J}/strategies/${enc(id)}`);
export const saveStrategy = (s: Partial<Strategy>) =>
  s.id ? apiRequest<Strategy>("PATCH", `${J}/strategies/${enc(s.id)}`, s) : apiRequest<Strategy>("POST", `${J}/strategies`, s);
export const deleteStrategy = (id: string) => apiRequest<void>("DELETE", `${J}/strategies/${enc(id)}`);
export const listSetups = () => apiRequest<Setup[]>("GET", `${J}/setups`);
export const saveSetup = (s: Partial<Setup>) =>
  s.id ? apiRequest<Setup>("PATCH", `${J}/setups/${enc(s.id)}`, s) : apiRequest<Setup>("POST", `${J}/setups`, s);
export const deleteSetup = (id: string) => apiRequest<void>("DELETE", `${J}/setups/${enc(id)}`);
export const listMistakeCategories = () => apiRequest<Category[]>("GET", `${J}/mistake-categories`);
export const addMistakeCategory = (c: { name: string; group: string; description?: string }) => apiRequest<Category>("POST", `${J}/mistake-categories`, c);
export const deleteMistakeCategory = (id: string) => apiRequest<void>("DELETE", `${J}/mistake-categories/${enc(id)}`);
export const listEmotionCategories = () => apiRequest<Category[]>("GET", `${J}/emotion-categories`);
export const addEmotionCategory = (c: { name: string; description?: string }) => apiRequest<Category>("POST", `${J}/emotion-categories`, c);
export const deleteEmotionCategory = (id: string) => apiRequest<void>("DELETE", `${J}/emotion-categories/${enc(id)}`);
export const listAccounts = () => apiRequest<Account[]>("GET", `${J}/accounts`);

// Days and sessions
export const listDaily = () => apiRequest<DailyJournal[]>("GET", `${J}/daily`);
export const saveDaily = (d: Partial<DailyJournal>) =>
  d.id ? apiRequest<DailyJournal>("PATCH", `${J}/daily/${enc(d.id)}`, d) : apiRequest<DailyJournal>("POST", `${J}/daily`, d);
export const deleteDaily = (id: string) => apiRequest<void>("DELETE", `${J}/daily/${enc(id)}`);
export const listMarketSessions = () => apiRequest<MarketSession[]>("GET", `${J}/sessions`);
export const getMarketSession = (id: string) => apiRequest<MarketSession>("GET", `${J}/sessions/${enc(id)}`);
export const saveMarketSession = (s: Partial<MarketSession>) =>
  s.id ? apiRequest<MarketSession>("PATCH", `${J}/sessions/${enc(s.id)}`, s) : apiRequest<MarketSession>("POST", `${J}/sessions`, s);
export const deleteMarketSession = (id: string) => apiRequest<void>("DELETE", `${J}/sessions/${enc(id)}`);

// Analytics, imports, reports
export const getOverview = (f: TradeFilters) => apiRequest<Overview>("GET", `${J}/analytics/overview${query(f)}`);
export const getEquity = (f: TradeFilters) => apiRequest<EquityPoint[]>("GET", `${J}/analytics/equity-curve${query(f)}`);
export const getBreakdown = (f: TradeFilters, by: Breakdown) => apiRequest<BreakdownRow[]>("GET", `${J}/analytics/breakdown${query({ ...f, by })}`);
export const getEmotionStats = (f: TradeFilters) => apiRequest<EmotionRow[]>("GET", `${J}/analytics/emotions${query(f)}`);
export const getMistakeStats = (f: TradeFilters) =>
  apiRequest<{ mistakes: MistakeRow[]; byMonth: { month: string; count: number }[]; withoutMistakes: Summary | null }>("GET", `${J}/analytics/mistakes${query(f)}`);
export const getRiskStats = (f: TradeFilters) => apiRequest<RiskStats>("GET", `${J}/analytics/risk${query(f)}`);
export const getCalendar = (f: TradeFilters, month?: string) => apiRequest<CalendarDay[]>("GET", `${J}/analytics/calendar${query({ ...f, month })}`);
export const importBacktesting = (sessionId?: string) => apiRequest<{ trades: number }>("POST", `${J}/imports/backtesting`, sessionId ? { sessionId } : {});
export const exportReport = (type: "csv" | "xlsx" | "pdf", f: TradeFilters, title?: string) =>
  apiDownload(`${J}/reports/export${query({ ...f, type, title })}`);

export interface Mt5ImportResult {
  dryRun: boolean;
  account: { login: string; name: string; company: string; server: string; currency: string; type: string; initialBalance: number | null };
  newTrades: number;
  duplicates: number;
  openPositionsSkipped: number;
  unmatchedSymbols: string[];
  netProfit: number;
  from: number | null;
  to: number | null;
  source: "positions" | "deals";
  warnings: string[];
  accountId?: string;
}

/** An MT5 history report (HTML or Excel). `utcOffset`: the broker server's minutes from UTC. */
export function importMt5(file: File, utcOffset: number, dryRun: boolean) {
  const form = new FormData();
  form.append("file", file, file.name);
  form.append("utcOffset", String(utcOffset));
  if (dryRun) form.append("dryRun", "1");
  return apiUpload<Mt5ImportResult>(`${J}/imports/mt5`, form);
}
