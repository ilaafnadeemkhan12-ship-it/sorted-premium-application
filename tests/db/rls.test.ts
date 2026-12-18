/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Runs the real Supabase migration against a local Postgres with a minimal stand-in for
 * Supabase's `auth` schema, then checks row level security and the atomic functions.
 * Skips automatically when no database is reachable (set DATABASE_URL to enable).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

const url = process.env.DATABASE_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/sorted_test";
const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
const C = "00000000-0000-0000-0000-00000000000c";
const emails: Record<string, string> = { [A]: "aisha@example.com", [B]: "ben@example.com", [C]: "chen@example.com" };

const db: Client = new Client({ connectionString: url });
const available = await db.connect().then(
  () => true,
  () => false,
);

const AUTH_STUB = `
  drop schema if exists public cascade; create schema public;
  drop schema if exists auth cascade; create schema auth;
  do $$ begin
    if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  end $$;
  grant usage on schema public, auth to authenticated, anon;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
`;

/** Run statements as a signed-in user inside one transaction, like PostgREST does. */
async function as<T>(user: string | null, fn: (q: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>) => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    await db.query(`set local role ${user ? "authenticated" : "anon"}`);
    if (user) {
      await db.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [
        user,
        JSON.stringify({ sub: user, email: emails[user], role: "authenticated" }),
      ]);
    }
    const result = await fn((sql, params) => db.query(sql, params as any[]));
    await db.query("commit");
    return result;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

beforeAll(async () => {
  if (!available) return;
  await db.query(AUTH_STUB);
  const dir = join(__dirname, "../../supabase/migrations");
  for (const f of readdirSync(dir).sort()) await db.query(readFileSync(join(dir, f), "utf8"));
  for (const id of [A, B, C]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, emails[id]]);
  for (const id of [A, B, C])
    await as(id, (q) => q("insert into profiles (user_id, consent_household) values (auth.uid(), true)"));
  await as(A, async (q) => {
    await q("insert into plans (opening_balance, opening_date, protected_cash, payday) values (600000, '2026-12-17', 150000, '2026-12-30')");
    await q(`insert into bills (id, series_id, name, amount, due, kind, repeat_every_months, repeat_remaining, repeat_anchor_day)
             values ('rent', 'rent', 'Rent cheque', 270000, '2027-01-31', 'rent_cheque', 1, 3, 31)`);
    await q("insert into transactions (id, date, amount, kind, note) values ('t1', '2026-12-17', -1500, 'expense', 'Coffee')");
  });
});

afterAll(async () => {
  if (available) await db.end();
});

const maybe = () => (available ? it : it.skip);

describe("row level security", () => {
  it("database is reachable (set DATABASE_URL otherwise)", () => {
    if (!available) console.warn(`Skipping DB tests: cannot reach ${url}`);
    expect(true).toBe(true);
  });

  maybe()("a user sees only their own private rows", async () => {
    const mine = await as(A, (q) => q("select id from transactions"));
    const theirs = await as(B, (q) => q("select id from transactions"));
    expect(mine.rows.map((r) => r.id)).toEqual(["t1"]);
    expect(theirs.rows).toEqual([]);
    expect((await as(B, (q) => q("select * from plans"))).rows).toEqual([]);
    expect((await as(B, (q) => q("select * from bills"))).rows).toEqual([]);
  });

  maybe()("a user cannot modify or delete someone else's rows", async () => {
    const upd = await as(B, (q) => q("update transactions set amount = -999999 where id = 't1'"));
    expect((upd as any).rowCount).toBe(0);
    const del = await as(B, (q) => q("delete from bills where id = 'rent'"));
    expect((del as any).rowCount).toBe(0);
    const still = await as(A, (q) => q("select amount from transactions where id = 't1'"));
    expect(Number(still.rows[0].amount)).toBe(-1500);
  });

  maybe()("a user cannot insert rows on behalf of someone else", async () => {
    await expect(
      as(B, (q) => q(`insert into transactions (user_id, id, date, amount, kind) values ('${A}', 'evil', '2026-12-17', 100, 'income')`)),
    ).rejects.toThrow(/row-level security/);
  });

  maybe()("anonymous visitors can read nothing", async () => {
    await expect(as(null, (q) => q("select * from transactions"))).rejects.toThrow(/permission denied/);
  });

  maybe()("pay_bill is atomic, schedules the next cheque, and refuses duplicates", async () => {
    await as(A, (q) => q("select pay_bill('rent', 'pay1', 'rent-2', '2026-12-17')"));
    const rows = await as(A, (q) => q("select id, due::text, paid_txn_id, repeat_remaining from bills order by due"));
    expect(rows.rows).toEqual([
      { id: "rent", due: "2027-01-31", paid_txn_id: "pay1", repeat_remaining: 3 },
      { id: "rent-2", due: "2027-02-28", paid_txn_id: null, repeat_remaining: 2 },
    ]);
    await expect(as(A, (q) => q("select pay_bill('rent', 'pay2', 'rent-3', '2026-12-17')"))).rejects.toThrow(/already_paid/);
    const pays = await as(A, (q) => q("select count(*)::int as n from transactions where ref_id = 'rent'"));
    expect(pays.rows[0].n).toBe(1);
    // Another user cannot pay (or even find) A's bill.
    await expect(as(B, (q) => q("select pay_bill('rent-2', 'x', 'y', '2026-12-17')"))).rejects.toThrow(/bill_not_found/);
  });

  maybe()("a failed payment leaves nothing behind", async () => {
    // Re-using a transaction id fails mid-way; the bill must stay unpaid.
    await expect(as(A, (q) => q("select pay_bill('rent-2', 'pay1', 'rent-3', '2026-12-17')"))).rejects.toThrow();
    const b = await as(A, (q) => q("select paid_txn_id from bills where id = 'rent-2'"));
    expect(b.rows[0].paid_txn_id).toBeNull();
  });

  maybe()("negative or zero amounts are rejected by the database", async () => {
    await expect(as(A, (q) => q("insert into bills (id, series_id, name, amount, due) values ('neg', 'neg', 'X', -5, '2026-12-20')"))).rejects.toThrow(/check constraint/);
    await expect(as(A, (q) => q("insert into goals (id, name, type, target) values ('g0', 'X', 'savings', 0)"))).rejects.toThrow(/check constraint/);
  });

  maybe()("reminders need consent", async () => {
    await expect(as(A, (q) => q("insert into life_events (id, title, date, kind, remind) values ('e1', 'Visa', '2027-01-05', 'renewal', true)"))).rejects.toThrow(/reminder_consent_required/);
    await as(A, (q) => q("update profiles set consent_reminders = true"));
    await as(A, (q) => q("insert into life_events (id, title, date, kind, remind) values ('e1', 'Visa', '2027-01-05', 'renewal', true)"));
  });
});

describe("household sharing", () => {
  let hid = "";

  maybe()("owner creates a household and invites by email; the invite starts pending", async () => {
    hid = (await as(A, (q) => q("select create_household('Flat 4B', 'm-a', 'Aisha', 0) as id"))).rows[0].id;
    await as(A, (q) => q("insert into household_members (household_id, id, email, name) values ($1, 'm-b', 'ben@example.com', 'Ben')", [hid]));
    await as(A, (q) => q("insert into shared_costs (household_id, id, name, amount, due) values ($1, 'net', 'Internet', 40000, '2026-12-24')", [hid]));
  });

  maybe()("the owner cannot accept on the invitee's behalf", async () => {
    await expect(as(A, (q) => q("update household_members set status = 'accepted' where id = 'm-b'"))).rejects.toThrow(/consent_changes_need_invitee/);
  });

  maybe()("a pending invitee sees their invitation but not shared costs", async () => {
    const inv = await as(B, (q) => q("select id, status from household_members"));
    expect(inv.rows).toEqual([{ id: "m-b", status: "pending" }]);
    expect((await as(B, (q) => q("select * from shared_costs"))).rows).toEqual([]);
  });

  maybe()("an uninvited user sees nothing of the household", async () => {
    expect((await as(C, (q) => q("select * from households"))).rows).toEqual([]);
    expect((await as(C, (q) => q("select * from household_members"))).rows).toEqual([]);
    await expect(as(C, (q) => q("select respond_to_invitation($1, true)", [hid]))).rejects.toThrow(/invitation_not_found/);
  });

  maybe()("after accepting, the member sees shared costs but never the owner's private ledger", async () => {
    await as(B, (q) => q("select respond_to_invitation($1, true, 100000)", [hid]));
    expect((await as(B, (q) => q("select id from shared_costs"))).rows).toEqual([{ id: "net" }]);
    expect((await as(B, (q) => q("select * from transactions"))).rows).toEqual([]);
    expect((await as(B, (q) => q("select * from plans"))).rows).toEqual([]);
  });

  maybe()("each member pays their share once", async () => {
    await as(B, (q) => q("select pay_shared_share($1, 'net', 'b-net', 20000, '2026-12-20')", [hid]));
    await expect(as(B, (q) => q("select pay_shared_share($1, 'net', 'b-net2', 20000, '2026-12-20')", [hid]))).rejects.toThrow(/duplicate key/);
    const mine = await as(B, (q) => q("select amount from transactions"));
    expect(mine.rows.map((r) => Number(r.amount))).toEqual([-20000]);
  });

  maybe()("export returns only the caller's data, and delete removes the account", async () => {
    const exp = (await as(A, (q) => q("select export_my_data() as d"))).rows[0].d;
    expect(exp.transactions.map((t: any) => t.id).sort()).toEqual(["pay1", "t1"]);
    await as(C, (q) => q("insert into wishes (id, name, amount) values ('w', 'Shoes', 25000)"));
    await as(C, (q) => q("select delete_my_account()"));
    const left = await db.query("select count(*)::int as n from public.wishes where user_id = $1", [C]);
    expect(left.rows[0].n).toBe(0);
    const user = await db.query("select count(*)::int as n from auth.users where id = $1", [C]);
    expect(user.rows[0].n).toBe(0);
  });
});

describe("Fin: budgets and assistant settings", () => {
  maybe()("budgets are private, validated and included in export", async () => {
    await as(A, (q) => q("insert into budgets (category, amount) values ('dining', 40000), ('subscriptions', 10000)"));
    expect((await as(B, (q) => q("select * from budgets"))).rows).toEqual([]);
    const upd = await as(B, (q) => q("update budgets set amount = 1 where category = 'dining'"));
    expect((upd as any).rowCount).toBe(0);
    await expect(as(B, (q) => q(`insert into budgets (user_id, category, amount) values ('${A}', 'fun', 100)`))).rejects.toThrow(/row-level security/);
    await expect(as(A, (q) => q("insert into budgets (category, amount) values ('fun', -5)"))).rejects.toThrow(/check/);
    await expect(as(A, (q) => q("insert into budgets (category, amount) values ('crypto', 100)"))).rejects.toThrow(/check/);
    await expect(as(A, (q) => q("insert into budgets (category, amount) values ('dining', 100)"))).rejects.toThrow(/duplicate|unique/);
    await expect(as(null, (q) => q("select * from budgets"))).rejects.toThrow(/permission denied/);
    const exp = (await as(A, (q) => q("select export_my_data() as d"))).rows[0].d;
    expect(exp.budgets.map((b: { category: string }) => b.category).sort()).toEqual(["dining", "subscriptions"]);
  });

  maybe()("assistant consent and income live on the private profile; goals keep a monthly amount", async () => {
    await as(A, (q) => q("update profiles set consent_voice = true, consent_ai = false, monthly_income = 1450000, fin_dismissed = '[\"bill:x\"]'::jsonb where user_id = auth.uid()"));
    const mine = (await as(A, (q) => q("select consent_voice, consent_ai, monthly_income, fin_dismissed from profiles"))).rows[0];
    expect(mine).toMatchObject({ consent_voice: true, consent_ai: false, fin_dismissed: ["bill:x"] });
    expect(Number(mine.monthly_income)).toBe(1450000);
    expect((await as(B, (q) => q("select monthly_income from profiles where user_id = $1", [A]))).rows).toEqual([]);
    await expect(as(A, (q) => q("update profiles set monthly_income = 0 where user_id = auth.uid()"))).rejects.toThrow(/check/);
    await as(A, (q) => q("insert into goals (id, name, emoji, type, target, target_date, monthly) values ('g-fin', 'Save', '🎯', 'savings', 1000000, '2027-02-28', 333334)"));
    expect(Number((await as(A, (q) => q("select monthly from goals where id = 'g-fin'"))).rows[0].monthly)).toBe(333334);
  });
});
