"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { reduce, DomainError, type Action } from "./reducer";
import { summarize, type Summary } from "./finance";
import { dubaiToday, monthOf, type ISODate, type MonthKey } from "./dates";
import { clearState, loadState, saveState } from "./storage";
import { demoState, emptyState } from "./demo";
import type { State } from "./types";
import { THEMES } from "./types";
import { cloud } from "./cloud";

export interface Toast {
  id: number;
  message: string;
  tone: "ok" | "error" | "info";
  undo?: boolean;
}

interface Store {
  ready: boolean;
  state: State;
  today: ISODate;
  month: MonthKey;
  setMonth(m: MonthKey): void;
  summary: Summary;
  /** Apply an action. Returns true on success; failures show a gentle message instead. */
  dispatch(action: Action, message?: string): boolean;
  undo(): void;
  canUndo: boolean;
  toasts: Toast[];
  notify(message: string, tone?: Toast["tone"]): void;
  dismiss(id: number): void;
  persisted: boolean;
  startDemo(): void;
  startFresh(): void;
  eraseEverything(): void;
  cloudStatus: string;
  setCloudStatus(s: string): void;
}

const Ctx = createContext<Store | null>(null);
const HISTORY_LIMIT = 30;

function applyTheme(theme: number) {
  const [, ink, accent, canvas, tint] = THEMES[theme] ?? THEMES[0];
  const root = document.documentElement;
  root.style.setProperty("--ink", ink);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--canvas", canvas);
  root.style.setProperty("--tint", tint);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", canvas);
}

/** Optional fixed clock for demos and end-to-end tests: ?today=YYYY-MM-DD */
function initialToday(): ISODate {
  if (typeof window !== "undefined") {
    const q = new URLSearchParams(window.location.search).get("today");
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) {
      sessionStorage.setItem("sorted.today", q);
      return q;
    }
    const s = sessionStorage.getItem("sorted.today");
    if (s) return s;
  }
  return dubaiToday();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>(() => emptyState());
  const [today, setToday] = useState<ISODate>("2000-01-01");
  const [month, setMonth] = useState<MonthKey>("2000-01");
  const historyRef = useRef<State[]>([]);
  const [historyLen, setHistoryLen] = useState(0);
  const setHistory = useCallback((h: State[]) => {
    historyRef.current = h;
    setHistoryLen(h.length);
  }, []);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [persisted, setPersisted] = useState(true);
  const [cloudStatus, setCloudStatus] = useState("");
  const toastId = useRef(0);
  const stateRef = useRef(state);
  const todayRef = useRef(today);
  useEffect(() => {
    todayRef.current = today;
  }, [today]);

  // Load once on the client (localStorage is unavailable during server rendering).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const t = initialToday();
    const loaded = loadState(window.localStorage);
    setToday(t);
    setMonth(monthOf(t));
    const initial = loaded ?? emptyState();
    stateRef.current = initial;
    setState(initial);
    setReady(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Dubai midnight rollover: re-check the date every minute; follow the new month if viewing "now".
  useEffect(() => {
    if (!ready || sessionStorage.getItem("sorted.today")) return;
    const timer = window.setInterval(() => {
      const t = dubaiToday();
      const prev = todayRef.current;
      if (prev === t) return;
      todayRef.current = t;
      setToday(t);
      setMonth((m) => (m === monthOf(prev) ? monthOf(t) : m));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [ready]);

  useEffect(() => {
    if (ready) applyTheme(state.theme);
  }, [ready, state.theme]);

  const commit = useCallback((next: State) => {
    setState(next);
    setPersisted(saveState(window.localStorage, next));
  }, []);

  const notify = useCallback((message: string, tone: Toast["tone"] = "info", undo = false) => {
    const id = ++toastId.current;
    setToasts((ts) => [...ts.slice(-2), { id, message, tone, undo }]);
    window.setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), undo ? 7000 : 4500);
  }, []);

  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);

  const dispatch = useCallback(
    (action: Action, message?: string) => {
      const prev = stateRef.current;
      let next: State;
      try {
        next = reduce(prev, action);
      } catch (e) {
        if (e instanceof DomainError) {
          notify(e.message, "error");
          return false;
        }
        console.error(e);
        notify("Something went wrong. Nothing was changed.", "error");
        return false;
      }
      if (next === prev) return true;
      stateRef.current = next;
      setHistory([...historyRef.current.slice(-HISTORY_LIMIT + 1), prev]);
      commit(next);
      if (message) notify(message, "ok", action.type !== "setTheme");
      if (next.mode === "cloud") {
        cloud.sync(prev, next, action).catch((err: Error) => {
          notify(`Saved on this device. Cloud sync failed: ${err.message}`, "error");
          setCloudStatus("Sync failed. Your changes are safe on this device.");
        });
      }
      return true;
    },
    [commit, notify, setHistory],
  );

  const undo = useCallback(() => {
    const h = historyRef.current;
    if (h.length === 0) return;
    const prev = h[h.length - 1];
    const current = stateRef.current;
    setHistory(h.slice(0, -1));
    stateRef.current = prev;
    commit(prev);
    if (prev.mode === "cloud") cloud.sync(current, prev, { type: "replace", state: prev }).catch(() => undefined);
    setToasts((ts) => ts.filter((t) => !t.undo));
    notify("Undone. Everything is back as it was.", "info");
  }, [commit, notify, setHistory]);

  const startDemo = useCallback(() => {
    const next = demoState(today, stateRef.current.theme);
    setHistory([]);
    stateRef.current = next;
    commit(next);
    notify("Sample plan loaded. All names and numbers are made up.", "info");
  }, [commit, notify, today, setHistory]);

  const startFresh = useCallback(() => {
    const next = emptyState(stateRef.current.theme);
    setHistory([]);
    stateRef.current = next;
    commit(next);
  }, [commit, setHistory]);

  const eraseEverything = useCallback(() => {
    clearState(window.localStorage);
    const next = emptyState(0);
    setHistory([]);
    stateRef.current = next;
    setState(next);
    applyTheme(0);
  }, [setHistory]);

  const summary = useMemo(() => summarize(state, today), [state, today]);

  const value: Store = {
    ready, state, today, month, setMonth, summary, dispatch, undo, canUndo: historyLen > 0,
    toasts, notify: (m, t) => notify(m, t), dismiss, persisted, startDemo, startFresh, eraseEverything,
    cloudStatus, setCloudStatus,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore must be used inside StoreProvider");
  return s;
}
