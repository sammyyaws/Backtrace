"use client";

import clsx from "clsx";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MdAdd, MdClose, MdDeleteOutline, MdPlayArrow } from "react-icons/md";
import { Modal } from "@/components/journal/ui";
import { duration as fmtDuration, money as fmtMoney } from "./format";
import {
  compareSessions,
  createSession,
  deleteSession,
  listSessions,
  SESSION_STEPS,
  type BacktestSession,
  type ComparisonRow,
  type SessionSymbol,
} from "@/lib/api/backtesting";
import { getInstrument, providerLabel } from "@/lib/market/instruments";
import type { Timeframe } from "@/lib/market/timeframes";
import SymbolPicker from "@/components/workspace/SymbolPicker";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { openBacktestSession } from "@/lib/backtesting/openSession";
import SessionWorkspace from "./SessionWorkspace";

const MAX_SYMBOLS = 10;

function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : "Something went wrong. Try again.";
}

function formatDate(t: number): string {
  return new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

/** `<input type="datetime-local">` value, read as UTC, to Unix seconds. */
function fromInputUtc(value: string): number | null {
  const t = Date.parse(`${value}:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

function toInputUtc(t: number): string {
  return new Date(t * 1000).toISOString().slice(0, 16);
}

/**
 * Backtesting tab: an account's sessions and a form for a new one. A session holds several symbols
 * on one clock; opening it puts the chart in session mode (see SessionBar).
 */
export default function BacktestingPanel() {
  const status = useAppSelector((s) => s.account.status);

  if (status === "checking") return <p className="p-4 text-sm text-muted">Checking your account…</p>;
  if (status !== "signedIn") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
        <p className="text-sm text-fg">Backtesting needs an account, so your sessions are saved and you can continue them on any device.</p>
        <div className="flex gap-2">
          <Link href="/login" className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-on-accent hover:opacity-90">
            Sign in
          </Link>
          <Link href="/register" className="rounded border border-line px-3 py-1.5 text-sm text-fg hover:bg-hover">
            Create account
          </Link>
        </div>
      </div>
    );
  }
  return <Signed />;
}

function Signed() {
  const open = useAppSelector((s) => s.replay.session !== null);
  return open ? <SessionWorkspace /> : <Sessions />;
}

const STATUS: Record<BacktestSession["status"], string> = {
  draft: "Not started",
  in_progress: "In progress",
  paused: "Paused",
  completed: "Completed",
  archived: "Archived",
};

function Sessions() {
  const dispatch = useAppDispatch();
  const activeId = useAppSelector((s) => s.replay.session?.id ?? null);
  const [sessions, setSessions] = useState<BacktestSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);

  const reload = useCallback(() => {
    listSessions()
      .then((list) => {
        setSessions(list);
        setError(null);
      })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(reload, [reload, activeId]);

  const open = async (s: BacktestSession) => {
    setBusy(s.id);
    try {
      await openBacktestSession(dispatch, s.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (s: BacktestSession) => {
    if (
      !window.confirm(
        `Delete the session "${s.name}"? Its replay, orders and session notes go and this can't be undone. Its trades stay in your trading journal.`,
      )
    )
      return;
    setBusy(s.id);
    try {
      await deleteSession(s.id);
      setSessions((list) => list?.filter((x) => x.id !== s.id) ?? null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (creating) {
    return (
      <NewSessionForm
        onCancel={() => setCreating(false)}
        onCreated={(s) => {
          setCreating(false);
          setSessions((list) => [s, ...(list ?? [])]);
          void open(s);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold text-fg">My sessions</h2>
        <Link href="/journal" className="ml-auto text-xs text-accent hover:underline">
          Trading journal
        </Link>
        <button
          type="button"
          disabled={picked.length < 2}
          title="Tick two or more sessions to compare them"
          onClick={() => setComparing(true)}
          className="rounded border border-line px-2 py-1 text-xs text-fg hover:bg-hover disabled:opacity-40"
        >
          Compare{picked.length ? ` (${picked.length})` : ""}
        </button>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-xs font-medium text-on-accent hover:opacity-90"
        >
          <MdAdd size={16} /> New session
        </button>
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
      {sessions === null && !error && <p className="text-xs text-muted">Loading…</p>}
      {sessions?.length === 0 && (
        <p className="text-xs text-muted">No sessions yet. A session replays one or more symbols from a date you choose, on one clock.</p>
      )}
      {comparing && <Comparison ids={picked} onClose={() => setComparing(false)} />}
      <ul className="flex flex-col divide-y divide-line">
        {sessions?.map((s) => (
          <li key={s.id} className="flex items-center gap-2 py-1.5">
            <input
              type="checkbox"
              aria-label={`Compare ${s.name}`}
              checked={picked.includes(s.id)}
              onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id].slice(-10) : p.filter((x) => x !== s.id)))}
              className="h-4 w-4 accent-[var(--color-accent)]"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm text-fg">{s.name}</span>
                <span className="rounded border border-line px-1 text-[10px] text-muted">{STATUS[s.status]}</span>
              </div>
              <div className="truncate text-[11px] text-muted">
                {s.symbols.map((x) => getInstrument(x.instrumentId)?.symbol ?? x.instrumentId.split(":")[1]).join(", ")} · at{" "}
                {formatDate(s.currentTime)} · balance ${s.balance.toLocaleString("en-US", { maximumFractionDigits: 2 })}
                {s.strategy ? ` · ${s.strategy}` : ""}
              </div>
            </div>
            <button
              type="button"
              disabled={busy === s.id || s.id === activeId}
              onClick={() => void open(s)}
              className="flex items-center gap-0.5 rounded border border-line px-2 py-1 text-xs text-fg hover:bg-hover disabled:opacity-40"
            >
              <MdPlayArrow size={16} /> {s.readOnly ? "Review" : s.status === "draft" ? "Start" : "Continue"}
            </button>
            <button
              type="button"
              aria-label={`Delete ${s.name}`}
              title="Delete"
              disabled={busy === s.id || s.id === activeId}
              onClick={() => void remove(s)}
              className="rounded p-1 text-muted hover:bg-hover hover:text-danger disabled:opacity-40"
            >
              <MdDeleteOutline size={18} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const COMPARE_ROWS: [string, (r: ComparisonRow) => string][] = [
  ["Net profit", (r) => fmtMoney(r.netProfit, true)],
  ["Return", (r) => (r.returnPercent === null ? "–" : `${r.returnPercent.toFixed(2)}%`)],
  ["Trades", (r) => String(r.totalTrades)],
  ["Win rate", (r) => (r.winRate === null ? "–" : `${r.winRate.toFixed(1)}%`)],
  ["Profit factor", (r) => (r.profitFactor === null ? "–" : r.profitFactor.toFixed(2))],
  ["Max drawdown", (r) => `${fmtMoney(r.maxDrawdown)} (${r.maxDrawdownPercent.toFixed(2)}%)`],
  ["Planned reward : risk", (r) => (r.averagePlannedRiskReward === null ? "–" : `${r.averagePlannedRiskReward.toFixed(2)} : 1`)],
  ["Average R", (r) => (r.averageRMultiple === null ? "–" : `${r.averageRMultiple.toFixed(2)}R`)],
  ["Average hold", (r) => fmtDuration(r.averageHoldingSeconds)],
  ["Trading costs", (r) => fmtMoney(r.totalCosts)],
  ["Strategy", (r) => r.strategy || "–"],
];

/** Sessions side by side (backtesting spec 6.5). */
function Comparison({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const [rows, setRows] = useState<ComparisonRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    compareSessions(ids)
      .then((r) => live && setRows(r))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [ids]);
  return (
    <Modal title="Compare sessions" onClose={onClose} wide>
      {error && <p className="text-xs text-danger">{error}</p>}
      {!rows && !error && <p className="text-xs text-muted">Loading…</p>}
      {rows && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead>
              <tr className="border-b border-line">
                <th />
                {rows.map((r) => (
                  <th key={r.id} className="px-2 py-1 text-left font-semibold text-fg">
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map(([label, fn]) => (
                <tr key={label} className="border-b border-line/60">
                  <td className="whitespace-nowrap px-2 py-1 text-muted">{label}</td>
                  {rows.map((r) => (
                    <td key={r.id} className="px-2 py-1 text-fg">
                      {fn(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

function NewSessionForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (s: BacktestSession) => void }) {
  const chartTimeframe = useAppSelector((s) => s.chart.timeframe);
  const [name, setName] = useState("");
  const [symbols, setSymbols] = useState<SessionSymbol[]>([]);
  // Default start: 30 days ago, at midnight UTC.
  const [start, setStart] = useState(() => toInputUtc(Math.floor(Date.now() / 86_400_000 - 30) * 86_400));
  const [step, setStep] = useState<Timeframe>("1H");
  const [balance, setBalance] = useState("10000");
  const [end, setEnd] = useState("");
  const [strategy, setStrategy] = useState("");
  const [description, setDescription] = useState("");
  const [leverage, setLeverage] = useState("100");
  const [risk, setRisk] = useState("1");
  const [commission, setCommission] = useState("0");
  const [slippage, setSlippage] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const startTime = fromInputUtc(start);
    const startingBalance = Number(balance);
    if (!symbols.length) return setError("Add at least one symbol.");
    if (startTime === null || startTime >= Date.now() / 1000) return setError("Pick a start date in the past.");
    if (!(startingBalance > 0)) return setError("The starting balance must be more than 0.");
    const endTime = end ? fromInputUtc(end) : null;
    if (end && (endTime === null || endTime <= startTime)) return setError("The end must be after the start.");
    setSaving(true);
    setError(null);
    try {
      const fallback = symbols.map((s) => getInstrument(s.instrumentId)?.symbol ?? s.instrumentId).join(", ");
      onCreated(
        await createSession({
          name: name.trim() || fallback,
          description: description.trim(),
          strategy: strategy.trim(),
          symbols,
          startTime,
          endTime,
          step,
          startingBalance,
          leverage: Number(leverage) || 100,
          riskPercent: Number(risk) || 0,
          commissionPerLot: Number(commission) || 0,
          slippageTicks: Math.max(0, Math.round(Number(slippage) || 0)),
        }),
      );
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  const field = "h-8 rounded border border-line bg-surface px-2 text-sm text-fg";
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 p-3">
      <div className="flex items-center">
        <h2 className="text-sm font-semibold text-fg">New backtesting session</h2>
        <button type="button" aria-label="Cancel" onClick={onCancel} className="ml-auto rounded p-1 text-muted hover:bg-hover hover:text-fg">
          <MdClose size={18} />
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted">
            Name
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. London open, GBP pairs" className={field} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Strategy (optional)
            <input value={strategy} maxLength={80} onChange={(e) => setStrategy(e.target.value)} placeholder="e.g. London breakout" className={field} />
          </label>
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted">
              Start (UTC)
              <input type="datetime-local" required value={start} onChange={(e) => setStart(e.target.value)} className={field} />
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted">
              End (UTC, optional)
              <input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
            </label>
          </div>
          <div className="flex gap-3">
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted">
              Step
              <select value={step} onChange={(e) => setStep(e.target.value as Timeframe)} className={field}>
                {SESSION_STEPS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-1 flex-col gap-1 text-xs text-muted">
              Balance (USD)
              <input type="number" min={1} step="any" value={balance} onChange={(e) => setBalance(e.target.value)} className={field} />
            </label>
          </div>
          <details className="rounded border border-line px-2 py-1.5">
            <summary className="cursor-pointer text-xs text-fg">Account and costs</summary>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-muted">
                Leverage (1:x)
                <input type="number" min={1} max={1000} value={leverage} onChange={(e) => setLeverage(e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Default risk %
                <input type="number" min={0} max={100} step="any" value={risk} onChange={(e) => setRisk(e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Commission / lot / side ($)
                <input type="number" min={0} step="any" value={commission} onChange={(e) => setCommission(e.target.value)} className={field} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-muted">
                Slippage (ticks)
                <input type="number" min={0} max={1000} value={slippage} onChange={(e) => setSlippage(e.target.value)} className={field} />
              </label>
              <label className="col-span-2 flex flex-col gap-1 text-xs text-muted">
                Description (optional)
                <textarea value={description} maxLength={2000} rows={2} onChange={(e) => setDescription(e.target.value)} className="rounded border border-line bg-surface p-1.5 text-sm text-fg" />
              </label>
              <p className="col-span-2 text-[11px] text-muted">Spreads default to each instrument&apos;s typical spread; change them per symbol in the session&apos;s settings.</p>
            </div>
          </details>
          {symbols.length > 0 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Session symbols">
              {symbols.map((s) => {
                const instrument = getInstrument(s.instrumentId);
                return (
                  <li key={s.instrumentId} className="flex items-center gap-1 rounded-full border border-line py-0.5 pl-2.5 pr-1 text-xs text-fg">
                    {instrument?.symbol ?? s.instrumentId}
                    <span className="text-muted">{instrument ? providerLabel(instrument.provider) : ""}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${instrument?.symbol ?? s.instrumentId}`}
                      onClick={() => setSymbols((list) => list.filter((x) => x.instrumentId !== s.instrumentId))}
                      className="rounded-full p-0.5 text-muted hover:bg-hover hover:text-fg"
                    >
                      <MdClose size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className={clsx("flex flex-col gap-1 text-xs text-muted", symbols.length >= MAX_SYMBOLS && "pointer-events-none opacity-50")}>
          Symbols ({symbols.length}/{MAX_SYMBOLS})
          <div className="rounded border border-line">
            <SymbolPicker
              backtesting
              placeholder="Add symbols…"
              listClassName="max-h-48"
              exclude={symbols.map((s) => s.instrumentId)}
              rowIcon={<MdAdd size={16} />}
              onPick={(i) =>
                setSymbols((list) => (list.length >= MAX_SYMBOLS ? list : [...list, { instrumentId: i.id, timeframe: chartTimeframe }]))
              }
            />
          </div>
        </div>
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-50">
          {saving ? "Creating…" : "Create and start"}
        </button>
        <button type="button" onClick={onCancel} className="rounded border border-line px-3 py-1.5 text-sm text-fg hover:bg-hover">
          Cancel
        </button>
      </div>
    </form>
  );
}
