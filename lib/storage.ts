import type { State } from "./types";
import { emptyState } from "./demo";
import { isFils } from "./money";
import { isISODate } from "./dates";

export const STORAGE_KEY = "sorted.v1";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Defensive load: anything malformed falls back to an empty plan rather than crashing. */
export function parseState(raw: string | null): State | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || data.schema !== 1) return null;
    const base = emptyState();
    const s: State = {
      ...base,
      ...data,
      consent: { ...base.consent, ...(data.consent ?? {}) },
      advisor: { ...base.advisor, ...(data.advisor ?? {}) },
      budgets: data.budgets && typeof data.budgets === "object" && !Array.isArray(data.budgets) ? data.budgets : {},
      finDismissed: Array.isArray(data.finDismissed) ? data.finDismissed.filter((x: unknown) => typeof x === "string") : [],
    };
    for (const [k, v] of Object.entries(s.budgets)) if (!isFils(v) || (v as number) < 0) delete (s.budgets as Record<string, unknown>)[k];
    for (const key of ["transactions", "bills", "income", "goals", "contributions", "wishes", "events", "owed", "members", "shared"] as const) {
      if (!Array.isArray(s[key])) (s as unknown as Record<string, unknown>)[key] = [];
    }
    s.transactions = s.transactions.filter((t) => isFils(t.amount) && isISODate(t.date));
    s.bills = s.bills.filter((b) => isFils(b.amount) && isISODate(b.due));
    if (s.plan && (!isFils(s.plan.openingBalance) || !isFils(s.plan.protectedCash) || !isISODate(s.plan.payday))) {
      s.plan = null;
      s.onboarded = false;
    }
    if (![0, 1, 2].includes(s.theme)) s.theme = 0;
    return s;
  } catch {
    return null;
  }
}

export function loadState(store: StorageLike | undefined): State | null {
  if (!store) return null;
  try {
    return parseState(store.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveState(store: StorageLike | undefined, state: State): boolean {
  if (!store) return false;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState(store: StorageLike | undefined) {
  try {
    store?.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Export everything as a portable JSON document. */
export function exportJson(state: State): string {
  return JSON.stringify({ app: "sorted", exportedAt: new Date().toISOString(), currency: "AED", amountsIn: "fils", data: state }, null, 2);
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** Ledger as CSV with AED amounts to two decimals. */
export function exportCsv(state: State): string {
  const rows = [["date", "description", "category", "kind", "amount_aed"]];
  for (const t of [...state.transactions].sort((a, b) => a.date.localeCompare(b.date))) {
    const sign = t.amount < 0 ? "-" : "";
    const abs = Math.abs(t.amount);
    rows.push([t.date, t.note, t.category, t.kind, `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}
