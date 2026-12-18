/**
 * Fin's conversation engine. Given text and the current state it returns a reply and
 * zero or more *proposals*. A proposal never changes anything by itself: the user must
 * press Confirm, and then all of its actions are applied together in one atomic batch.
 */
import type { Action } from "../reducer";
import { formatAed, type Fils } from "../money";
import { addDays, addMonths, daysBetween, formatDate, relativeDay, type ISODate } from "../dates";
import { goalProgress, myShare, previewPurchase, summarize } from "../finance";
import { newId } from "../demo";
import { CATEGORIES, type Bill, type Category, type State } from "../types";
import { parseIntent, type BankAlert, type Intent } from "./parse";
import { budgetStatus, planSavings, type SavingsPlan } from "./advisor";

export interface Proposal {
  id: string;
  kind: "expense" | "income" | "bill" | "pay" | "goal" | "budget" | "settings" | "contribute" | "receive" | "follow";
  title: string;
  lines: string[];
  actions: Action[];
  confirmLabel: string;
  success: string;
  warning?: string;
  /** Key of the reminder this answers, so it is dismissed once handled. */
  nudgeKey?: string;
}

export interface FinReply {
  text: string;
  proposals: Proposal[];
  suggestions?: string[];
}

const catLabel = (c: Category) => CATEGORIES.find((x) => x.id === c)?.label ?? c;
const catEmoji = (c: Category) => CATEGORIES.find((x) => x.id === c)?.emoji ?? "✳️";
const aed = (f: Fils) => formatAed(f, { exact: f % 100 !== 0 });

function words(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9& ]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !["bill", "the", "of", "and", "payment", "card", "purchase"].includes(w));
}

/** Best unpaid bill for a name and/or amount (e.g. an SMS from DEWA for AED 500). */
export function matchBill(state: State, query: string, amount: Fils | null): Bill | null {
  const q = new Set(words(query));
  let best: { b: Bill; score: number } | null = null;
  for (const b of state.bills) {
    if (b.paidTxnId) continue;
    const overlap = words(b.name).filter((w) => q.has(w) || [...q].some((x) => x.length > 3 && (w.startsWith(x) || x.startsWith(w)))).length;
    let score = overlap * 2;
    if (amount !== null && b.amount === amount) score += 3;
    if (amount !== null && b.amount !== amount && overlap === 0) score = 0;
    if (score > (best?.score ?? 0)) best = { b, score };
  }
  return best && best.score >= 2 ? best.b : null;
}

function possibleDuplicate(state: State, amount: Fils, date: ISODate, note: string): string | undefined {
  const w = new Set(words(note));
  const hit = state.transactions.find(
    (t) => Math.abs(t.amount) === amount && Math.abs(daysBetween(t.date, date)) <= 1 && (w.size === 0 || words(t.note).some((x) => w.has(x))),
  );
  return hit ? `Looks similar to “${hit.note}” on ${formatDate(hit.date)}. Confirm only if this is a separate payment.` : undefined;
}

function budgetLine(state: State, today: ISODate, category: Category, extra: Fils): string | null {
  const budget = state.budgets[category];
  if (!budget) return null;
  const spent = budgetStatus(state, today).find((l) => l.category === category)?.spent ?? 0;
  const after = spent + extra;
  return after > budget
    ? `${catEmoji(category)} ${catLabel(category)} would be ${aed(after - budget)} over its ${aed(budget)} monthly budget.`
    : `${catEmoji(category)} ${catLabel(category)}: ${aed(after)} of ${aed(budget)} this month.`;
}

export function expenseProposal(state: State, today: ISODate, amount: Fils, note: string, category: Category, date: ISODate): Proposal[] {
  const bill = matchBill(state, note, amount);
  if (bill && bill.amount === amount) return [payBillProposal(bill, date)];
  const sum = summarize(state, today);
  const after = sum.available - amount;
  const lines = [
    `${catEmoji(category)} ${catLabel(category)} · ${formatDate(date, { weekday: true })}`,
    after >= 0 ? `Leaves ${aed(after)} to spend · ${aed(previewPurchase(sum, amount).perDay)}/day` : `This takes you ${aed(-after)} past your plan before payday.`,
  ];
  const bl = budgetLine(state, today, category, amount);
  if (bl) lines.push(bl);
  const out: Proposal[] = [
    {
      id: newId(), kind: "expense", title: `Record ${aed(amount)} · ${note}`, lines,
      actions: [{ type: "addTxn", txn: { id: newId(), date, amount: -amount, kind: "expense", category, note, refId: null } }],
      confirmLabel: "Add expense", success: `Added ${aed(amount)} for ${note}.`, warning: possibleDuplicate(state, amount, date, note),
    },
  ];
  const isRecurring = category === "subscriptions" || /\b(subscription|membership|monthly)\b/i.test(note);
  const alreadyBill = state.bills.some((b) => !b.paidTxnId && words(b.name).some((w) => words(note).includes(w)));
  if (isRecurring && !alreadyBill) {
    const due = addMonths(date, 1);
    out.push({
      id: newId(), kind: "bill", title: `Make ${note} a monthly bill?`,
      lines: [`Next charge ${formatDate(due, { year: true })}. Fin will set it aside before payday and remind you.`],
      actions: [{ type: "saveBill", bill: { id: newId(), seriesId: newId(), name: note, amount, due, category, kind: "bill", repeat: { everyMonths: 1, remaining: null, anchorDay: Number(due.slice(8)) }, paidTxnId: null } }],
      confirmLabel: "Add monthly bill", success: `${note} is now a monthly bill. It's set aside automatically.`,
    });
  }
  return out;
}

function payBillProposal(bill: Bill, date: ISODate, nudgeKey?: string): Proposal {
  return {
    id: newId(), kind: "pay", title: `Mark ${bill.name} as paid`,
    lines: [`${aed(bill.amount)} · due ${formatDate(bill.due)}`, "Records the payment and clears the bill in one step, so it's only deducted once."],
    actions: [{ type: "payBill", billId: bill.id, txnId: newId(), nextBillId: newId(), date }],
    confirmLabel: "Mark paid", success: `${bill.name} paid. ${aed(bill.amount)} left your balance and the bill is cleared.`, nudgeKey,
  };
}

function incomeProposal(state: State, amount: Fils, note: string, date: ISODate): Proposal {
  // Only an exact amount counts as the expected payment; a partial credit is separate money in.
  const pending = state.income.find((i) => !i.receivedTxnId && i.amount === amount);
  if (pending) {
    return {
      id: newId(), kind: "receive", title: `${pending.name} arrived: ${aed(amount)}`,
      lines: ["Marks your expected income as received, so it's counted once."],
      actions: [{ type: "receiveIncome", id: pending.id, txnId: newId(), date }],
      confirmLabel: "Mark received", success: `${pending.name} received. ${aed(pending.amount)} added to your balance.`,
    };
  }
  const owed = state.owed.find((o) => !o.receivedTxnId && o.amount === amount);
  if (owed) {
    return {
      id: newId(), kind: "receive", title: `${owed.from} paid you back ${aed(amount)}?`,
      lines: ["Marks the money owed to you as received."],
      actions: [{ type: "receiveOwed", id: owed.id, txnId: newId(), date }],
      confirmLabel: "Mark received", success: `${aed(amount)} from ${owed.from} received.`,
    };
  }
  return {
    id: newId(), kind: "income", title: `Add ${aed(amount)} money in · ${note}`, lines: [formatDate(date, { weekday: true })],
    actions: [{ type: "addTxn", txn: { id: newId(), date, amount, kind: "income", category: "other", note, refId: null } }],
    confirmLabel: "Add money in", success: `Added ${aed(amount)} to your balance.`, warning: possibleDuplicate(state, amount, date, note),
  };
}

function alertProposals(state: State, today: ISODate, alerts: BankAlert[]): Proposal[] {
  return alerts.flatMap((a) =>
    a.direction === "in" ? [incomeProposal(state, a.amount, a.merchant, a.date)] : expenseProposal(state, today, a.amount, a.merchant, a.category, a.date).slice(0, 1),
  );
}

export function describePlan(p: SavingsPlan): string {
  const when = formatDate(p.byDate, { year: true });
  if (p.needsIncome) return `To plan AED ${(p.target / 100).toLocaleString("en-US")} by ${when}, I need your usual monthly take-home pay. Tell me, for example: “My salary is 14,500”.`;
  if (p.paydays.length === 0) return `There's no payday before ${when}, so this would have to come from what you have now. Try a later date, like “in 3 months”.`;
  const head = `To save ${aed(p.target)} by ${when} you need ${aed(p.perPayday)} from each of your next ${p.paydays.length} ${p.paydays.length === 1 ? "payday" : "paydays"} (${p.paydays.map((d) => formatDate(d)).join(", ")}).`;
  const basis = `Your average income is ${aed(p.avg.monthlyIncome)}/month${p.avg.incomeSource === "expected" ? " (from your expected salary)" : p.avg.incomeSource === "history" ? " (from your history)" : ""}. Bills and essentials take about ${aed(p.essentials)}, and flexible spending about ${aed(p.flexible)}.`;
  if (!p.feasible) {
    const later = p.realisticDate ? ` At your current pace you could reach the full amount by ${formatDate(p.realisticDate, { year: true })}.` : "";
    return `${head} ${basis} Even after trimming flexible spending, that's more than your plan can free up: about ${aed(p.achievable)} by then is realistic.${later}`;
  }
  if (p.cuts.length === 0) return `${head} ${basis} Good news: that fits without cutting anything, leaving about ${aed(Math.max(0, p.surplus - p.perPayday))} a month of slack. Your budgets stay as they are.`;
  return `${head} ${basis} That leaves ${aed(Math.max(0, p.surplus))} spare, so I've squeezed flexible spending to close the gap. Essentials and bills stay untouched.`;
}

function planProposals(state: State, p: SavingsPlan, label: string): Proposal[] {
  if (p.needsIncome || p.paydays.length === 0) return [];
  const target = p.feasible ? p.target : Math.max(p.achievable, 100);
  const goalId = newId();
  const lines = [
    `🎯 Goal: ${aed(target)} by ${formatDate(p.byDate, { year: true })} · ${aed(Math.ceil(target / p.paydays.length))} each payday`,
    ...p.cuts.map((c) => `${catEmoji(c.category)} ${catLabel(c.category)}: ${aed(c.from)} → ${aed(p.budgets[c.category] ?? c.to)} a month`),
  ];
  const added = (Object.entries(p.budgets) as [Category, Fils][]).filter(([c]) => !p.cuts.some((x) => x.category === c));
  if (added.length) lines.push(`New budgets at your average: ${added.map(([c, v]) => `${catLabel(c)} ${aed(v)}`).join(", ")}`);
  const name = label ? label.charAt(0).toUpperCase() + label.slice(1) : `Save ${aed(target)}`;
  return [
    {
      id: newId(), kind: "goal", title: p.feasible ? "Your balanced plan" : "A realistic version of your plan", lines,
      actions: [
        { type: "saveGoal", goal: { id: goalId, name: name.slice(0, 50), emoji: "🎯", type: "savings", target, targetDate: p.byDate, monthly: Math.ceil(target / p.paydays.length) } },
        ...(Object.keys(p.budgets).length ? [{ type: "setBudgets", budgets: p.budgets, merge: true } as Action] : []),
      ],
      confirmLabel: "Start this plan",
      success: `Plan started. On each payday I'll ask to move ${aed(Math.ceil(target / p.paydays.length))} into ${name}.`,
      warning: p.feasible ? undefined : `The full ${aed(p.target)} doesn't fit by ${formatDate(p.byDate)}. This version saves what's realistic.`,
    },
  ];
}

function statusText(state: State, today: ISODate): string {
  const s = summarize(state, today);
  if (!s.hasPlan) return "You haven't set up a plan yet. Start from the welcome screen and I'll take it from there.";
  if (s.expired) return "Your payday has passed. Set your next salary date in Edit plan and I'll recalculate.";
  const parts = [
    s.available >= 0
      ? `You have ${aed(s.available)} to spend until payday on ${formatDate(s.payday!)}: ${aed(s.perDay)} a day for ${s.days} days.`
      : `You're ${aed(s.shortfall)} short before payday on ${formatDate(s.payday!)}.`,
    `That's after ${aed(s.bills)} of bills, ${aed(s.household)} household share and ${aed(s.protectedCash)} protected.`,
  ];
  const over = budgetStatus(state, today).filter((l) => l.budget && l.spent > l.budget);
  if (over.length) parts.push(`Over budget: ${over.map((l) => `${catLabel(l.category)} (${aed(l.spent - (l.budget ?? 0))} over)`).join(", ")}.`);
  return parts.join(" ");
}

function reviewText(state: State, today: ISODate): { text: string; proposal: Proposal | null } {
  const lines = budgetStatus(state, today);
  if (lines.length === 0) return { text: "There's no spending logged this month yet. Add a few expenses, or paste your bank SMS alerts, and I'll review them.", proposal: null };
  const top = lines.filter((l) => l.spent > 0).slice(0, 4).map((l) => `${catLabel(l.category)} ${aed(l.spent)}${l.budget ? ` of ${aed(l.budget)}` : ""}`);
  const unbudgeted = lines.filter((l) => !l.budget && l.average > 0 && !["housing", "utilities"].includes(l.category));
  const text = `This month so far: ${top.join(", ")}.${unbudgeted.length ? ` ${unbudgeted.length} ${unbudgeted.length === 1 ? "category has" : "categories have"} no budget yet.` : " Everything has a budget."}`;
  if (!unbudgeted.length) return { text, proposal: null };
  const budgets = Object.fromEntries(unbudgeted.map((l) => [l.category, Math.ceil(Math.max(l.average, l.spent) / 1000) * 1000]));
  return {
    text,
    proposal: {
      id: newId(), kind: "budget", title: "Set budgets from your average spending",
      lines: unbudgeted.map((l) => `${catEmoji(l.category)} ${catLabel(l.category)}: ${aed(budgets[l.category])} a month`),
      actions: [{ type: "setBudgets", budgets, merge: true }], confirmLabel: "Set budgets", success: "Budgets set. I'll tell you when a category gets close.",
    },
  };
}

/* ───────────── Reminders Fin raises on its own ───────────── */

export interface Nudge {
  key: string;
  text: string;
  proposal: Proposal | null;
}

export function nudges(state: State, today: ISODate): Nudge[] {
  const out: Nudge[] = [];
  const skip = new Set(state.finDismissed);
  for (const b of state.bills) {
    if (b.paidTxnId || b.due > addDays(today, 2)) continue;
    const key = `bill:${b.id}`;
    if (skip.has(key)) continue;
    out.push({ key, text: `${b.name} (${aed(b.amount)}) ${b.due < today ? `was due ${relativeDay(today, b.due)}` : `is due ${relativeDay(today, b.due)}`}. Already paid?`, proposal: payBillProposal(b, today, key) });
  }
  for (const i of state.income) {
    if (i.receivedTxnId || i.expected > today) continue;
    const key = `income:${i.id}`;
    if (skip.has(key)) continue;
    out.push({
      key, text: `Did your ${i.name} (${aed(i.amount)}) arrive?`,
      proposal: { id: newId(), kind: "receive", title: `${i.name} received`, lines: ["Counted only once you confirm."], actions: [{ type: "receiveIncome", id: i.id, txnId: newId(), date: today }], confirmLabel: "Yes, it arrived", success: `${i.name} added to your balance. Remember to set your next payday.`, nudgeKey: key },
    });
  }
  for (const c of state.shared) {
    if (c.paidTxnId || c.due > addDays(today, 2)) continue;
    const key = `share:${c.id}`;
    if (skip.has(key)) continue;
    const share = myShare(c, state.members);
    out.push({
      key, text: `Your ${aed(share)} share of ${c.name} is due ${relativeDay(today, c.due)}.`,
      proposal: { id: newId(), kind: "pay", title: `Pay your share of ${c.name}`, lines: [aed(share)], actions: [{ type: "payShare", costId: c.id, txnId: newId(), date: today }], confirmLabel: "Mark my share paid", success: `Your share of ${c.name} is paid.`, nudgeKey: key },
    });
  }
  for (const o of state.owed) {
    if (o.receivedTxnId || o.due >= today) continue;
    const key = `owed:${o.id}:${o.status}`;
    if (skip.has(key)) continue;
    out.push({
      key, text: `${o.from} still owes you ${aed(o.amount)} (due ${formatDate(o.due)}). Has it arrived?`,
      proposal: { id: newId(), kind: "receive", title: `${o.from} paid you back`, lines: [aed(o.amount)], actions: [{ type: "receiveOwed", id: o.id, txnId: newId(), date: today }], confirmLabel: "Yes, received", success: `${aed(o.amount)} from ${o.from} added to your balance.`, nudgeKey: key },
    });
  }
  const month = today.slice(0, 7);
  for (const g of state.goals) {
    if (!g.monthly) continue;
    const p = goalProgress(g, state);
    if (p.left === 0) continue;
    const thisMonth = state.contributions.filter((c) => c.goalId === g.id && c.date.slice(0, 7) === month).reduce((s, c) => s + c.amount, 0);
    const due = Math.min(p.left, g.monthly - thisMonth);
    const payday = state.plan?.payday;
    const nearPayday = payday ? daysBetween(today, payday) <= 2 || daysBetween(addMonths(payday, -1), today) <= 3 : true;
    if (due <= 0 || !nearPayday) continue;
    const key = `goal:${g.id}:${month}`;
    if (skip.has(key)) continue;
    out.push({
      key, text: `It's payday time. Move ${aed(due)} into ${g.emoji} ${g.name}?`,
      proposal: { id: newId(), kind: "contribute", title: `Save ${aed(due)} to ${g.name}`, lines: ["Moves money out of spendable cash once."], actions: [{ type: "contribute", goalId: g.id, contributionId: newId(), txnId: newId(), amount: due, date: today }], confirmLabel: "Move it", success: `${aed(due)} saved to ${g.name}. Nicely done.`, nudgeKey: key },
    });
  }
  // Subscriptions or regular payments that look monthly but aren't bills yet.
  const groups = new Map<string, { note: string; amount: Fils; dates: ISODate[]; category: Category }>();
  for (const t of state.transactions) {
    if (t.kind !== "expense") continue;
    const k = `${t.note.toLowerCase().trim()}|${-t.amount}`;
    const g = groups.get(k) ?? { note: t.note, amount: -t.amount, dates: [], category: t.category };
    g.dates.push(t.date);
    groups.set(k, g);
  }
  for (const g of groups.values()) {
    if (g.dates.length < 2) continue;
    const ds = g.dates.sort();
    const gap = daysBetween(ds[ds.length - 2], ds[ds.length - 1]);
    if (gap < 26 || gap > 35) continue;
    if (state.bills.some((b) => b.name.toLowerCase() === g.note.toLowerCase())) continue;
    const key = `recurring:${g.note.toLowerCase()}`;
    if (skip.has(key)) continue;
    const due = addMonths(ds[ds.length - 1], 1);
    out.push({
      key, text: `${g.note} (${aed(g.amount)}) looks like it repeats every month. Track it as a bill?`,
      proposal: { id: newId(), kind: "bill", title: `Add ${g.note} as a monthly bill`, lines: [`Next on ${formatDate(due)}`], actions: [{ type: "saveBill", bill: { id: newId(), seriesId: newId(), name: g.note, amount: g.amount, due, category: g.category, kind: "bill", repeat: { everyMonths: 1, remaining: null, anchorDay: Number(due.slice(8)) }, paidTxnId: null } }], confirmLabel: "Add monthly bill", success: `${g.note} will be set aside each month.`, nudgeKey: key },
    });
  }
  for (const l of budgetStatus(state, today)) {
    if (!l.budget || l.spent < l.budget * 0.9) continue;
    const key = `budget:${l.category}:${month}:${l.spent > l.budget ? "over" : "near"}`;
    if (skip.has(key)) continue;
    out.push({ key, text: l.spent > l.budget ? `${catLabel(l.category)} is ${aed(l.spent - l.budget)} over its ${aed(l.budget)} budget this month.` : `${catLabel(l.category)} has used ${Math.floor((l.spent * 100) / l.budget)}% of its ${aed(l.budget)} budget.`, proposal: null });
  }
  return out;
}

export const HELP_SUGGESTIONS = [
  "Hi Fin, add 100 aed paid for netflix subscription",
  "Hi Fin, I want to save 10,000 by Feb",
  "How am I doing?",
  "Review my spending",
  "What's due?",
];

/** Answer one message. `intents` lets an AI model supply already-structured intents. */
export function respond(state: State, today: ISODate, input: string, intents?: Intent[]): FinReply {
  const list = intents ?? [parseIntent(input, today)];
  const texts: string[] = [];
  const proposals: Proposal[] = [];
  let suggestions: string[] | undefined;
  for (const intent of list) {
    const r = handle(state, today, intent);
    if (r.text) texts.push(r.text);
    proposals.push(...r.proposals);
    suggestions ??= r.suggestions;
  }
  return { text: texts.join("\n\n"), proposals, suggestions };
}

function handle(state: State, today: ISODate, intent: Intent): FinReply {
  switch (intent.type) {
    case "help":
      return {
        text: "Hi, I'm Fin. Tell me what you spent or received, paste a bank SMS, or ask me to plan a savings goal. I always show you what I'll change and wait for your OK.",
        proposals: [], suggestions: HELP_SUGGESTIONS,
      };
    case "expense": {
      const ps = expenseProposal(state, today, intent.amount, intent.note, intent.category, intent.date);
      return { text: ps[0].kind === "pay" ? `That matches your unpaid ${ps[0].title.replace("Mark ", "").replace(" as paid", "")} bill. I'll clear the bill instead of adding a separate expense, so it isn't counted twice.` : "Here's what I'll record. Check it and confirm.", proposals: ps };
    }
    case "income":
      return { text: "Got it. Confirm and I'll add it to your balance.", proposals: [incomeProposal(state, intent.amount, intent.note, intent.date)] };
    case "bill":
      return {
        text: `I'll set this aside${intent.everyMonths ? ` every ${intent.everyMonths === 1 ? "month" : `${intent.everyMonths} months`}` : ""} so it's ready before it's due.`,
        proposals: [{
          id: newId(), kind: "bill", title: `${intent.note}: ${aed(intent.amount)} due ${formatDate(intent.due, { year: true })}`,
          lines: [`${catEmoji(intent.category)} ${catLabel(intent.category)}${intent.everyMonths ? ` · repeats every ${intent.everyMonths === 1 ? "month" : `${intent.everyMonths} months`}` : ""}`],
          actions: [{ type: "saveBill", bill: { id: newId(), seriesId: newId(), name: intent.note, amount: intent.amount, due: intent.due, category: intent.category, kind: "bill", repeat: intent.everyMonths ? { everyMonths: intent.everyMonths, remaining: null, anchorDay: Number(intent.due.slice(8)) } : null, paidTxnId: null } }],
          confirmLabel: "Add bill", success: `${intent.note} added. It's set aside until you mark it paid.`,
        }],
      };
    case "pay_bill": {
      const bill = matchBill(state, intent.query, intent.amount);
      if (!bill) return { text: `I couldn't find an unpaid bill matching “${intent.query || "that"}”. Open Money to see your bills, or tell me the amount and I'll record it as an expense.`, proposals: [] };
      return { text: "Found it.", proposals: [payBillProposal(bill, intent.date)] };
    }
    case "alerts": {
      const ps = alertProposals(state, today, intent.alerts);
      return { text: `I read ${intent.alerts.length} ${intent.alerts.length === 1 ? "transaction" : "transactions"} from what you pasted. Nothing is saved until you confirm each one.`, proposals: ps };
    }
    case "save_goal": {
      const p = planSavings(state, today, intent.amount, intent.byDate);
      return { text: describePlan(p), proposals: planProposals(state, p, intent.note), suggestions: p.needsIncome ? ["My salary is 14,500"] : undefined };
    }
    case "afford": {
      const s = summarize(state, today);
      const p = previewPurchase(s, intent.amount);
      const text = p.expired ? "Your payday has passed, so set your next one first." : p.affordable
        ? `Yes. ${intent.note ? `${intent.note} for ` : ""}${aed(intent.amount)} leaves ${aed(p.remaining)}, which is ${aed(p.perDay)} a day for ${s.days} days.`
        : `Not comfortably. It would leave you ${aed(p.shortfall)} short before payday. You could save it as a wish, or plan for it after payday.`;
      return { text, proposals: [], suggestions: p.affordable ? [`Add ${intent.amount / 100} aed for ${intent.note || "it"}`] : [`Save ${intent.amount / 100} by ${formatDate(addMonths(today, 2)).split(" ")[1]}`] };
    }
    case "set_income":
      return {
        text: `I'll use ${aed(intent.amount)} as your monthly take-home pay when I plan. I never count it as money in until it arrives.`,
        proposals: [{ id: newId(), kind: "settings", title: `Monthly income: ${aed(intent.amount)}`, lines: ["Used for savings plans only."], actions: [{ type: "setMonthlyIncome", amount: intent.amount }], confirmLabel: "Save", success: "Monthly income saved." }],
      };
    case "budget":
      return {
        text: `I'll cap ${catLabel(intent.category)} at ${aed(intent.amount)} a month and warn you when it gets close.`,
        proposals: [{ id: newId(), kind: "budget", title: `${catEmoji(intent.category)} ${catLabel(intent.category)} budget: ${aed(intent.amount)} a month`, lines: [], actions: [{ type: "setBudgets", budgets: { [intent.category]: intent.amount }, merge: true }], confirmLabel: "Set budget", success: "Budget set." }],
      };
    case "status":
      return { text: statusText(state, today), proposals: [] };
    case "budget_review": {
      const r = reviewText(state, today);
      return { text: r.text, proposals: r.proposal ? [r.proposal] : [], suggestions: ["I want to save 5,000 in 3 months"] };
    }
    case "nudges": {
      const ns = nudges(state, today);
      return ns.length === 0
        ? { text: "Nothing needs your attention right now. 🌤️", proposals: [] }
        : { text: ns.map((n) => `• ${n.text}`).join("\n"), proposals: ns.flatMap((n) => (n.proposal ? [n.proposal] : [])) };
    }
    case "unknown":
      return intent.text === "save-no-amount"
        ? { text: "How much would you like to save, and by when? For example: “Save 10,000 by Feb”.", proposals: [], suggestions: ["Save 10,000 by Feb", "Save 3,000 in 2 months"] }
        : { text: "I didn't quite catch that. Try “add 45 aed for lunch”, “I paid DEWA”, “save 10,000 by Feb”, or paste a bank SMS.", proposals: [], suggestions: HELP_SUGGESTIONS };
  }
}
