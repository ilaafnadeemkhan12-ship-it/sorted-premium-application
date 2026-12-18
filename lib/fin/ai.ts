/**
 * Browser side of Fin's optional Claude mode. Sends the message and an *aggregated*
 * summary to /api/fin, then validates every returned intent with the same money and
 * date rules as the offline parser. Anything invalid is dropped. Returns null on any
 * failure so the caller falls back to offline understanding.
 */
import type { FinAIResponse } from "./ai-schema";
import type { Intent } from "./parse";
import { guessCategory } from "./parse";
import { MAX_FILS, type Fils } from "../money";
import { addMonths, isISODate, type ISODate } from "../dates";
import { summarize } from "../finance";
import { averages } from "./advisor";
import { CATEGORIES, type Category, type State } from "../types";

const CATS = new Set<string>(CATEGORIES.map((c) => c.id));

function toFils(aed: number | null): Fils | null {
  if (aed === null || !Number.isFinite(aed) || aed <= 0) return null;
  const f = Math.round(aed * 100);
  return f > 0 && f <= MAX_FILS ? f : null;
}

/** Aggregates only: totals, bill names and due dates, budgets, goal names. */
export function aiContext(state: State, today: ISODate) {
  const s = summarize(state, today);
  const avg = averages(state, today);
  const f = (n: number) => n / 100;
  return {
    available_aed: f(s.available),
    per_day_aed: f(s.perDay),
    days_to_payday: s.days,
    payday: state.plan?.payday ?? null,
    monthly_income_aed: f(avg.monthlyIncome),
    unpaid_bills: state.bills.filter((b) => !b.paidTxnId).slice(0, 20).map((b) => ({ name: b.name, amount_aed: f(b.amount), due: b.due })),
    budgets_aed: Object.fromEntries(Object.entries(state.budgets).map(([k, v]) => [k, f(v ?? 0)])),
    goals: state.goals.map((g) => g.name).slice(0, 10),
  };
}

export function intentsFromAI(res: FinAIResponse, today: ISODate): Intent[] {
  const out: Intent[] = [];
  for (const i of res.intents) {
    const amount = toFils(i.amount_aed);
    const note = (i.note ?? "").trim().slice(0, 60);
    const date: ISODate = isISODate(i.date) && i.date <= addMonths(today, 24) ? i.date : today;
    const category: Category = i.category && CATS.has(i.category) ? (i.category as Category) : guessCategory(note);
    switch (i.type) {
      case "expense":
        if (amount) out.push({ type: "expense", amount, note: note || "Expense", category, date: date > today ? today : date });
        break;
      case "income":
        if (amount) out.push({ type: "income", amount, note: note || "Money in", date: date > today ? today : date });
        break;
      case "bill":
        if (amount) out.push({ type: "bill", amount, note: note || "Bill", category, due: date, everyMonths: Math.max(0, Math.min(12, i.every_months ?? 0)) });
        break;
      case "pay_bill":
        out.push({ type: "pay_bill", query: (i.query ?? note).slice(0, 60), amount, date: date > today ? today : date });
        break;
      case "save_goal":
        if (amount && isISODate(i.by_date) && i.by_date > today) out.push({ type: "save_goal", amount, byDate: i.by_date, note });
        else out.push({ type: "unknown", text: "save-no-amount" });
        break;
      case "afford":
        if (amount) out.push({ type: "afford", amount, note });
        break;
      case "set_income":
        if (amount) out.push({ type: "set_income", amount });
        break;
      case "budget":
        if (amount && i.category && CATS.has(i.category)) out.push({ type: "budget", category: i.category as Category, amount });
        break;
      case "status":
      case "budget_review":
      case "nudges":
      case "help":
        out.push({ type: i.type });
        break;
      default:
        break;
    }
  }
  return out;
}

export async function aiAvailable(): Promise<boolean> {
  try {
    const r = await fetch("/api/fin", { cache: "no-store" });
    if (!r.ok) return false;
    return Boolean((await r.json()).enabled);
  } catch {
    return false;
  }
}

export async function askClaude(message: string, state: State, today: ISODate, signal?: AbortSignal): Promise<{ reply: string; intents: Intent[] } | null> {
  try {
    const r = await fetch("/api/fin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message, today, context: aiContext(state, today) }),
      signal,
    });
    if (!r.ok) return null;
    const data = (await r.json()) as FinAIResponse;
    if (!data || !Array.isArray(data.intents)) return null;
    return { reply: String(data.reply ?? ""), intents: intentsFromAI(data, today) };
  } catch {
    return null;
  }
}
