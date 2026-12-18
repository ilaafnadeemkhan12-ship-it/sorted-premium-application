/**
 * Fin's financial advisor. Pure, deterministic, integer-fils maths.
 * Works out average income and spending, then builds a balanced savings plan.
 */
import type { Fils } from "../money";
import { addMonths, daysBetween, type ISODate } from "../dates";
import { myShare } from "../finance";
import type { Category, State } from "../types";

/** How much of each category's average Fin is willing to trim. Essentials are never cut. */
export const MAX_CUT: Partial<Record<Category, number>> = {
  dining: 0.5,
  shopping: 0.6,
  fun: 0.6,
  subscriptions: 0.5,
  other: 0.3,
  transport: 0.2,
  groceries: 0.15,
};
export const ESSENTIAL: Category[] = ["housing", "utilities", "health", "education", "family", "remittance"];

export interface Averages {
  /** Days of history used (at least 30, at most 90). */
  windowDays: number;
  monthlyIncome: Fils;
  incomeSource: "told" | "history" | "expected" | "none";
  /** Day-to-day spending per category, scaled to a 30-day month. Bills are counted separately. */
  byCategory: Partial<Record<Category, Fils>>;
  /** Monthly cost of recurring bills, rent cheques, instalments and your household shares. */
  commitments: Fils;
  /** Planned monthly savings already promised to other goals. */
  goalPlans: Fils;
}

const round10 = (fils: Fils) => Math.ceil(fils / 1000) * 1000; // round up to AED 10

export function averages(state: State, today: ISODate): Averages {
  const start = state.plan?.openingDate ?? today;
  const earliest = state.transactions.reduce((min, t) => (t.date < min ? t.date : min), start);
  const windowDays = Math.min(90, Math.max(30, daysBetween(earliest, today) + 1));
  const from = addMonths(today, -3) > earliest ? addMonths(today, -3) : earliest;
  const byCategory: Partial<Record<Category, Fils>> = {};
  let receivedIncome = 0;
  for (const t of state.transactions) {
    if (t.date < from || t.date > today) continue;
    if (t.amount > 0 && t.kind === "income") receivedIncome += t.amount;
    if (t.amount < 0 && t.kind === "expense") byCategory[t.category] = (byCategory[t.category] ?? 0) - t.amount;
  }
  for (const k of Object.keys(byCategory) as Category[]) byCategory[k] = Math.round(((byCategory[k] ?? 0) * 30) / windowDays);

  let monthlyIncome = 0;
  let incomeSource: Averages["incomeSource"] = "none";
  const historyIncome = Math.round((receivedIncome * 30) / windowDays);
  const salary = state.income.filter((i) => !i.receivedTxnId).sort((a, b) => b.amount - a.amount)[0];
  if (state.advisor.monthlyIncome) {
    monthlyIncome = state.advisor.monthlyIncome;
    incomeSource = "told";
  } else if (historyIncome > 0 && windowDays >= 45) {
    monthlyIncome = historyIncome;
    incomeSource = "history";
  } else if (salary) {
    monthlyIncome = salary.amount;
    incomeSource = "expected";
  } else if (historyIncome > 0) {
    monthlyIncome = historyIncome;
    incomeSource = "history";
  }

  // Recurring obligations as a monthly equivalent, one entry per series (the unpaid instance).
  const seen = new Set<string>();
  let commitments = 0;
  for (const b of state.bills) {
    if (!b.repeat || b.paidTxnId || seen.has(b.seriesId)) continue;
    seen.add(b.seriesId);
    commitments += Math.round(b.amount / b.repeat.everyMonths);
  }
  for (const c of state.shared) if (!c.paidTxnId) commitments += myShare(c, state.members);
  const goalPlans = state.goals.reduce((s, g) => s + (g.monthly ?? 0), 0);
  return { windowDays, monthlyIncome, incomeSource, byCategory, commitments, goalPlans };
}

/** Paydays from the plan's next payday up to and including `byDate`, stepping monthly. */
export function paydaysUntil(state: State, today: ISODate, byDate: ISODate): ISODate[] {
  const first = state.plan && state.plan.payday > today ? state.plan.payday : null;
  const out: ISODate[] = [];
  if (!first) {
    for (let i = 1; i <= 120; i++) {
      const d = addMonths(today, i);
      if (d > byDate) break;
      out.push(d);
    }
    return out;
  }
  const anchor = Number(first.slice(8));
  for (let i = 0; i < 120; i++) {
    const d = addMonths(first, i, anchor);
    if (d > byDate) break;
    out.push(d);
  }
  return out;
}

export interface Cut {
  category: Category;
  from: Fils;
  to: Fils;
}

export interface SavingsPlan {
  target: Fils;
  byDate: ISODate;
  paydays: ISODate[];
  perPayday: Fils;
  avg: Averages;
  essentials: Fils; // monthly: commitments + essential day-to-day spending
  flexible: Fils; // monthly: day-to-day flexible spending
  surplus: Fils; // monthly income − essentials − flexible − other goal plans
  cuts: Cut[];
  budgets: Partial<Record<Category, Fils>>;
  feasible: boolean;
  needsIncome: boolean;
  /** When not feasible: what you could save by the date, and when you could reach the full target. */
  achievable: Fils;
  realisticDate: ISODate | null;
}

export function planSavings(state: State, today: ISODate, target: Fils, byDate: ISODate): SavingsPlan {
  const avg = averages(state, today);
  const paydays = paydaysUntil(state, today, byDate);
  const n = Math.max(1, paydays.length);
  const perPayday = Math.ceil(target / n);
  // A flexible category's planned level is the larger of its history and the budget the
  // user already set: a budget is money they intend to spend, even if history is thin.
  const planned: Partial<Record<Category, Fils>> = { ...avg.byCategory };
  for (const [cat, b] of Object.entries(state.budgets) as [Category, Fils][]) {
    if (!ESSENTIAL.includes(cat) && b > (planned[cat] ?? 0)) planned[cat] = b;
  }
  let essentialSpend = 0;
  let flexible = 0;
  for (const [cat, v] of Object.entries(planned) as [Category, Fils][]) {
    if (ESSENTIAL.includes(cat)) essentialSpend += v;
    else flexible += v;
  }
  const essentials = avg.commitments + essentialSpend;
  const surplus = avg.monthlyIncome - essentials - flexible - avg.goalPlans;
  const needsIncome = avg.monthlyIncome === 0;

  // Squeeze flexible categories proportionally, never past their cap.
  const room = (Object.entries(planned) as [Category, Fils][])
    .filter(([c, v]) => !ESSENTIAL.includes(c) && v > 0 && (MAX_CUT[c] ?? 0) > 0)
    .map(([c, v]) => ({ category: c, from: v, max: Math.floor(v * (MAX_CUT[c] ?? 0)) }))
    .sort((a, b) => b.max - a.max);
  const maxCuts = room.reduce((s, r) => s + r.max, 0);
  const gap = Math.max(0, perPayday - surplus);
  const cuts: Cut[] = [];
  if (gap > 0 && maxCuts > 0) {
    const share = Math.min(1, gap / maxCuts);
    let remaining = Math.min(gap, maxCuts);
    for (const r of room) {
      const cut = Math.min(r.max, Math.ceil(r.max * share), remaining);
      remaining -= cut;
      if (cut > 0) cuts.push({ category: r.category, from: r.from, to: r.from - cut });
    }
  }
  const budgets: Partial<Record<Category, Fils>> = {};
  for (const [cat, v] of Object.entries(planned) as [Category, Fils][]) {
    if (ESSENTIAL.includes(cat) || v <= 0) continue;
    const cut = cuts.find((c) => c.category === cat);
    const next = round10(cut ? cut.to : v);
    // Only propose a budget that is new or changes; never raise one as a side effect.
    const current = state.budgets[cat];
    if (current === undefined || (cut && next < current)) budgets[cat] = current === undefined ? next : Math.min(next, current);
  }
  const capacity = surplus + maxCuts;
  const feasible = !needsIncome && paydays.length > 0 && capacity >= perPayday;
  let realisticDate: ISODate | null = null;
  if (!feasible && capacity > 0) {
    const months = Math.ceil(target / capacity);
    realisticDate = paydaysUntil(state, today, addMonths(today, months + 1))[months - 1] ?? addMonths(today, months);
  }
  return {
    target, byDate, paydays, perPayday, avg, essentials, flexible, surplus, cuts, budgets, feasible, needsIncome,
    achievable: Math.max(0, capacity) * paydays.length,
    realisticDate,
  };
}

export interface BudgetLine {
  category: Category;
  budget: Fils | null;
  spent: Fils;
  average: Fils;
}

/** This month's spending against budgets and averages, biggest first. */
export function budgetStatus(state: State, today: ISODate): BudgetLine[] {
  const month = today.slice(0, 7);
  const spent: Partial<Record<Category, Fils>> = {};
  for (const t of state.transactions) {
    if (t.date.slice(0, 7) !== month || t.amount >= 0) continue;
    if (t.kind !== "expense" && t.kind !== "bill" && t.kind !== "household") continue;
    spent[t.category] = (spent[t.category] ?? 0) - t.amount;
  }
  const avg = averages(state, today).byCategory;
  const cats = new Set<Category>([...(Object.keys(spent) as Category[]), ...(Object.keys(state.budgets) as Category[])]);
  return [...cats]
    .map((category) => ({ category, budget: state.budgets[category] ?? null, spent: spent[category] ?? 0, average: avg[category] ?? 0 }))
    .sort((a, b) => b.spent - a.spent || (b.budget ?? 0) - (a.budget ?? 0));
}
