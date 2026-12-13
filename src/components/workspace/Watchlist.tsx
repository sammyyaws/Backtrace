"use client";

import clsx from "clsx";
import { useState, type FormEvent } from "react";
import { MdAdd, MdArrowDownward, MdArrowUpward, MdCheck, MdClose, MdDeleteOutline, MdEdit } from "react-icons/md";
import { formatPercent, formatPrice, changeClass } from "@/lib/market/format";
import { getInstrument, searchInstruments } from "@/lib/market/instruments";
import type { Quote } from "@/lib/market/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setInstrument } from "@/store/slices/chartSlice";
import {
  addToWatchlist,
  createWatchlist,
  deleteWatchlist,
  moveInWatchlist,
  removeFromWatchlist,
  renameWatchlist,
  setActiveWatchlist,
} from "@/store/slices/watchlistSlice";
import ToolButton from "./ToolButton";

interface Props {
  quotes?: Record<string, Quote>;
  /** Called after an instrument is picked (the phone panel closes itself). */
  onSelect?: () => void;
}

/**
 * Watchlists (SRS §3.5): several named lists you can create, rename, delete,
 * add to, remove from and reorder, with the latest price and 24h change per row.
 */
export default function Watchlist({ quotes, onSelect }: Props) {
  const dispatch = useAppDispatch();
  const { lists, activeId } = useAppSelector((s) => s.watchlists);
  const currentId = useAppSelector((s) => s.chart.instrumentId);
  const list = lists.find((l) => l.id === activeId) ?? lists[0];

  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const stopEditing = () => {
    setEditing(false);
    setConfirmDelete(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      {/* List picker and actions */}
      <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
        <select
          aria-label="Watchlist"
          value={list.id}
          onChange={(e) => {
            dispatch(setActiveWatchlist(e.target.value));
            stopEditing();
          }}
          className="h-8 min-w-0 flex-1 rounded bg-transparent px-1 font-medium text-fg hover:bg-hover [&>option]:bg-raised"
        >
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <ToolButton label="New watchlist" onClick={() => setCreating((v) => !v)} active={creating}>
          <MdAdd size={18} />
        </ToolButton>
        <ToolButton label={editing ? "Done editing" : "Edit watchlist"} onClick={() => (editing ? stopEditing() : setEditing(true))} active={editing}>
          {editing ? <MdCheck size={18} /> : <MdEdit size={17} />}
        </ToolButton>
      </div>

      {creating && (
        <NameForm
          placeholder="New watchlist name"
          submitLabel="Create"
          onSubmit={(name) => {
            dispatch(createWatchlist(name));
            setCreating(false);
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      {editing && (
        <div className="flex items-center gap-1 border-b border-line px-2 py-1.5">
          <NameForm
            key={list.id}
            inline
            initial={list.name}
            placeholder="List name"
            submitLabel="Rename"
            onSubmit={(name) => dispatch(renameWatchlist({ id: list.id, name }))}
          />
          <button
            type="button"
            disabled={lists.length <= 1}
            title={lists.length <= 1 ? "You need at least one watchlist" : "Delete this watchlist"}
            onClick={() => {
              if (!confirmDelete) return setConfirmDelete(true);
              dispatch(deleteWatchlist(list.id));
              stopEditing();
            }}
            className={clsx(
              "flex h-8 shrink-0 items-center gap-1 rounded px-2 text-xs hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35",
              confirmDelete ? "text-down" : "text-muted",
            )}
          >
            <MdDeleteOutline size={16} />
            {confirmDelete ? "Delete?" : "Delete"}
          </button>
        </div>
      )}

      {/* Rows */}
      <ul className="min-h-0 flex-1 overflow-y-auto">
        <li className="grid grid-cols-[1fr_auto_auto] gap-3 px-3 py-1 text-[11px] uppercase text-muted">
          <span>Symbol</span>
          <span className="text-right">Last</span>
          <span className="w-16 text-right">Chg%</span>
        </li>
        {list.instrumentIds.map((id, index) => {
          const instrument = getInstrument(id);
          if (!instrument) return null;
          const quote = quotes?.[id];
          const usable = instrument.status === "active";
          return (
            <li key={id} className={clsx("flex items-center", id === currentId && "bg-hover")}>
              <button
                type="button"
                disabled={!usable}
                onClick={() => {
                  dispatch(setInstrument(id));
                  onSelect?.();
                }}
                className="grid min-w-0 flex-1 grid-cols-[1fr_auto_auto] items-center gap-3 px-3 py-1.5 text-left hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 max-md:py-2.5"
              >
                <span className="min-w-0">
                  <span className="block font-medium text-fg">{instrument.symbol}</span>
                  <span className="block truncate text-xs text-muted">{usable ? instrument.name : "no data"}</span>
                </span>
                <span className="text-right tabular-nums text-fg">
                  {quote ? formatPrice(quote.last, instrument.pricePrecision) : "—"}
                </span>
                <span className={clsx("w-16 text-right text-xs tabular-nums", quote ? changeClass(quote.changePercent) : "text-muted")}>
                  {quote ? formatPercent(quote.changePercent) : "—"}
                </span>
              </button>
              {editing && (
                <div className="flex shrink-0 pr-1">
                  <ToolButton label="Move up" disabled={index === 0} onClick={() => dispatch(moveInWatchlist({ listId: list.id, from: index, to: index - 1 }))}>
                    <MdArrowUpward size={15} />
                  </ToolButton>
                  <ToolButton
                    label="Move down"
                    disabled={index === list.instrumentIds.length - 1}
                    onClick={() => dispatch(moveInWatchlist({ listId: list.id, from: index, to: index + 1 }))}
                  >
                    <MdArrowDownward size={15} />
                  </ToolButton>
                  <ToolButton label={`Remove ${instrument.symbol}`} onClick={() => dispatch(removeFromWatchlist({ listId: list.id, instrumentId: id }))}>
                    <MdClose size={16} />
                  </ToolButton>
                </div>
              )}
            </li>
          );
        })}
        {list.instrumentIds.length === 0 && <li className="px-3 py-4 text-center text-xs text-muted">This watchlist is empty.</li>}
      </ul>

      {/* Add symbol */}
      <div className="border-t border-line">
        {adding ? (
          <AddSymbol
            existing={list.instrumentIds}
            onAdd={(instrumentId) => dispatch(addToWatchlist({ listId: list.id, instrumentId }))}
            onClose={() => setAdding(false)}
          />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className="flex h-9 w-full items-center gap-1.5 px-3 text-xs text-muted hover:bg-hover hover:text-fg">
            <MdAdd size={16} /> Add symbol
          </button>
        )}
      </div>
    </div>
  );
}

function NameForm({
  initial = "",
  placeholder,
  submitLabel,
  inline,
  onSubmit,
  onCancel,
}: {
  initial?: string;
  placeholder: string;
  submitLabel: string;
  inline?: boolean;
  onSubmit: (name: string) => void;
  onCancel?: () => void;
}) {
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onSubmit(value);
  };
  return (
    <form onSubmit={submit} className={clsx("flex items-center gap-1", inline ? "min-w-0 flex-1" : "border-b border-line px-2 py-1.5")}>
      <input
        autoFocus={!inline}
        value={value}
        maxLength={40}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 min-w-0 flex-1 rounded border border-line bg-transparent px-2 text-fg outline-none placeholder:text-muted focus:border-accent max-md:text-base"
      />
      <button
        type="submit"
        disabled={!value.trim() || (inline && value.trim() === initial)}
        className="h-8 shrink-0 rounded px-2 text-xs text-accent hover:bg-hover disabled:cursor-not-allowed disabled:opacity-35"
      >
        {submitLabel}
      </button>
    </form>
  );
}

function AddSymbol({ existing, onAdd, onClose }: { existing: string[]; onAdd: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const results = searchInstruments(query).filter((i) => !existing.includes(i.id));
  return (
    <div>
      <div className="flex items-center">
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onClose()}
          placeholder="Search symbol or name"
          aria-label="Search symbol to add"
          className="h-9 min-w-0 flex-1 bg-transparent px-3 text-fg outline-none placeholder:text-muted max-md:text-base"
        />
        <ToolButton label="Close" onClick={onClose}>
          <MdClose size={16} />
        </ToolButton>
      </div>
      <ul className="max-h-40 overflow-y-auto border-t border-line">
        {results.map((i) => (
          <li key={i.id}>
            <button type="button" onClick={() => onAdd(i.id)} className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-hover max-md:py-2.5">
              <span className="min-w-0 truncate">
                <span className="font-medium text-fg">{i.symbol}</span>
                <span className="ml-2 text-xs text-muted">{i.name}</span>
              </span>
              <MdAdd size={16} className="shrink-0 text-muted" />
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="px-3 py-2 text-xs text-muted">No more matches</li>}
      </ul>
    </div>
  );
}
