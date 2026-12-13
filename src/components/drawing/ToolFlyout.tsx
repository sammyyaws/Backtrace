"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { MdArrowDownward, MdArrowUpward, MdClose, MdSearch } from "react-icons/md";
import { PiStar, PiStarFill } from "react-icons/pi";
import { CATEGORY_ICONS } from "@/config/drawingTools";
import { CATEGORIES, getTool, TOOLS } from "@/lib/drawing/registry";
import type { AnyTool } from "@/lib/drawing/types";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { moveFavorite, setFavoritesBar, toggleFavorite } from "@/store/slices/drawingPrefsSlice";
import { setActiveTool } from "@/store/slices/toolsSlice";
import { setToolMenu } from "@/store/slices/uiSlice";

const TABS = [{ id: "favorites", name: "Favourites" }, { id: "recent", name: "Recent" }, ...CATEGORIES, { id: "all", name: "All" }];

/**
 * The drawing tool picker (Drawing Tools Spec §2, §6.1): categories, search, favourites and recent tools.
 * A side panel on desktop, a bottom sheet on phones. Picking a tool activates it and closes the picker.
 */
export default function ToolFlyout() {
  const dispatch = useAppDispatch();
  const menu = useAppSelector((s) => s.ui.toolMenu);
  if (menu === null) return null;
  return <Panel key={menu} initial={menu} onClose={() => dispatch(setToolMenu(null))} />;
}

function Panel({ initial, onClose }: { initial: string; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const { favorites, recentTools, favoritesBar } = useAppSelector((s) => s.drawingPrefs);
  const activeToolId = useAppSelector((s) => s.tools.activeToolId);
  const [tab, setTab] = useState(initial);
  const [query, setQuery] = useState("");

  const tools = useMemo<AnyTool[]>(() => {
    const q = query.trim().toLowerCase();
    if (q) return TOOLS.filter((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
    if (tab === "favorites") return favorites.map((id) => getTool(id)).filter((t): t is AnyTool => !!t);
    if (tab === "recent") return recentTools.map((id) => getTool(id)).filter((t): t is AnyTool => !!t);
    if (tab === "all") return TOOLS;
    return TOOLS.filter((t) => t.category === tab);
  }, [tab, query, favorites, recentTools]);

  const pick = (id: string) => {
    dispatch(setActiveTool(id));
    onClose();
  };

  return (
    <>
      {/* Phones: tapping outside closes the sheet. */}
      <div className="absolute inset-0 z-20 md:hidden" onPointerDown={onClose} />
      <section
        aria-label="Drawing tools"
        className={clsx(
          "absolute z-30 flex flex-col border-line bg-raised shadow-2xl",
          "md:bottom-0 md:left-0 md:top-0 md:w-80 md:border-r",
          "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[70%] max-md:rounded-t-xl max-md:border-t",
        )}
      >
        <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line pl-3 pr-1">
          <MdSearch size={16} className="text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search drawing tools"
            aria-label="Search drawing tools"
            className="h-8 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          <button type="button" aria-label="Close tool picker" onClick={onClose} className="rounded p-1.5 text-muted hover:bg-hover hover:text-fg">
            <MdClose size={18} />
          </button>
        </div>

        {!query && (
          <div role="tablist" aria-label="Tool categories" className="flex shrink-0 flex-wrap gap-1 border-b border-line px-2 py-1.5">
            {TABS.map((t) => {
              const Icon = CATEGORY_ICONS[t.id as keyof typeof CATEGORY_ICONS];
              return (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={clsx("flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs", tab === t.id ? "bg-hover text-accent" : "text-muted hover:bg-hover hover:text-fg")}
                >
                  {Icon && <Icon size={14} />}
                  {t.name}
                </button>
              );
            })}
          </div>
        )}

        {!query && tab === "favorites" && (
          // The favourites bar on the chart shows these tools in this order.
          <label className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={favoritesBar.visible}
              onChange={(e) => dispatch(setFavoritesBar({ visible: e.target.checked }))}
              className="h-3.5 w-3.5 accent-[var(--color-accent)]"
            />
            Show favourites bar on the chart
          </label>
        )}

        <ul className="min-h-0 flex-1 overflow-y-auto py-1">
          {tools.length === 0 && (
            <li className="px-4 py-6 text-center text-xs text-muted">
              {query ? "No drawing tool matches." : tab === "favorites" ? "Star a tool to keep it here." : "Tools you use will appear here."}
            </li>
          )}
          {tools.map((t, i) => {
            const fav = favorites.includes(t.id);
            const Icon = CATEGORY_ICONS[t.category];
            return (
              <li key={t.id} className="group flex items-center">
                <button
                  type="button"
                  title={t.description}
                  onClick={() => pick(t.id)}
                  className={clsx("flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-hover max-md:py-2.5", activeToolId === t.id ? "text-accent" : "text-fg")}
                >
                  <Icon size={16} className="shrink-0 text-muted" />
                  <span className="min-w-0 flex-1 truncate">{t.name}</span>
                  {t.shortcut && <kbd className="shrink-0 rounded border border-line px-1 text-[10px] text-muted max-md:hidden">{t.shortcut}</kbd>}
                </button>
                {!query && tab === "favorites" && (
                  <span className="flex shrink-0 items-center">
                    <button type="button" aria-label={`Move ${t.name} up`} title="Move up" disabled={i === 0} onClick={() => dispatch(moveFavorite({ id: t.id, dir: -1 }))} className="p-1.5 text-muted hover:text-fg disabled:opacity-30">
                      <MdArrowUpward size={14} />
                    </button>
                    <button type="button" aria-label={`Move ${t.name} down`} title="Move down" disabled={i === tools.length - 1} onClick={() => dispatch(moveFavorite({ id: t.id, dir: 1 }))} className="p-1.5 text-muted hover:text-fg disabled:opacity-30">
                      <MdArrowDownward size={14} />
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  aria-label={fav ? `Remove ${t.name} from favourites` : `Add ${t.name} to favourites`}
                  aria-pressed={fav}
                  onClick={() => dispatch(toggleFavorite(t.id))}
                  className={clsx("shrink-0 p-2.5 hover:text-accent", fav ? "text-accent" : "text-muted md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100")}
                >
                  {fav ? <PiStarFill size={15} /> : <PiStar size={15} />}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
