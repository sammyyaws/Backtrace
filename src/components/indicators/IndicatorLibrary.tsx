"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { MdAdd, MdClose, MdSearch, MdStar, MdStarBorder } from "react-icons/md";
import { CATEGORIES, getIndicator, indicatorsIn, listIndicators, searchIndicators, type IndicatorDefinition, type ParamDef } from "@/lib/indicators";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { indicatorUsed, toggleFavoriteIndicator } from "@/store/slices/indicatorPrefsSlice";
import { addIndicator } from "@/store/slices/indicatorsSlice";
import { setIndicatorLibraryOpen } from "@/store/slices/uiSlice";

/**
 * Indicator Library (Indicator SRS §3, §19.1): search by partial name or keyword, browse by
 * category, favourites and recently used. Each entry shows its description, whether it draws on the
 * price chart or in its own pane, and its default parameters. Clicking adds it (the library stays
 * open so several can be added); the counter shows how many of that indicator are already on.
 */
export default function IndicatorLibrary() {
  const open = useAppSelector((s) => s.ui.indicatorLibraryOpen);
  return open ? <Library /> : null;
}

type Tab = "favorites" | "recent" | "all" | (typeof CATEGORIES)[number]["id"];

function Library() {
  const dispatch = useAppDispatch();
  const { favorites, recent } = useAppSelector((s) => s.indicatorPrefs);
  const instances = useAppSelector((s) => s.indicators);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>(favorites.length ? "favorites" : "all");
  const [added, setAdded] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const close = () => dispatch(setIndicatorLibraryOpen(false));

  useEffect(() => {
    // Don't pop the phone keyboard over the list; desktop users can type straight away.
    if (window.matchMedia("(min-width: 768px)").matches) searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && dispatch(setIndicatorLibraryOpen(false));
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dispatch]);

  const list: IndicatorDefinition[] = useMemo(() => {
    if (query.trim()) return searchIndicators(query);
    if (tab === "favorites") return favorites.map(getIndicator).filter((d): d is IndicatorDefinition => !!d);
    if (tab === "recent") return recent.map(getIndicator).filter((d): d is IndicatorDefinition => !!d);
    if (tab === "all") return [...listIndicators()].sort((a, b) => a.name.localeCompare(b.name));
    return indicatorsIn(tab);
  }, [query, tab, favorites, recent]);

  const countOf = (type: string) => instances.order.filter((id) => instances.byId[id]?.type === type).length;
  const add = (def: IndicatorDefinition) => {
    dispatch(addIndicator(def.id));
    dispatch(indicatorUsed(def.id));
    setAdded(def.id);
    setTimeout(() => setAdded((a) => (a === def.id ? null : a)), 1200);
  };

  const tabs: [Tab, string][] = [["favorites", "Favourites"], ["recent", "Recently used"], ["all", "All"], ...CATEGORIES.map((c) => [c.id, c.name] as [Tab, string])];

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 md:items-center" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div role="dialog" aria-modal="true" aria-label="Indicators" className="flex h-[90dvh] w-full flex-col overflow-hidden rounded-t-xl border border-line bg-raised shadow-2xl md:h-[min(40rem,85dvh)] md:w-[46rem] md:rounded-xl">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3">
          <MdSearch className="shrink-0 text-muted" size={18} />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search indicators (name or keyword)"
            aria-label="Search indicators"
            className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          <button type="button" aria-label="Close" onClick={close} className="flex h-8 w-8 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg">
            <MdClose size={18} />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          {/* Categories: a column on desktop, wrapping chips on phones. */}
          <nav aria-label="Indicator categories" className={clsx("shrink-0 border-line md:w-44 md:overflow-y-auto md:border-r md:py-2 max-md:flex max-md:flex-wrap max-md:gap-1 max-md:border-b max-md:p-2", query && "max-md:hidden")}>
            {tabs.map(([id, name]) => (
              <button
                key={id}
                type="button"
                aria-current={!query && tab === id}
                onClick={() => {
                  setTab(id);
                  setQuery("");
                }}
                className={clsx(
                  "block text-left text-sm md:w-full md:px-4 md:py-1.5 max-md:rounded-full max-md:border max-md:border-line max-md:px-3 max-md:py-1 max-md:text-xs",
                  !query && tab === id ? "text-accent md:bg-hover max-md:border-accent" : "text-muted hover:text-fg",
                )}
              >
                {name}
              </button>
            ))}
          </nav>
          <ul className="min-h-0 flex-1 overflow-y-auto py-1" aria-label="Indicator list">
            {list.length === 0 && (
              <li className="px-4 py-8 text-center text-sm text-muted">
                {query ? `No indicators match “${query}”.` : tab === "favorites" ? "Star an indicator to keep it here." : tab === "recent" ? "Indicators you add will show up here." : "Nothing here."}
              </li>
            )}
            {list.map((def) => {
              const n = countOf(def.id);
              const fav = favorites.includes(def.id);
              return (
                <li key={def.id} className="group flex items-start gap-1 px-2 hover:bg-hover">
                  <button type="button" onClick={() => add(def)} className="min-w-0 flex-1 px-2 py-2 text-left" aria-label={`Add ${def.name}`}>
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-fg">{def.name}</span>
                      <span className="shrink-0 rounded border border-line px-1 text-[10px] uppercase tracking-wide text-muted">
                        {def.placement.default === "overlay" ? "On chart" : "Own pane"}
                      </span>
                      {n > 0 && <span className="shrink-0 text-[11px] text-accent">{n} on chart</span>}
                      {added === def.id && <span className="shrink-0 text-[11px] text-up">Added</span>}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{def.description}</span>
                    {def.params.length > 0 && <span className="mt-0.5 block truncate text-[11px] text-muted/80">Defaults: {describeDefaults(def.params)}</span>}
                  </button>
                  <button
                    type="button"
                    aria-label={`Favourite ${def.name}`}
                    aria-pressed={fav}
                    onClick={() => dispatch(toggleFavoriteIndicator(def.id))}
                    className={clsx("mt-2 flex h-8 w-8 shrink-0 items-center justify-center rounded hover:bg-panel", fav ? "text-amber-400" : "text-muted md:opacity-0 md:group-hover:opacity-100")}
                  >
                    {fav ? <MdStar size={18} /> : <MdStarBorder size={18} />}
                  </button>
                  <span className="mt-2 flex h-8 w-6 items-center justify-center text-muted max-md:hidden" aria-hidden>
                    <MdAdd className="opacity-0 group-hover:opacity-100" />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** "Length 20 · Source close · StdDev 2" */
function describeDefaults(params: ParamDef[]): string {
  return params
    .slice(0, 5)
    .map((p) => {
      const v = p.type === "select" ? p.options.find((o) => o.value === p.default)?.label : p.type === "instrument" ? String(p.default).split(":").pop() : String(p.default);
      return `${p.label} ${v}`;
    })
    .join(" · ");
}
