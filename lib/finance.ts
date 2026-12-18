import { allocate, type Fils } from "./money";
import { spendingDays, monthOf, type ISODate, type MonthKey } from "./dates";
import type { Bill, Category, Goal, Member, SharedCost, State } from "./types";

/** Actual cash: opening balance plus every recorded ledger movement. Pending income is never here. */
export function actualBalance(state: Pick<State, "plan" | "transactions">): Fils {
  if (!state.plan) return 0;
  return state.transactions.reduce((sum, t) => sum + t.amount, state.plan.openingBalance);
}

/** Members who may take part in a split: me, plus invitees who have accepted. */
export function splitMembers(members: Member[]): Member[] {
  return members.filter((m) => m.isMe || m.consent === "accepted");
}

/** Every participant's share of a shared cost, in fils, always summing to the total. */
export function shares(cost: SharedCost, members: Member[]): Map<string, Fils> {
  const people = splitMembers(members);
  const result = new Map<string, Fils>();
  if (people.length === 0) return result;
  let weights: number[];
  if (cost.split === "proportional") {
    weights = people.map((m) => Math.max(0, m.income));
    if (weights.every((w) => w === 0)) weights = people.map(() => 1);
  } else if (cost.split === "custom") {
    weights = people.map((m) => Math.max(0, Math.round(cost.custom[m.id] ?? 0)));
    if (weights.every((w) => w === 0)) weights = people.map(() => 1);
  } else {
    weights = people.map(() => 1);
  }
  allocate(cost.amount, weights).forEach((v, i) => result.set(people[i].id, v));
  return result;
}

export function myShare(cost: SharedCost, members: Member[]): Fils {
  const me = members.find((m) => m.isMe);
  if (!me) return cost.amount; // no household set up → the whole cost is mine
  return shares(cost, members).get(me.id) ?? 0;
}

/** Unpaid bills that fall before payday (including overdue ones). */
export function billsBeforePayday(bills: Bill[], payday: ISODate): Bill[] {
  return bills.filter((b) => b.paidTxnId === null && b.due < payday);
}

export function sharedBeforePayday(shared: SharedCost[], payday: ISODate): SharedCost[] {
  return shared.filter((c) => c.paidTxnId === null && c.due < payday);
}

export interface Summary {
  hasPlan: boolean;
  today: ISODate;
  payday: ISODate | null;
  actual: Fils;
  protectedCash: Fils;
  bills: Fils;
  household: Fils;
  /** Cash expected on payday eve once commitments clear (excludes pending income). */
  projected: Fils;
  /** Free to spend: projected minus protected cash. May be negative. */
  available: Fils;
  days: number;
  /** Floor(available / days) to the fils; 0 when nothing is available. */
  perDay: Fils;
  shortfall: Fils;
  expired: boolean;
  pendingIncome: Fils;
  goalSaved: Fils;
}

/**
 * The single source of truth for "how much can I spend".
 * available = actual − protected − unpaid bills before payday − my household share (once).
 * Goal contributions already left actual cash through the ledger, so they are not deducted again.
 */
export function summarize(state: State, today: ISODate): Summary {
  const plan = state.plan;
  const actual = actualBalance(state);
  const pendingIncome = state.income
    .filter((i) => i.receivedTxnId === null)
    .reduce((s, i) => s + i.amount, 0);
  const goalSaved = state.contributions.reduce((s, c) => s + c.amount, 0);
  if (!plan) {
    return {
      hasPlan: false, today, payday: null, actual, protectedCash: 0, bills: 0, household: 0,
      projected: actual, available: 0, days: 0, perDay: 0, shortfall: 0, expired: false,
      pendingIncome, goalSaved,
    };
  }
  const bills = billsBeforePayday(state.bills, plan.payday).reduce((s, b) => s + b.amount, 0);
  const household = sharedBeforePayday(state.shared, plan.payday).reduce(
    (s, c) => s + myShare(c, state.members),
    0,
  );
  const projected = actual - bills - household;
  const available = projected - plan.protectedCash;
  const days = spendingDays(today, plan.payday);
  return {
    hasPlan: true,
    today,
    payday: plan.payday,
    actual,
    protectedCash: plan.protectedCash,
    bills,
    household,
    projected,
    available,
    days,
    perDay: dailyAllowance(available, days),
    shortfall: available < 0 ? -available : 0,
    expired: days === 0,
    pendingIncome,
    goalSaved,
  };
}

export function dailyAllowance(available: Fils, days: number): Fils {
  if (days <= 0 || available <= 0) return 0;
  return Math.floor(available / days);
}

export interface Preview {
  price: Fils;
  remaining: Fils;
  perDay: Fils;
  shortfall: Fils;
  affordable: boolean;
  expired: boolean;
}

/** "Can I afford it?" — a pure preview. Never mutates state. */
export function previewPurchase(summary: Summary, price: Fils): Preview {
  const remaining = summary.available - price;
  return {
    price,
    remaining,
    perDay: dailyAllowance(remaining, summary.days),
    shortfall: remaining < 0 ? -remaining : 0,
    affordable: remaining >= 0 && !summary.expired,
    expired: summary.expired,
  };
}

export function goalProgress(goal: Goal, state: Pick<State, "contributions">) {
  const saved = state.contributions
    .filter((c) => c.goalId === goal.id)
    .reduce((s, c) => s + c.amount, 0);
  const pct = goal.target > 0 ? Math.min(100, Math.floor((saved * 100) / goal.target)) : 0;
  return { saved, pct, left: Math.max(0, goal.target - saved) };
}

/** Spending per category for a month (expenses, bills, household; not goals or adjustments). */
export function spendingByCategory(state: State, month: MonthKey): { category: Category; total: Fils }[] {
  const totals = new Map<Category, Fils>();
  for (const t of state.transactions) {
    if (monthOf(t.date) !== month || t.amount >= 0) continue;
    if (t.kind === "goal" || t.kind === "adjustment") continue;
    totals.set(t.category, (totals.get(t.category) ?? 0) - t.amount);
  }
  return [...totals.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);
}

export function monthTotals(state: State, month: MonthKey) {
  let moneyIn = 0;
  let moneyOut = 0;
  for (const t of state.transactions) {
    if (monthOf(t.date) !== month || t.kind === "adjustment") continue;
    if (t.amount > 0) moneyIn += t.amount;
    else moneyOut -= t.amount;
  }
  return { moneyIn, moneyOut };
}
