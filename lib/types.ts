import type { Fils } from "./money";
import type { ISODate } from "./dates";

export type Id = string;

export type Category =
  | "groceries"
  | "dining"
  | "transport"
  | "housing"
  | "utilities"
  | "shopping"
  | "health"
  | "family"
  | "fun"
  | "education"
  | "remittance"
  | "subscriptions"
  | "other";

export const CATEGORIES: { id: Category; label: string; emoji: string }[] = [
  { id: "groceries", label: "Groceries", emoji: "🛒" },
  { id: "dining", label: "Dining & coffee", emoji: "☕" },
  { id: "transport", label: "Transport & fuel", emoji: "🚕" },
  { id: "housing", label: "Housing", emoji: "🏠" },
  { id: "utilities", label: "Utilities & phone", emoji: "💡" },
  { id: "shopping", label: "Shopping", emoji: "🛍️" },
  { id: "health", label: "Health", emoji: "🩺" },
  { id: "family", label: "Family", emoji: "👨‍👩‍👧" },
  { id: "fun", label: "Fun & trips", emoji: "🎟️" },
  { id: "education", label: "Education", emoji: "📚" },
  { id: "remittance", label: "Sending home", emoji: "💸" },
  { id: "subscriptions", label: "Subscriptions", emoji: "📺" },
  { id: "other", label: "Other", emoji: "✳️" },
];

/** Every movement of actual cash. Amount is signed: negative = money out. */
export type TxnKind = "expense" | "income" | "bill" | "goal" | "household" | "adjustment" | "owed";

export interface Transaction {
  id: Id;
  date: ISODate;
  amount: Fils; // signed
  kind: TxnKind;
  category: Category;
  note: string;
  refId: Id | null; // bill / goal / shared cost / owed / income this came from
}

export interface Plan {
  openingBalance: Fils; // actual cash at onboarding
  openingDate: ISODate;
  protectedCash: Fils; // never spendable
  payday: ISODate; // next salary date
}

export type BillKind = "bill" | "rent_cheque" | "instalment";

export interface Repeat {
  everyMonths: number; // 1 monthly, 3 quarterly, etc.
  remaining: number | null; // occurrences left including this one; null = open-ended
  anchorDay: number; // keeps 31st-of-month series on the 31st where possible
}

export interface Bill {
  id: Id;
  seriesId: Id;
  name: string;
  amount: Fils;
  due: ISODate;
  category: Category;
  kind: BillKind;
  repeat: Repeat | null;
  paidTxnId: Id | null; // set atomically with the payment transaction
}

export interface Income {
  id: Id;
  name: string;
  amount: Fils;
  expected: ISODate;
  receivedTxnId: Id | null; // pending until received; never counted while pending
}

export type GoalType = "savings" | "emergency" | "wedding" | "debt";

export interface Goal {
  id: Id;
  name: string;
  emoji: string;
  type: GoalType;
  target: Fils;
  targetDate: ISODate | null;
  /** Planned contribution per payday, set by a Fin savings plan. */
  monthly?: Fils | null;
}

export interface Contribution {
  id: Id;
  goalId: Id;
  date: ISODate;
  amount: Fils; // positive; the matching ledger txn moves cash out exactly once
  txnId: Id;
}

export interface Wish {
  id: Id;
  name: string;
  emoji: string;
  amount: Fils;
  createdAt: ISODate;
}

export type LifeKind = "renewal" | "appointment" | "other";

export interface LifeEvent {
  id: Id;
  title: string;
  date: ISODate;
  kind: LifeKind;
  notes: string;
  remind: boolean; // only honoured when reminder consent is given
}

export type OwedKind = "refund" | "deposit" | "reimbursement";
export type OwedStatus = "waiting" | "followed_up" | "received";

export interface Owed {
  id: Id;
  from: string;
  amount: Fils;
  due: ISODate;
  kind: OwedKind;
  status: OwedStatus;
  draft: string;
  receivedTxnId: Id | null;
}

export type ConsentState = "pending" | "accepted" | "declined";

export interface Member {
  id: Id;
  name: string;
  email: string;
  isMe: boolean;
  income: Fils; // used only for proportional splits; never shared without consent
  consent: ConsentState;
}

export type SplitMode = "equal" | "proportional" | "custom";

export interface SharedCost {
  id: Id;
  name: string;
  amount: Fils;
  due: ISODate;
  category: Category;
  split: SplitMode;
  custom: Record<Id, number>; // basis points (10000 = 100%) per member
  paidTxnId: Id | null; // my share paid
}

export interface Consent {
  reminders: boolean;
  householdSharing: boolean;
  /** Listen for "Hi Fin" with the browser's speech recognition while the app is open. */
  voice: boolean;
  /** Send a summary of your plan to Claude for smarter answers (only if the server has a key). */
  ai: boolean;
}

/** Monthly spending limits per category, in fils. */
export type Budgets = Partial<Record<Category, Fils>>;

export interface Advisor {
  /** Your usual monthly take-home pay, if you've told Fin. */
  monthlyIncome: Fils | null;
}

export type Mode = "demo" | "local" | "cloud";

export interface State {
  schema: 1;
  mode: Mode;
  theme: number;
  onboarded: boolean;
  plan: Plan | null;
  transactions: Transaction[];
  bills: Bill[];
  income: Income[];
  goals: Goal[];
  contributions: Contribution[];
  wishes: Wish[];
  events: LifeEvent[];
  owed: Owed[];
  members: Member[];
  shared: SharedCost[];
  consent: Consent;
  budgets: Budgets;
  advisor: Advisor;
  /** Fin reminders you've dismissed, keyed so they don't come back. */
  finDismissed: string[];
}

export const GOAL_TYPES: { id: GoalType; label: string; emoji: string }[] = [
  { id: "savings", label: "Savings goal", emoji: "🌴" },
  { id: "emergency", label: "Emergency fund", emoji: "✨" },
  { id: "wedding", label: "Wedding", emoji: "💍" },
  { id: "debt", label: "Debt payoff", emoji: "🧾" },
];

export const THEMES: [name: string, ink: string, accent: string, canvas: string, tint: string][] = [
  ["Fig & peach", "#382340", "#ff866a", "#fbf6f0", "#ffe4d9"],
  ["Forest & mint", "#133e37", "#53bf98", "#f2f7ef", "#cef3e3"],
  ["Midnight & lilac", "#212855", "#aa91ff", "#f5f5fc", "#e5dfff"],
];
