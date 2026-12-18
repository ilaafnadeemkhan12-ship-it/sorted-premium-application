import { addDays, addMonths, type ISODate } from "./dates";
import type { Bill, State, Transaction } from "./types";
import { defaultDraft } from "./reducer";
import { formatAed } from "./money";
import { formatDate } from "./dates";

let counter = 0;
export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  counter += 1;
  return `id-${Date.now().toString(36)}-${counter}-${Math.random().toString(36).slice(2, 8)}`;
}

export function emptyState(theme = 0): State {
  return {
    schema: 1,
    mode: "local",
    theme,
    onboarded: false,
    plan: null,
    transactions: [],
    bills: [],
    income: [],
    goals: [],
    contributions: [],
    wishes: [],
    events: [],
    owed: [],
    members: [],
    shared: [],
    consent: { reminders: false, householdSharing: false, voice: false, ai: false },
    budgets: {},
    advisor: { monthlyIncome: null },
    finDismissed: [],
  };
}

/**
 * Synthetic demo data. Every name and number is made up.
 * It reproduces the brief's check: 6000 − 1500 − 3200 − 300 = AED 1,000 available over 13 days.
 */
export function demoState(today: ISODate, theme = 0): State {
  const d = (n: number) => addDays(today, n);
  const bill = (id: string, name: string, amount: number, due: ISODate, extra: Partial<Bill> = {}): Bill => ({
    id, seriesId: id, name, amount, due, category: "housing", kind: "bill", repeat: null, paidTxnId: null, ...extra,
  });

  const transactions: Transaction[] = [
    { id: "t-coffee", date: d(-1), amount: -1800, kind: "expense", category: "dining", note: "Karak & breakfast", refId: null },
    { id: "t-taxi", date: d(-2), amount: -4250, kind: "expense", category: "transport", note: "Taxi to Marina", refId: null },
    { id: "t-groc", date: d(-3), amount: -21675, kind: "expense", category: "groceries", note: "Weekly groceries", refId: null },
    { id: "t-phone", date: d(-6), amount: -12500, kind: "bill", category: "utilities", note: "Mobile plan", refId: "b-phone" },
    { id: "t-c1", date: d(-8), amount: -50000, kind: "goal", category: "other", note: "Saved to Wedding", refId: "g-wedding" },
    { id: "t-c2", date: d(-8), amount: -20000, kind: "goal", category: "other", note: "Saved to Rainy day", refId: "g-rainy" },
  ];
  const ledgerTotal = transactions.reduce((s, t) => s + t.amount, 0);
  const actualTarget = 600_000; // AED 6,000 actual cash today

  const owedDue = d(-2);
  const owed = { from: "Desert Home Furnishings", amount: 24000, due: owedDue, kind: "refund" as const };

  return {
    schema: 1,
    mode: "demo",
    theme,
    onboarded: true,
    plan: {
      openingBalance: actualTarget - ledgerTotal,
      openingDate: d(-10),
      protectedCash: 150_000,
      payday: d(13),
    },
    transactions,
    bills: [
      bill("b-rent", "Rent cheque 2 of 4", 270_000, d(3), {
        kind: "rent_cheque",
        repeat: { everyMonths: 3, remaining: 3, anchorDay: Number(d(3).slice(8)) },
      }),
      bill("b-dewa", "DEWA electricity & water", 50_000, d(5), { category: "utilities", repeat: { everyMonths: 1, remaining: null, anchorDay: Number(d(5).slice(8)) } }),
      bill("b-car", "Car instalment 9 of 24", 145_000, d(16), {
        category: "transport",
        kind: "instalment",
        repeat: { everyMonths: 1, remaining: 16, anchorDay: Number(d(16).slice(8)) },
      }),
      bill("b-phone", "Mobile plan", 12_500, d(-6), { category: "utilities", paidTxnId: "t-phone" }),
    ],
    income: [{ id: "i-salary", name: "Salary", amount: 1_450_000, expected: d(13), receivedTxnId: null }],
    goals: [
      { id: "g-holiday", name: "Holiday in Georgia", emoji: "🌴", type: "savings", target: 500_000, targetDate: addMonths(today, 5) },
      { id: "g-wedding", name: "Wedding", emoji: "💍", type: "wedding", target: 1_000_000, targetDate: addMonths(today, 10) },
      { id: "g-rainy", name: "Rainy day", emoji: "✨", type: "emergency", target: 200_000, targetDate: null },
      { id: "g-card", name: "Credit card payoff", emoji: "🧾", type: "debt", target: 400_000, targetDate: addMonths(today, 8) },
    ],
    contributions: [
      { id: "c-old-1", goalId: "g-holiday", date: addMonths(today, -2), amount: 320_000, txnId: "t-legacy-1" },
      { id: "c-old-2", goalId: "g-wedding", date: addMonths(today, -1), amount: 370_000, txnId: "t-legacy-2" },
      { id: "c-1", goalId: "g-wedding", date: d(-8), amount: 50_000, txnId: "t-c1" },
      { id: "c-2", goalId: "g-rainy", date: d(-8), amount: 20_000, txnId: "t-c2" },
      { id: "c-old-3", goalId: "g-rainy", date: addMonths(today, -1), amount: 40_000, txnId: "t-legacy-3" },
      { id: "c-old-4", goalId: "g-card", date: addMonths(today, -1), amount: 150_000, txnId: "t-legacy-4" },
    ],
    wishes: [
      { id: "w-trip", name: "Weekend in Hatta", emoji: "⛰️", amount: 75_000, createdAt: d(-4) },
      { id: "w-shoes", name: "Running shoes", emoji: "👟", amount: 25_000, createdAt: d(-9) },
      { id: "w-phone", name: "New phone", emoji: "📱", amount: 120_000, createdAt: d(-12) },
    ],
    events: [
      { id: "e-car", title: "Renew car insurance", date: d(4), kind: "renewal", notes: "Compare two quotes first.", remind: false },
      { id: "e-visa", title: "Emirates ID renewal", date: d(41), kind: "renewal", notes: "Medical test booked separately.", remind: false },
      { id: "e-dentist", title: "Dentist check-up", date: d(9), kind: "appointment", notes: "Al Wasl clinic, 6pm", remind: false },
    ],
    owed: [
      {
        id: "o-refund", ...owed, status: "waiting", receivedTxnId: null,
        draft: defaultDraft(owed, formatAed(owed.amount), formatDate(owedDue, { year: true })),
      },
      {
        id: "o-deposit", from: "Old landlord", amount: 500_000, due: d(20), kind: "deposit", status: "followed_up", receivedTxnId: null,
        draft: defaultDraft({ from: "Old landlord", amount: 500_000, due: d(20), kind: "deposit" }, formatAed(500_000), formatDate(d(20), { year: true })),
      },
    ],
    members: [
      { id: "m-me", name: "You", email: "", isMe: true, income: 1_450_000, consent: "accepted" },
      { id: "m-sam", name: "Sam (housemate)", email: "sam@example.com", isMe: false, income: 1_100_000, consent: "accepted" },
    ],
    shared: [
      { id: "s-groc", name: "Shared groceries & cleaning", amount: 60_000, due: d(6), category: "groceries", split: "equal", custom: {}, paidTxnId: null },
      { id: "s-net", name: "Home internet", amount: 38_900, due: d(18), category: "utilities", split: "proportional", custom: {}, paidTxnId: null },
    ],
    consent: { reminders: false, householdSharing: true, voice: false, ai: false },
    budgets: { dining: 40_000, groceries: 120_000, transport: 50_000, shopping: 60_000 },
    advisor: { monthlyIncome: 1_450_000 },
    finDismissed: [],
  };
}
