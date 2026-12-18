import { assertFils, MoneyError, type Fils } from "./money";
import { addMonths, isISODate, type ISODate } from "./dates";
import { actualBalance, myShare } from "./finance";
import { CATEGORIES } from "./types";
import type {
  Budgets,
  Bill, Category, Consent, Goal, Id, Income, LifeEvent, Member, Owed, Plan, SharedCost, State,
  Transaction, Wish,
} from "./types";

/** A gentle, user-facing rule violation. The state is left untouched. */
export class DomainError extends Error {}

export type Action =
  | { type: "onboard"; plan: Plan; bills: Bill[]; mode: State["mode"] }
  | { type: "setPlan"; balance: Fils; protectedCash: Fils; payday: ISODate; adjustmentId: Id; today: ISODate }
  | { type: "addTxn"; txn: Transaction; wishId?: Id }
  | { type: "updateTxn"; txn: Transaction }
  | { type: "deleteTxn"; id: Id }
  | { type: "saveBill"; bill: Bill }
  | { type: "deleteBill"; id: Id }
  | { type: "payBill"; billId: Id; txnId: Id; nextBillId: Id; date: ISODate }
  | { type: "saveIncome"; income: Income }
  | { type: "deleteIncome"; id: Id }
  | { type: "receiveIncome"; id: Id; txnId: Id; date: ISODate }
  | { type: "saveGoal"; goal: Goal }
  | { type: "deleteGoal"; id: Id }
  | { type: "contribute"; goalId: Id; contributionId: Id; txnId: Id; amount: Fils; date: ISODate }
  | { type: "deleteContribution"; id: Id }
  | { type: "saveWish"; wish: Wish }
  | { type: "deleteWish"; id: Id }
  | { type: "saveEvent"; event: LifeEvent }
  | { type: "deleteEvent"; id: Id }
  | { type: "saveOwed"; owed: Owed }
  | { type: "deleteOwed"; id: Id }
  | { type: "receiveOwed"; id: Id; txnId: Id; date: ISODate }
  | { type: "saveMember"; member: Member }
  | { type: "deleteMember"; id: Id }
  | { type: "saveShared"; cost: SharedCost }
  | { type: "deleteShared"; id: Id }
  | { type: "payShare"; costId: Id; txnId: Id; date: ISODate }
  | { type: "setConsent"; consent: Partial<Consent> }
  | { type: "setTheme"; theme: number }
  | { type: "setBudgets"; budgets: Budgets; merge?: boolean }
  | { type: "setMonthlyIncome"; amount: Fils | null }
  | { type: "dismissNudge"; key: string }
  | { type: "batch"; actions: Action[] }
  | { type: "replace"; state: State };

function guard<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof MoneyError) throw new DomainError(e.message);
    throw e;
  }
}

function text(value: string, label: string, max = 80): string {
  const v = String(value ?? "").trim();
  if (!v) throw new DomainError(`Add a ${label.toLowerCase()} so you can recognise it later.`);
  if (v.length > max) throw new DomainError(`${label} can be up to ${max} characters.`);
  return v;
}

function date(value: string, label: string): ISODate {
  if (!isISODate(value)) throw new DomainError(`Choose a valid ${label.toLowerCase()}.`);
  return value;
}

function upsert<T extends { id: Id }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const copy = list.slice();
  copy[i] = item;
  return copy;
}

function find<T extends { id: Id }>(list: T[], id: Id, label: string): T {
  const item = list.find((x) => x.id === id);
  if (!item) throw new DomainError(`That ${label} no longer exists. It may have been removed.`);
  return item;
}

function txn(id: Id, d: ISODate, amount: Fils, kind: Transaction["kind"], category: Category, note: string, refId: Id | null): Transaction {
  return { id, date: d, amount, kind, category, note, refId };
}

function validateTxn(t: Transaction): Transaction {
  guard(() => assertFils(Math.abs(t.amount), "Amount"));
  return { ...t, note: text(t.note, "Description"), date: date(t.date, "Date") };
}

function validateBill(b: Bill): Bill {
  guard(() => assertFils(b.amount, "Bill amount"));
  if (b.repeat) {
    if (!Number.isInteger(b.repeat.everyMonths) || b.repeat.everyMonths < 1 || b.repeat.everyMonths > 12)
      throw new DomainError("Repeat every 1 to 12 months.");
    if (b.repeat.remaining !== null && (!Number.isInteger(b.repeat.remaining) || b.repeat.remaining < 1))
      throw new DomainError("Payments left must be at least 1.");
  }
  return { ...b, name: text(b.name, "Bill name"), due: date(b.due, "Due date") };
}

/**
 * Pure reducer. Every action either returns a new consistent state or throws a DomainError.
 * Multi-record changes (paying a bill, saving to a goal) happen in a single step so they are atomic.
 */
export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "replace":
      return action.state;

    case "batch": {
      // All or nothing: if any step fails, the error propagates and no step is kept.
      if (action.actions.some((a) => a.type === "batch" || a.type === "replace")) throw new DomainError("That change can't be combined.");
      return action.actions.reduce(reduce, state);
    }

    case "setBudgets": {
      const next: Budgets = action.merge ? { ...state.budgets } : {};
      for (const [k, v] of Object.entries(action.budgets)) {
        if (!CATEGORIES.some((c) => c.id === k)) throw new DomainError("Unknown category.");
        guard(() => assertFils(v as number, "Budget", false));
        if (v === 0) delete next[k as keyof Budgets];
        else next[k as keyof Budgets] = v as number;
      }
      return { ...state, budgets: next };
    }

    case "setMonthlyIncome":
      if (action.amount !== null) guard(() => assertFils(action.amount as number, "Monthly income"));
      return { ...state, advisor: { ...state.advisor, monthlyIncome: action.amount } };

    case "dismissNudge":
      if (state.finDismissed.includes(action.key)) return state;
      return { ...state, finDismissed: [...state.finDismissed.slice(-199), action.key] };

    case "onboard": {
      const p = action.plan;
      guard(() => assertFils(p.openingBalance, "Balance", false));
      guard(() => assertFils(p.protectedCash, "Protected cash", false));
      date(p.payday, "Next salary date");
      if (p.payday <= p.openingDate) throw new DomainError("Pick a salary date after today.");
      return {
        ...state,
        mode: action.mode,
        onboarded: true,
        plan: { ...p },
        bills: [...state.bills, ...action.bills.map(validateBill)],
      };
    }

    case "setPlan": {
      if (!state.plan) throw new DomainError("Set up your plan first.");
      guard(() => assertFils(action.balance, "Balance", false));
      guard(() => assertFils(action.protectedCash, "Protected cash", false));
      date(action.payday, "Next salary date");
      if (action.payday <= action.today)
        throw new DomainError("Your salary date needs to be after today. Pick your next payday.");
      const diff = action.balance - actualBalance(state);
      const transactions =
        diff === 0
          ? state.transactions
          : [...state.transactions, txn(action.adjustmentId, action.today, diff, "adjustment", "other", "Balance update", null)];
      return {
        ...state,
        transactions,
        plan: { ...state.plan, protectedCash: action.protectedCash, payday: action.payday },
      };
    }

    case "addTxn": {
      if (state.transactions.some((t) => t.id === action.txn.id)) return state; // idempotent
      const t = validateTxn(action.txn);
      return {
        ...state,
        transactions: [...state.transactions, t],
        wishes: action.wishId ? state.wishes.filter((w) => w.id !== action.wishId) : state.wishes,
      };
    }

    case "updateTxn": {
      const old = find(state.transactions, action.txn.id, "transaction");
      if (old.refId && old.kind !== "expense" && old.kind !== "income")
        throw new DomainError("This entry is linked to a payment. Edit it from where it was made.");
      return { ...state, transactions: upsert(state.transactions, validateTxn(action.txn)) };
    }

    case "deleteTxn": {
      const old = find(state.transactions, action.id, "transaction");
      if (old.kind === "bill" || old.kind === "goal" || old.kind === "household" || old.kind === "owed" || (old.kind === "income" && old.refId))
        throw new DomainError("This entry is linked to a payment. Use Undo straight after, or edit the linked item.");
      return { ...state, transactions: state.transactions.filter((t) => t.id !== action.id) };
    }

    case "saveBill": {
      const existing = state.bills.find((b) => b.id === action.bill.id);
      if (existing?.paidTxnId) throw new DomainError("This bill is already paid, so it can't be changed.");
      return { ...state, bills: upsert(state.bills, validateBill({ ...action.bill, paidTxnId: null })) };
    }

    case "deleteBill": {
      const bill = find(state.bills, action.id, "bill");
      if (bill.paidTxnId) throw new DomainError("Paid bills stay in your history. Remove the payment from the ledger instead.");
      return { ...state, bills: state.bills.filter((b) => b.id !== action.id) };
    }

    case "payBill": {
      const bill = find(state.bills, action.billId, "bill");
      if (bill.paidTxnId) throw new DomainError(`${bill.name} is already marked as paid. Nothing was deducted twice.`);
      if (state.transactions.some((t) => t.id === action.txnId)) throw new DomainError("This payment was already recorded.");
      date(action.date, "Payment date");
      const payment = txn(action.txnId, action.date, -bill.amount, "bill", bill.category, bill.name, bill.id);
      let bills = state.bills.map((b) => (b.id === bill.id ? { ...b, paidTxnId: action.txnId } : b));
      if (bill.repeat && (bill.repeat.remaining === null || bill.repeat.remaining > 1)) {
        const due = addMonths(bill.due, bill.repeat.everyMonths, bill.repeat.anchorDay);
        const exists = bills.some((b) => b.seriesId === bill.seriesId && b.due === due);
        if (!exists) {
          bills = [
            ...bills,
            {
              ...bill,
              id: action.nextBillId,
              due,
              paidTxnId: null,
              repeat: { ...bill.repeat, remaining: bill.repeat.remaining === null ? null : bill.repeat.remaining - 1 },
            },
          ];
        }
      }
      return { ...state, bills, transactions: [...state.transactions, payment] };
    }

    case "saveIncome": {
      const i = action.income;
      guard(() => assertFils(i.amount, "Income"));
      const existing = state.income.find((x) => x.id === i.id);
      if (existing?.receivedTxnId) throw new DomainError("This income is already received.");
      return {
        ...state,
        income: upsert(state.income, { ...i, name: text(i.name, "Income name"), expected: date(i.expected, "Expected date"), receivedTxnId: null }),
      };
    }

    case "deleteIncome": {
      const inc = find(state.income, action.id, "income");
      if (inc.receivedTxnId) throw new DomainError("Received income stays in your ledger.");
      return { ...state, income: state.income.filter((i) => i.id !== action.id) };
    }

    case "receiveIncome": {
      const inc = find(state.income, action.id, "income");
      if (inc.receivedTxnId) throw new DomainError(`${inc.name} was already received.`);
      return {
        ...state,
        income: state.income.map((i) => (i.id === inc.id ? { ...i, receivedTxnId: action.txnId } : i)),
        transactions: [...state.transactions, txn(action.txnId, date(action.date, "Date"), inc.amount, "income", "other", inc.name, inc.id)],
      };
    }

    case "saveGoal": {
      const g = action.goal;
      guard(() => assertFils(g.target, "Target"));
      if (g.targetDate !== null) date(g.targetDate, "Target date");
      if (g.monthly != null) guard(() => assertFils(g.monthly as number, "Monthly amount"));
      return { ...state, goals: upsert(state.goals, { ...g, name: text(g.name, "Goal name", 50), emoji: g.emoji || "✨" }) };
    }

    case "deleteGoal": {
      find(state.goals, action.id, "goal");
      const txnIds = new Set(state.contributions.filter((c) => c.goalId === action.id).map((c) => c.txnId));
      return {
        ...state,
        goals: state.goals.filter((g) => g.id !== action.id),
        contributions: state.contributions.filter((c) => c.goalId !== action.id),
        transactions: state.transactions.filter((t) => !txnIds.has(t.id)),
      };
    }

    case "contribute": {
      const goal = find(state.goals, action.goalId, "goal");
      guard(() => assertFils(action.amount, "Contribution"));
      if (state.contributions.some((c) => c.id === action.contributionId)) return state;
      const d = date(action.date, "Date");
      const isDebt = goal.type === "debt";
      return {
        ...state,
        contributions: [...state.contributions, { id: action.contributionId, goalId: goal.id, date: d, amount: action.amount, txnId: action.txnId }],
        transactions: [
          ...state.transactions,
          txn(action.txnId, d, -action.amount, "goal", "other", `${isDebt ? "Payment to" : "Saved to"} ${goal.name}`, goal.id),
        ],
      };
    }

    case "deleteContribution": {
      const c = find(state.contributions, action.id, "contribution");
      return {
        ...state,
        contributions: state.contributions.filter((x) => x.id !== c.id),
        transactions: state.transactions.filter((t) => t.id !== c.txnId),
      };
    }

    case "saveWish": {
      const w = action.wish;
      guard(() => assertFils(w.amount, "Price"));
      return { ...state, wishes: upsert(state.wishes, { ...w, name: text(w.name, "Wish name", 60), emoji: w.emoji || "🎁" }) };
    }

    case "deleteWish":
      return { ...state, wishes: state.wishes.filter((w) => w.id !== action.id) };

    case "saveEvent": {
      const e = action.event;
      if (e.remind && !state.consent.reminders)
        throw new DomainError("Turn on reminders in Settings first. We only remind you with your permission.");
      return {
        ...state,
        events: upsert(state.events, { ...e, title: text(e.title, "Title"), date: date(e.date, "Date"), notes: String(e.notes ?? "").slice(0, 500) }),
      };
    }

    case "deleteEvent":
      return { ...state, events: state.events.filter((e) => e.id !== action.id) };

    case "saveOwed": {
      const o = action.owed;
      guard(() => assertFils(o.amount, "Amount"));
      const existing = state.owed.find((x) => x.id === o.id);
      if (existing?.receivedTxnId) throw new DomainError("This money was already received.");
      if (o.status === "received") throw new DomainError("Use “Mark received” so the money reaches your balance.");
      return {
        ...state,
        owed: upsert(state.owed, { ...o, from: text(o.from, "Who owes you", 60), due: date(o.due, "Due date"), draft: String(o.draft ?? "").slice(0, 2000), receivedTxnId: null }),
      };
    }

    case "deleteOwed": {
      const o = find(state.owed, action.id, "entry");
      if (o.receivedTxnId) throw new DomainError("Received money stays in your ledger.");
      return { ...state, owed: state.owed.filter((x) => x.id !== action.id) };
    }

    case "receiveOwed": {
      const o = find(state.owed, action.id, "entry");
      if (o.receivedTxnId) throw new DomainError("Already marked as received.");
      return {
        ...state,
        owed: state.owed.map((x) => (x.id === o.id ? { ...x, status: "received", receivedTxnId: action.txnId } : x)),
        transactions: [...state.transactions, txn(action.txnId, date(action.date, "Date"), o.amount, "owed", "other", `${kindLabel(o.kind)} from ${o.from}`, o.id)],
      };
    }

    case "saveMember": {
      const m = action.member;
      if (!m.isMe && !state.consent.householdSharing)
        throw new DomainError("Turn on household sharing in Settings before inviting anyone.");
      if (m.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email)) throw new DomainError("That email doesn't look right.");
      guard(() => assertFils(m.income, "Income", false));
      const existing = state.members.find((x) => x.id === m.id);
      // Consent belongs to the invitee. Locally we only record what they told you.
      return {
        ...state,
        members: upsert(state.members, { ...m, name: text(m.name, "Name", 40), consent: m.isMe ? "accepted" : m.consent ?? existing?.consent ?? "pending" }),
      };
    }

    case "deleteMember": {
      const m = find(state.members, action.id, "member");
      if (m.isMe) throw new DomainError("You can't remove yourself from your own household.");
      return {
        ...state,
        members: state.members.filter((x) => x.id !== m.id),
        shared: state.shared.map((c) => {
          const custom = { ...c.custom };
          delete custom[m.id];
          return { ...c, custom };
        }),
      };
    }

    case "saveShared": {
      const c = action.cost;
      guard(() => assertFils(c.amount, "Amount"));
      if (c.split === "custom") {
        const total = Object.values(c.custom).reduce((a, b) => a + b, 0);
        if (total !== 10000) throw new DomainError(`Custom shares must add up to 100%. They add up to ${total / 100}%.`);
      }
      const existing = state.shared.find((x) => x.id === c.id);
      if (existing?.paidTxnId) throw new DomainError("Your share is already paid, so this cost can't be changed.");
      return { ...state, shared: upsert(state.shared, { ...c, name: text(c.name, "Cost name"), due: date(c.due, "Due date"), paidTxnId: null }) };
    }

    case "deleteShared": {
      const c = find(state.shared, action.id, "shared cost");
      if (c.paidTxnId) throw new DomainError("Your paid share stays in your ledger.");
      return { ...state, shared: state.shared.filter((x) => x.id !== action.id) };
    }

    case "payShare": {
      const c = find(state.shared, action.costId, "shared cost");
      if (c.paidTxnId) throw new DomainError(`Your share of ${c.name} is already paid. Nothing was deducted twice.`);
      const share = myShare(c, state.members);
      if (share <= 0) throw new DomainError("You have no share of this cost to pay.");
      return {
        ...state,
        shared: state.shared.map((x) => (x.id === c.id ? { ...x, paidTxnId: action.txnId } : x)),
        transactions: [...state.transactions, txn(action.txnId, date(action.date, "Date"), -share, "household", c.category, `${c.name} (your share)`, c.id)],
      };
    }

    case "setConsent": {
      const consent = { ...state.consent, ...action.consent };
      return {
        ...state,
        consent,
        // Withdrawing consent switches reminders off everywhere.
        events: consent.reminders ? state.events : state.events.map((e) => ({ ...e, remind: false })),
      };
    }

    case "setTheme":
      if (!Number.isInteger(action.theme) || action.theme < 0 || action.theme > 2) return state;
      return { ...state, theme: action.theme };
  }
}

export function kindLabel(kind: Owed["kind"]): string {
  return kind === "refund" ? "Refund" : kind === "deposit" ? "Deposit" : "Reimbursement";
}

export function defaultDraft(o: Pick<Owed, "from" | "amount" | "due" | "kind">, amountText: string, dueText: string): string {
  const what = o.kind === "deposit" ? "the return of my deposit" : o.kind === "refund" ? "my refund" : "the reimbursement";
  return `Hi ${o.from},\n\nI hope you're well. I'm following up on ${what} of ${amountText}, which was due on ${dueText}. Could you let me know when I can expect it?\n\nThank you,`;
}
