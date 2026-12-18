"use client";

import clsx from "clsx";
import { useRef, useState } from "react";
import { importMt5, type Mt5ImportResult } from "@/lib/api/journal";
import { errorMessage } from "@/lib/backtesting/useTrading";
import { money, pnlClass, utc } from "@/components/backtesting/format";
import { button, Field, input, primary } from "./ui";
import { reloadLabels } from "./useJournalLabels";

const OFFSETS = Array.from({ length: 27 }, (_, i) => (i - 12) * 60);
const label = (m: number) => (m === 0 ? "UTC" : `UTC${m > 0 ? "+" : "-"}${Math.abs(m) / 60}`);

/**
 * Imports an MT5 history report: the trader picks the file and the broker's server time zone, sees a
 * preview (account, trades, P/L, symbols we couldn't match), then imports. Trades already in the
 * journal are skipped, so a newer report can be uploaded at any time.
 */
export default function Mt5Import({ onImported }: { onImported?: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [offset, setOffset] = useState(120);
  const [preview, setPreview] = useState<Mt5ImportResult | null>(null);
  const [done, setDone] = useState<Mt5ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (dry: boolean, f = picked) => {
    if (!f) return;
    setBusy(true);
    setError(null);
    try {
      const r = await importMt5(f, offset, dry);
      if (dry) setPreview(r);
      else {
        setDone(r);
        setPreview(null);
        void reloadLabels();
        onImported?.();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 text-xs">
      <ol className="ml-4 list-decimal text-muted">
        <li>In MetaTrader 5, open the History tab (Toolbox, Ctrl+T) and pick the period, for example All history.</li>
        <li>Right-click the list, choose Report, and save it as HTML or Open XML (Excel).</li>
        <li>Upload it here. Nothing is saved until you press Import.</li>
      </ol>
      <div className="flex flex-wrap items-end gap-2">
        <input ref={file} type="file" accept=".htm,.html,.xlsx" className="hidden" onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setPicked(f);
          setPreview(null);
          setDone(null);
          if (f) void run(true, f);
        }} />
        <button type="button" disabled={busy} onClick={() => file.current?.click()} className={button}>
          {picked ? "Choose another report" : "Choose MT5 report"}
        </button>
        <Field label="Broker server time" className="w-40">
          <select value={offset} onChange={(e) => { setOffset(Number(e.target.value)); setPreview(null); }} className={input}>
            {OFFSETS.map((m) => <option key={m} value={m}>{label(m)}</option>)}
          </select>
        </Field>
        {picked && !preview && !done && (
          <button type="button" disabled={busy} onClick={() => void run(true)} className={button}>{busy ? "Reading…" : "Preview"}</button>
        )}
      </div>
      <p className="text-[11px] text-muted">
        Most brokers and prop firms run their MT5 server on UTC+2 in winter and UTC+3 in summer. If you aren&apos;t sure, compare a trade&apos;s time in MT5 with the
        time you placed it.
      </p>
      {error && <p className="text-danger">{error}</p>}
      {preview && <Summary r={preview} />}
      {preview && (
        <div className="flex gap-2">
          <button type="button" disabled={busy || preview.newTrades === 0} onClick={() => void run(false)} className={primary}>
            {busy ? "Importing…" : preview.newTrades ? `Import ${preview.newTrades} trades` : "Nothing new to import"}
          </button>
        </div>
      )}
      {done && (
        <p className="rounded border border-line p-2 text-fg">
          Imported {done.newTrades} trades into the account “MT5 {done.account.login}”{done.duplicates ? ` (${done.duplicates} were already in your journal)` : ""}. Open the
          Dashboard or Trades tab to see them; pick the account in the filters to see it on its own.
        </p>
      )}
    </div>
  );
}

function Summary({ r }: { r: Mt5ImportResult }) {
  const rows: [string, string, string?][] = [
    ["Account", `${r.account.login || "?"}${r.account.server ? ` · ${r.account.server}` : ""}${r.account.type ? ` (${r.account.type})` : ""}`],
    ["Name / company", [r.account.name, r.account.company].filter(Boolean).join(" · ") || "–"],
    ["Starting balance", r.account.initialBalance === null ? "–" : `${money(r.account.initialBalance)} ${r.account.currency !== "USD" ? r.account.currency : ""}`],
    ["New trades", String(r.newTrades)],
    ["Already imported", String(r.duplicates)],
    ["Period (UTC)", r.from ? `${utc(r.from)} – ${utc(r.to)}` : "–"],
    ["Net P/L of new trades", money(r.netProfit, true), pnlClass(r.netProfit)],
    ["Open positions left out", String(r.openPositionsSkipped)],
  ];
  return (
    <div className="flex flex-col gap-1.5 rounded border border-line p-2">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 sm:grid-cols-4">
        {rows.map(([k, v, cls]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className={clsx("tabular-nums", cls ?? "text-fg")}>{v}</dd>
          </div>
        ))}
      </dl>
      {r.unmatchedSymbols.length > 0 && (
        <p className="text-muted">
          Not in the SAYSTICKS catalog (imported under their MT5 names, without a chart link): {r.unmatchedSymbols.join(", ")}.
        </p>
      )}
      {r.warnings.map((w) => <p key={w} className="text-warning">{w}</p>)}
    </div>
  );
}
