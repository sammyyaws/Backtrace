"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  listAccounts,
  listEmotionCategories,
  listMistakeCategories,
  listSetups,
  listStrategies,
  type Account,
  type Category,
  type Setup,
  type Strategy,
} from "@/lib/api/journal";

interface Labels {
  accounts: Account[];
  strategies: Strategy[];
  setups: Setup[];
  mistakes: Category[];
  emotions: Category[];
  loaded: boolean;
}

/** The user's strategies, setups and categories: loaded once per page, shared by every form. */
let labels: Labels = { accounts: [], strategies: [], setups: [], mistakes: [], emotions: [], loaded: false };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function reloadLabels(): Promise<void> {
  loading = Promise.all([listStrategies(), listSetups(), listMistakeCategories(), listEmotionCategories(), listAccounts()])
    .then(([strategies, setups, mistakes, emotions, accounts]) => {
      labels = { accounts, strategies, setups, mistakes, emotions, loaded: true };
      emit();
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
  return loading;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY = labels;

export function useJournalLabels() {
  const value = useSyncExternalStore(subscribe, () => labels, () => EMPTY);
  useEffect(() => {
    if (!labels.loaded && !loading) void reloadLabels();
  }, []);
  return { ...value, reload: () => void reloadLabels() };
}
