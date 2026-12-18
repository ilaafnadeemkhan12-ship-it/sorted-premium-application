/**
 * Optional Supabase sync. Only active when NEXT_PUBLIC_SUPABASE_URL and
 * NEXT_PUBLIC_SUPABASE_ANON_KEY are set (both are public by design; never put the
 * service-role key in the browser). The app always works locally without it.
 *
 * Strategy: the local reducer stays the source of truth for the UI. After each action we
 * diff the previous and next state and write only what changed. Multi-record actions
 * (paying a bill, receiving income, saving to a goal, paying a household share) go
 * through Postgres functions so they are atomic on the server too.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Action } from "./reducer";
import type { State } from "./types";
import { emptyState } from "./demo";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

let client: SupabaseClient | null = null;
let householdId: string | null = null;

function sb(): SupabaseClient {
  if (!URL || !KEY) throw new Error("Cloud sync isn't configured on this deployment.");
  client ??= createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

type Row = Record<string, unknown>;
type Collection = "transactions" | "bills" | "income" | "goals" | "contributions" | "wishes" | "events" | "owed";

interface Mapping<T> {
  table: string;
  to(item: T, uid: string): Row;
  from(row: Row): T;
}

const n = (v: unknown) => Number(v);
const s = (v: unknown) => (v == null ? "" : String(v));

/* eslint-disable @typescript-eslint/no-explicit-any */
const MAP: Record<Collection, Mapping<any>> = {
  transactions: {
    table: "transactions",
    to: (t, uid) => ({ user_id: uid, id: t.id, date: t.date, amount: t.amount, kind: t.kind, category: t.category, note: t.note, ref_id: t.refId }),
    from: (r) => ({ id: s(r.id), date: s(r.date), amount: n(r.amount), kind: r.kind, category: r.category, note: s(r.note), refId: (r.ref_id as string) ?? null }),
  },
  bills: {
    table: "bills",
    to: (b, uid) => ({
      user_id: uid, id: b.id, series_id: b.seriesId, name: b.name, amount: b.amount, due: b.due, category: b.category, kind: b.kind,
      repeat_every_months: b.repeat?.everyMonths ?? null, repeat_remaining: b.repeat?.remaining ?? null, repeat_anchor_day: b.repeat?.anchorDay ?? null,
      paid_txn_id: b.paidTxnId,
    }),
    from: (r) => ({
      id: s(r.id), seriesId: s(r.series_id), name: s(r.name), amount: n(r.amount), due: s(r.due), category: r.category, kind: r.kind,
      repeat: r.repeat_every_months ? { everyMonths: n(r.repeat_every_months), remaining: r.repeat_remaining == null ? null : n(r.repeat_remaining), anchorDay: n(r.repeat_anchor_day ?? s(r.due).slice(8)) } : null,
      paidTxnId: (r.paid_txn_id as string) ?? null,
    }),
  },
  income: {
    table: "income",
    to: (i, uid) => ({ user_id: uid, id: i.id, name: i.name, amount: i.amount, expected: i.expected, received_txn_id: i.receivedTxnId }),
    from: (r) => ({ id: s(r.id), name: s(r.name), amount: n(r.amount), expected: s(r.expected), receivedTxnId: (r.received_txn_id as string) ?? null }),
  },
  goals: {
    table: "goals",
    to: (g, uid) => ({ user_id: uid, id: g.id, name: g.name, emoji: g.emoji, type: g.type, target: g.target, target_date: g.targetDate, monthly: g.monthly ?? null }),
    from: (r) => ({ id: s(r.id), name: s(r.name), emoji: s(r.emoji), type: r.type, target: n(r.target), targetDate: (r.target_date as string) ?? null, monthly: r.monthly == null ? null : n(r.monthly) }),
  },
  contributions: {
    table: "contributions",
    to: (c, uid) => ({ user_id: uid, id: c.id, goal_id: c.goalId, date: c.date, amount: c.amount, txn_id: c.txnId }),
    from: (r) => ({ id: s(r.id), goalId: s(r.goal_id), date: s(r.date), amount: n(r.amount), txnId: s(r.txn_id) }),
  },
  wishes: {
    table: "wishes",
    to: (w, uid) => ({ user_id: uid, id: w.id, name: w.name, emoji: w.emoji, amount: w.amount, created_at: w.createdAt }),
    from: (r) => ({ id: s(r.id), name: s(r.name), emoji: s(r.emoji), amount: n(r.amount), createdAt: s(r.created_at) }),
  },
  events: {
    table: "life_events",
    to: (e, uid) => ({ user_id: uid, id: e.id, title: e.title, date: e.date, kind: e.kind, notes: e.notes, remind: e.remind }),
    from: (r) => ({ id: s(r.id), title: s(r.title), date: s(r.date), kind: r.kind, notes: s(r.notes), remind: Boolean(r.remind) }),
  },
  owed: {
    table: "money_owed",
    to: (o, uid) => ({ user_id: uid, id: o.id, from: o.from, amount: o.amount, due: o.due, kind: o.kind, status: o.status, draft: o.draft, received_txn_id: o.receivedTxnId }),
    from: (r) => ({ id: s(r.id), from: s(r.from), amount: n(r.amount), due: s(r.due), kind: r.kind, status: r.status, draft: s(r.draft), receivedTxnId: (r.received_txn_id as string) ?? null }),
  },
};
/* eslint-enable @typescript-eslint/no-explicit-any */

// Parents before children for upserts; reversed for deletes.
const ORDER: Collection[] = ["goals", "bills", "income", "wishes", "events", "owed", "transactions", "contributions"];

async function uid(): Promise<string> {
  const { data } = await sb().auth.getUser();
  if (!data.user) throw new Error("Please sign in again.");
  return data.user.id;
}

function check<T>(res: { error: { message: string } | null; data?: unknown }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

function rpcFor(action: Action, next: State): { fn: string; args: Row; touched: Partial<Record<Collection, string[]>> } | null {
  switch (action.type) {
    case "payBill": {
      const nextBill = next.bills.find((b) => b.id === action.nextBillId);
      return {
        fn: "pay_bill",
        args: { p_bill_id: action.billId, p_txn_id: action.txnId, p_next_bill_id: action.nextBillId, p_date: action.date },
        touched: { bills: [action.billId, ...(nextBill ? [nextBill.id] : [])], transactions: [action.txnId] },
      };
    }
    case "receiveIncome":
      return { fn: "receive_income", args: { p_income_id: action.id, p_txn_id: action.txnId, p_date: action.date }, touched: { income: [action.id], transactions: [action.txnId] } };
    case "receiveOwed":
      return { fn: "receive_owed", args: { p_owed_id: action.id, p_txn_id: action.txnId, p_date: action.date }, touched: { owed: [action.id], transactions: [action.txnId] } };
    case "contribute":
      return {
        fn: "contribute",
        args: { p_goal_id: action.goalId, p_contribution_id: action.contributionId, p_txn_id: action.txnId, p_amount: action.amount, p_date: action.date },
        touched: { contributions: [action.contributionId], transactions: [action.txnId] },
      };
    default:
      return null;
  }
}

async function syncHousehold(prev: State, next: State, action: Action, user: string) {
  const db = sb();
  const me = next.members.find((m) => m.isMe);
  if (!householdId && next.members.length > 0 && me) {
    householdId = check<string>(await db.rpc("create_household", { p_name: "Home", p_member_id: me.id, p_display_name: me.name, p_income: me.income }));
  }
  if (!householdId) return;
  const hid = householdId;
  if (action.type === "payShare") {
    const cost = next.shared.find((c) => c.id === action.costId);
    const txn = next.transactions.find((t) => t.id === action.txnId);
    if (cost && txn) {
      check(await db.rpc("pay_shared_share", { p_household_id: hid, p_cost_id: cost.id, p_txn_id: txn.id, p_amount: -txn.amount, p_date: txn.date }));
    }
  }
  for (const m of next.members) {
    const old = prev.members.find((x) => x.id === m.id);
    if (old && JSON.stringify(old) === JSON.stringify(m)) continue;
    if (!old && !m.isMe) {
      check(await db.from("household_members").insert({ household_id: hid, id: m.id, email: m.email, name: m.name, income: 0 }));
    } else {
      // Consent fields are never written from here; only the invitee can change them.
      check(await db.from("household_members").update({ name: m.name, email: m.email, ...(m.isMe ? { income: m.income } : {}) }).eq("household_id", hid).eq("id", m.id));
    }
  }
  for (const m of prev.members) if (!next.members.some((x) => x.id === m.id)) check(await db.from("household_members").delete().eq("household_id", hid).eq("id", m.id));
  for (const c of next.shared) {
    const old = prev.shared.find((x) => x.id === c.id);
    const cRest: Partial<typeof c> = { ...c };
    delete cRest.paidTxnId;
    const oldRest = old ? { ...old, paidTxnId: undefined } : null;
    if (oldRest) delete oldRest.paidTxnId;
    if (oldRest && JSON.stringify(oldRest) === JSON.stringify(cRest)) continue;
    check(await db.from("shared_costs").upsert({ household_id: hid, id: c.id, name: c.name, amount: c.amount, due: c.due, category: c.category, split: c.split, custom: c.custom }, { onConflict: "household_id,id" }));
  }
  for (const c of prev.shared) if (!next.shared.some((x) => x.id === c.id)) check(await db.from("shared_costs").delete().eq("household_id", hid).eq("id", c.id));
  void user;
}

export const cloud = {
  configured: Boolean(URL && KEY),

  async signIn(email: string) {
    check(await sb().auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}/settings` } }));
  },

  async signOut() {
    householdId = null;
    check(await sb().auth.signOut());
  },

  async email(): Promise<string | null> {
    if (!this.configured) return null;
    const { data } = await sb().auth.getSession();
    return data.session?.user.email ?? null;
  },

  /** Load the signed-in user's data, or null if they have never synced. */
  async load(theme: number): Promise<State | null> {
    const db = sb();
    const user = await uid();
    const profile = check<Row | null>(await db.from("profiles").select("*").eq("user_id", user).maybeSingle());
    if (!profile) return null;
    const plan = check<Row | null>(await db.from("plans").select("*").eq("user_id", user).maybeSingle());
    const state: State = {
      ...emptyState(theme),
      mode: "cloud",
      theme: n(profile.theme ?? theme),
      onboarded: Boolean(profile.onboarded),
      consent: {
        reminders: Boolean(profile.consent_reminders), householdSharing: Boolean(profile.consent_household),
        voice: Boolean(profile.consent_voice), ai: Boolean(profile.consent_ai),
      },
      advisor: { monthlyIncome: profile.monthly_income == null ? null : n(profile.monthly_income) },
      finDismissed: Array.isArray(profile.fin_dismissed) ? (profile.fin_dismissed as string[]) : [],
      plan: plan ? { openingBalance: n(plan.opening_balance), openingDate: s(plan.opening_date), protectedCash: n(plan.protected_cash), payday: s(plan.payday) } : null,
    };
    for (const key of ORDER) {
      const rows = check<Row[]>(await db.from(MAP[key].table).select("*").eq("user_id", user));
      (state as unknown as Record<string, unknown>)[key] = rows.map(MAP[key].from);
    }
    const budgetRows = check<Row[]>(await db.from("budgets").select("category, amount").eq("user_id", user));
    state.budgets = Object.fromEntries(budgetRows.map((b) => [s(b.category), n(b.amount)]));
    const membership = check<Row[]>(await db.from("household_members").select("household_id").eq("user_id", user).eq("status", "accepted").limit(1));
    householdId = (membership[0]?.household_id as string) ?? null;
    if (householdId) {
      const members = check<Row[]>(await db.from("household_members").select("*").eq("household_id", householdId));
      state.members = members.map((m) => ({
        id: s(m.id), name: s(m.name), email: s(m.email), isMe: m.user_id === user, income: n(m.income), consent: m.status as State["members"][number]["consent"],
      }));
      const costs = check<Row[]>(await db.from("shared_costs").select("*").eq("household_id", householdId));
      const paid = check<Row[]>(await db.from("shared_cost_payments").select("cost_id, txn_id").eq("household_id", householdId).eq("user_id", user));
      state.shared = costs.map((c) => ({
        id: s(c.id), name: s(c.name), amount: n(c.amount), due: s(c.due), category: c.category as State["shared"][number]["category"],
        split: c.split as State["shared"][number]["split"], custom: (c.custom as Record<string, number>) ?? {},
        paidTxnId: (paid.find((p) => p.cost_id === c.id)?.txn_id as string) ?? null,
      }));
    }
    return state;
  },

  /** First sync: copy this device's plan into the account. */
  async uploadAll(state: State) {
    const empty = emptyState(state.theme);
    await this.sync(empty, { ...state, mode: "cloud" }, { type: "replace", state }, true);
  },

  async sync(prev: State, next: State, action: Action, force = false) {
    if (!this.configured) return;
    const db = sb();
    const user = await uid();
    if (
      force || prev.theme !== next.theme || prev.onboarded !== next.onboarded || JSON.stringify(prev.consent) !== JSON.stringify(next.consent) ||
      prev.advisor.monthlyIncome !== next.advisor.monthlyIncome || prev.finDismissed !== next.finDismissed
    ) {
      check(await db.from("profiles").upsert({
        user_id: user, theme: next.theme, onboarded: next.onboarded, consent_reminders: next.consent.reminders,
        consent_household: next.consent.householdSharing, consent_voice: next.consent.voice, consent_ai: next.consent.ai,
        monthly_income: next.advisor.monthlyIncome, fin_dismissed: next.finDismissed, consent_updated_at: new Date().toISOString(),
      }));
    }
    if (force || JSON.stringify(prev.budgets) !== JSON.stringify(next.budgets)) {
      const rows = Object.entries(next.budgets).map(([category, amount]) => ({ user_id: user, category, amount }));
      const gone = Object.keys(prev.budgets).filter((k) => !(k in next.budgets));
      if (rows.length) check(await db.from("budgets").upsert(rows, { onConflict: "user_id,category" }));
      if (gone.length) check(await db.from("budgets").delete().eq("user_id", user).in("category", gone));
    }
    if (next.plan && (force || JSON.stringify(prev.plan) !== JSON.stringify(next.plan))) {
      check(await db.from("plans").upsert({
        user_id: user, opening_balance: next.plan.openingBalance, opening_date: next.plan.openingDate,
        protected_cash: next.plan.protectedCash, payday: next.plan.payday, updated_at: new Date().toISOString(),
      }));
    }
    const rpc = rpcFor(action, next);
    if (rpc) check(await db.rpc(rpc.fn, rpc.args));
    const touched = new Set(Object.values(rpc?.touched ?? {}).flat());
    if (action.type === "payShare") touched.add(action.txnId);

    for (const key of ORDER) {
      const before = new Map((prev[key] as { id: string }[]).map((x) => [x.id, JSON.stringify(x)]));
      const changed = (next[key] as { id: string }[]).filter((x) => !touched.has(x.id) && before.get(x.id) !== JSON.stringify(x));
      if (changed.length) check(await db.from(MAP[key].table).upsert(changed.map((x) => MAP[key].to(x, user)), { onConflict: "user_id,id" }));
    }
    for (const key of [...ORDER].reverse()) {
      const keep = new Set((next[key] as { id: string }[]).map((x) => x.id));
      const gone = (prev[key] as { id: string }[]).filter((x) => !keep.has(x.id)).map((x) => x.id);
      if (gone.length) check(await db.from(MAP[key].table).delete().eq("user_id", user).in("id", gone));
    }
    if (next.consent.householdSharing) await syncHousehold(prev, next, action, user);
  },

  async exportAll(): Promise<unknown> {
    return check(await sb().rpc("export_my_data"));
  },

  async deleteAccount() {
    check(await sb().rpc("delete_my_account"));
    householdId = null;
    await sb().auth.signOut();
  },
};
