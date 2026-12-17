"use client";

import clsx from "clsx";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { useDeviceNumber } from "@/lib/ui/devicePrefs";
import { MdAdd, MdArrowDownward, MdArrowUpward, MdCheck, MdClose, MdDeleteOutline, MdEdit } from "react-icons/md";
import { formatPercent, formatPrice, changeClass } from "@/lib/market/format";
import { getInstrument, providerLabel } from "@/lib/market/instruments";
import { useCatalogVersion } from "@/lib/market/useCatalog";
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
import HeightHandle from "./HeightHandle";
import SymbolPicker from "./SymbolPicker";
import ToolButton from "./ToolButton";

interface Props {
  quotes?: Record<string, Quote>;
  /** Called after an instrument is picked (the phone panel closes itself). */
  onSelect?: () => void;
  /** The "Add symbol" search opened or closed (the sidebar makes room for its results). */
  onAddingChange?: (adding: boolean) => void;
  /** The sidebar column, for the add-symbol panel's resize limit. */
  containerRef?: RefObject<HTMLElement | null>;
}

/** The add-symbol panel's starting height, and the room always kept for the list's rows. */
const ADD_DEFAULT_HEIGHT = 340;
const LIST_MIN_HEIGHT = 140;

/**
 * Watchlists (SRS §3.5): several named lists you can create, rename, delete,
 * add to, remove from and reorder, with the latest price and 24h change per row.
 */
export default function Watchlist({ quotes, onSelect, onAddingChange, containerRef }: Props) {
  const dispatch = useAppDispatch();
  useCatalogVersion();
  const { lists, activeId } = useAppSelector((s) => s.watchlists);
  const currentId = useAppSelector((s) => s.chart.instrumentId);
  const list = lists.find((l) => l.id === activeId) ?? lists[0];

  const [editing, setEditing] = useState(false);
  const [adding, setAddingState] = useState(false);
  const setAdding = (value: boolean) => {
    setAddingState(value);
    onAddingChange?.(value);
  };
  const [creating, setCreating] = useState(false);
  // Drag the handle above the add-symbol panel to trade its height against the list's.
  const [savedAddHeight, saveAddHeight] = useDeviceNumber("watchlistAddHeight", ADD_DEFAULT_HEIGHT);
  const [dragAddHeight, setDragAddHeight] = useState<number | null>(null);
  const addHeight = dragAddHeight ?? savedAddHeight;
  const ownRef = useRef<HTMLDivElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const stopEditing = () => {
    setEditing(false);
    setConfirmDelete(false);
  };

  return (
    <div ref={ownRef} className="flex min-h-0 flex-1 flex-col overflow-hidden text-sm">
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
        <li className={clsx("grid gap-3 px-3 py-1 text-[11px] uppercase text-muted", editing ? "grid-cols-1" : "grid-cols-[1fr_auto_auto]")}>
          <span>Symbol</span>
          {!editing && <span className="text-right">Last</span>}
          {!editing && <span className="w-16 text-right">Chg%</span>}
        </li>
        {list.instrumentIds.map((id, index) => {
          const instrument = getInstrument(id);
          if (!instrument) return null;
          const quote = quotes?.[instrument.id];
          const usable = instrument.status === "active";
          return (
            <li key={id} className={clsx("flex items-center", instrument.id === currentId && "bg-hover")}>
              <button
                type="button"
                disabled={!usable}
                onClick={() => {
                  dispatch(setInstrument(instrument.id));
                  onSelect?.();
                }}
                className={clsx(
                  "grid min-w-0 flex-1 items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-left hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40 max-md:py-2.5",
                  // While editing, the move/remove buttons take the price columns' place.
                  editing ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_auto_auto]",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-fg">{instrument.symbol}</span>
                  <span className="block truncate text-xs text-muted">{usable ? `${instrument.name} · ${providerLabel(instrument.provider)}` : "no data"}</span>

                </span>
                {!editing && (
                  <span className="text-right text-[13px] tabular-nums text-fg">
                    {quote ? formatPrice(quote.last, instrument.pricePrecision) : "—"}
                  </span>
                )}
                {!editing && (
                  <span className={clsx("w-16 text-right text-xs tabular-nums", quote ? changeClass(quote.changePercent) : "text-muted")}>
                    {quote ? formatPercent(quote.changePercent) : "—"}
                  </span>
                )}
                {/* Bid and ask under the row, across its full width, when the provider streams them (Deriv). */}
                {quote?.bid !== undefined && quote?.ask !== undefined && (
                  <span className="col-span-full flex gap-3 text-[11px] tabular-nums">
                    <span className="text-muted">
                      Bid <span className="text-down">{formatPrice(quote.bid, instrument.pricePrecision)}</span>
                    </span>
                    <span className="text-muted">
                      Ask <span className="text-up">{formatPrice(quote.ask, instrument.pricePrecision)}</span>
                    </span>
                  </span>
                )}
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

      {/* Add symbol: while open its results take the space below the list (the details hide). */}
      {adding && (
        <HeightHandle
          label="Resize watchlist and symbol search"
          height={addHeight}
          onPreview={setDragAddHeight}
          onCommit={saveAddHeight}
          containerRef={containerRef ?? ownRef}
          defaultHeight={ADD_DEFAULT_HEIGHT}
          min={200}
          minAbove={LIST_MIN_HEIGHT}
        />
      )}
      <div
        className={clsx("border-t border-line bg-panel", adding ? "flex min-h-0 shrink-0 flex-col" : "shrink-0")}
        style={adding ? { height: addHeight } : undefined}
      >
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
  return (
    <SymbolPicker
      placeholder="Search symbol to add"
      exclude={existing}
      onPick={(i) => onAdd(i.id)}
      onClose={onClose}
      rowIcon={<MdAdd size={16} />}
      emptyText={(q) => `No more symbols match “${q}” (matches already in this list are hidden)`}
      listClassName="flex-1"
    />
  );
}
