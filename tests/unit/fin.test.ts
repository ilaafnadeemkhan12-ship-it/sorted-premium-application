import { describe, expect, test } from "vitest";
import { demoState, emptyState } from "@/lib/demo";
import { reduce, DomainError, type Action } from "@/lib/reducer";
import { summarize } from "@/lib/finance";
import { findWake, parseAlerts, parseIntent, stripWake, guessCategory, findDeadline } from "@/lib/fin/parse";
import { planSavings, budgetStatus } from "@/lib/fin/advisor";
import { respond, nudges, type Proposal } from "@/lib/fin/engine";
import type { State } from "@/lib/types";

const today = "2026-12-18";
const apply = (s: State, p: Proposal) => reduce(s, { type: "batch", actions: p.actions });

describe("wake word", () => {
  test("detects Hi Fin variants and strips them", () => {
    expect(findWake("Hi fin, can you add 100 aed")).toBe("can you add 100 aed");
    expect(findWake("hey Fin add lunch 45")).toBe("add lunch 45");
    expect(findWake("okay fin what's due?")).toBe("what's due?");
    expect(findWake("hi fin")).toBe("");
    expect(findWake("I bought fins for diving")).toBeNull();
    expect(findWake("finance report")).toBeNull();
    expect(stripWake("Hi Fin. how am I doing")).toEqual({ woke: true, rest: "how am I doing" });
  });
});

describe("parsing", () => {
  test("the brief example: 100 aed paid for netflix subscription", () => {
    const i = parseIntent("Hi fin, can you add 100 aed paid for netflix subscription", today);
    expect(i).toMatchObject({ type: "expense", amount: 10000, category: "subscriptions", date: today, note: "Netflix subscription" });
  });

  test("variants: currency position, decimals, k, yesterday", () => {
    expect(parseIntent("spent AED 45.50 on lunch at Pret", today)).toMatchObject({ type: "expense", amount: 4550, category: "dining" });
    expect(parseIntent("paid 1.2k for school fees yesterday", today)).toMatchObject({ type: "expense", amount: 120000, category: "education", date: "2026-12-17" });
    expect(parseIntent("careem 32 dhs", today)).toMatchObject({ type: "expense", amount: 3200, category: "transport" });
    expect(parseIntent("got 500 from Sam", today)).toMatchObject({ type: "income", amount: 50000 });
  });

  test("never accepts negative or zero amounts", () => {
    expect(parseIntent("add -100 aed for netflix", today).type).not.toBe("expense");
    expect(parseIntent("add 0 aed for coffee", today).type).not.toBe("expense");
  });

  test("savings goals and deadlines", () => {
    expect(parseIntent("Hi fin, i want to save 10,000 by feb", today)).toMatchObject({ type: "save_goal", amount: 1000000, byDate: "2027-02-28" });
    expect(findDeadline("in 3 months", today)).toBe("2027-03-18");
    expect(findDeadline("by march 2028", today)).toBe("2028-03-31");
    expect(parseIntent("i want to save money", today)).toMatchObject({ type: "unknown" });
  });

  test("categories from UAE merchants", () => {
    expect(guessCategory("DEWA bill")).toBe("utilities");
    expect(guessCategory("Carrefour MOE")).toBe("groceries");
    expect(guessCategory("talabat order")).toBe("dining");
    expect(guessCategory("Spotify")).toBe("subscriptions");
  });

  test("bank SMS alerts: debit, credit, OTP ignored, balance not mistaken for amount", () => {
    const sms = [
      "Your Cr Card XX1234 was used for AED 87.25 at CARREFOUR on 17/12/2026. Avl Cr. limit is AED 12,500.00",
      "",
      "Your OTP for AED 300.00 purchase is 482910. Do not share.",
      "",
      "AED 2,000.00 has been credited to your a/c XX9981 on 18/12/2026. Available balance AED 8,120.00",
    ].join("\n");
    const alerts = parseAlerts(sms, today);
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toMatchObject({ direction: "out", amount: 8725, category: "groceries", date: "2026-12-17" });
    expect(alerts[1]).toMatchObject({ direction: "in", amount: 200000 });
  });
});

describe("engine proposals", () => {
  const s = demoState(today);

  test("netflix: confirm records the expense and offers a monthly bill; nothing changes before confirm", () => {
    const r = respond(s, today, "Hi fin, can you add 100 aed paid for netflix subscription");
    expect(r.proposals.map((p) => p.kind)).toEqual(["expense", "bill"]);
    expect(summarize(s, today).available).toBe(100000);
    const after = apply(s, r.proposals[0]);
    expect(summarize(after, today).available).toBe(90000);
    expect(after.transactions.some((t) => t.note === "Netflix subscription" && t.amount === -10000 && t.category === "subscriptions")).toBe(true);
    const withBill = apply(after, r.proposals[1]);
    expect(withBill.bills.find((b) => b.name === "Netflix subscription")).toMatchObject({ amount: 10000, due: "2027-01-18", repeat: { everyMonths: 1 } });
  });

  test("an expense matching an unpaid bill pays the bill instead (no double counting)", () => {
    const r = respond(s, today, "paid 500 aed for dewa");
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0].kind).toBe("pay");
    const after = apply(s, r.proposals[0]);
    const sum = summarize(after, today);
    // Actual drops 500 and bills drop 500: available unchanged, exactly once.
    expect(sum.actual).toBe(550000);
    expect(sum.available).toBe(100000);
    // Confirming the same proposal twice is refused.
    expect(() => apply(after, r.proposals[0])).toThrow(DomainError);
  });

  test("SMS for a bill pays the bill", () => {
    const r = respond(s, today, "Your card XX1234 was used for AED 500.00 at DEWA on 18/12/2026");
    expect(r.proposals[0].kind).toBe("pay");
  });

  test("salary credit for the exact amount receives expected income; partial credits do not", () => {
    expect(respond(s, today, "AED 14,500.00 credited to your account. Salary").proposals[0].kind).toBe("receive");
    expect(respond(s, today, "AED 1,200.00 credited to your account. Salary").proposals[0].kind).toBe("income");
  });

  test("duplicate warning for a similar payment within a day", () => {
    const once = apply(s, respond(s, today, "add 45 aed for lunch at pret").proposals[0]);
    expect(respond(once, today, "add 45 aed for lunch").proposals[0].warning).toMatch(/similar/i);
  });

  test("afford uses the VERIFY numbers", () => {
    expect(respond(s, today, "can I afford 250 shoes").text).toContain("AED 57.69");
    expect(respond(s, today, "can I afford 1200 phone").text).toContain("AED 200 short");
  });

  test("status explains the brief's calculation", () => {
    const t = respond(s, today, "how am I doing?").text;
    expect(t).toContain("AED 1,000");
    expect(t).toContain("13 days");
  });

  test("savings plan: 10,000 by Feb creates a goal with a per-payday amount", () => {
    const r = respond(s, today, "Hi fin, i want to save 10,000 by feb");
    expect(r.text).toMatch(/3 paydays/);
    const after = apply(s, r.proposals[0]);
    const goal = after.goals.find((g) => !s.goals.some((o) => o.id === g.id))!;
    expect(goal).toMatchObject({ targetDate: "2027-02-28", monthly: 333334 });
    // Fits without cuts, so existing budgets are left as they were.
    expect(after.budgets).toEqual(s.budgets);
  });

  test("an impossible goal offers a realistic version with capped cuts", () => {
    const p = planSavings(s, today, 6000000, "2027-02-28");
    expect(p.feasible).toBe(false);
    expect(p.achievable).toBeGreaterThan(0);
    expect(p.realisticDate! > "2027-02-28").toBe(true);
    for (const c of p.cuts) expect(c.to).toBeGreaterThanOrEqual(0);
    expect(p.budgets.dining).toBeLessThan(s.budgets.dining!);
    expect(p.budgets.dining).toBeGreaterThanOrEqual(s.budgets.dining! / 2);
    const r = respond(s, today, "save 60000 by feb");
    expect(r.proposals[0].warning).toMatch(/doesn't fit/);
    const after = apply(s, r.proposals[0]);
    expect(after.budgets.dining).toBe(p.budgets.dining);
  });

  test("without income, Fin asks for it, then plans", () => {
    const fresh = reduce(emptyState(0), { type: "onboard", plan: { openingBalance: 500000, openingDate: today, protectedCash: 0, payday: "2026-12-31" }, bills: [], mode: "local" } as Action);
    const r = respond(fresh, today, "save 5000 in 3 months");
    expect(r.proposals).toHaveLength(0);
    expect(r.text).toMatch(/take-home/);
    const withIncome = apply(fresh, respond(fresh, today, "my salary is 12,000").proposals[0]);
    expect(withIncome.advisor.monthlyIncome).toBe(1200000);
    expect(respond(withIncome, today, "save 5000 in 3 months").proposals).toHaveLength(1);
  });

  test("budget command and status", () => {
    const after = apply(s, respond(s, today, "set dining budget to 300").proposals[0]);
    expect(after.budgets.dining).toBe(30000);
    expect(after.budgets.groceries).toBe(s.budgets.groceries);
    const line = budgetStatus(after, today).find((l) => l.category === "dining")!;
    expect(line.budget).toBe(30000);
  });
});

describe("reminders (nudges)", () => {
  test("bills due soon ask for confirmation; dismissing hides them", () => {
    const s = demoState(today);
    const soon = { ...s, plan: s.plan, bills: s.bills.map((b) => (b.id === "b-dewa" ? { ...b, due: "2026-12-19" } : b)) };
    const ns = nudges(soon, today);
    const n = ns.find((x) => x.key === "bill:b-dewa")!;
    expect(n.text).toMatch(/Already paid/);
    const paid = apply(soon, n.proposal!);
    expect(nudges(paid, today).some((x) => x.key === "bill:b-dewa")).toBe(false);
    const dismissed = reduce(soon, { type: "dismissNudge", key: n.key });
    expect(nudges(dismissed, today).some((x) => x.key === "bill:b-dewa")).toBe(false);
  });

  test("a repeating monthly expense suggests a bill", () => {
    let s = demoState(today);
    for (const d of ["2026-11-14", "2026-12-14"]) {
      s = reduce(s, { type: "addTxn", txn: { id: `gym-${d}`, date: d, amount: -29900, kind: "expense", category: "health", note: "Gym membership", refId: null } });
    }
    expect(nudges(s, today).some((n) => n.key === "recurring:gym membership")).toBe(true);
  });

  test("over budget is flagged", () => {
    const s = reduce(demoState(today), { type: "setBudgets", budgets: { dining: 1000 }, merge: true });
    expect(nudges(s, today).some((n) => n.key.startsWith("budget:dining"))).toBe(true);
  });
});

describe("batch is all-or-nothing", () => {
  test("a failing action leaves state untouched", () => {
    const s = demoState(today);
    const bad: Action = {
      type: "batch",
      actions: [
        { type: "addTxn", txn: { id: "x1", date: today, amount: -1000, kind: "expense", category: "dining", note: "ok", refId: null } },
        { type: "payBill", billId: "missing", txnId: "x2", nextBillId: "x3", date: today },
      ],
    };
    expect(() => reduce(s, bad)).toThrow(DomainError);
    expect(s.transactions.some((t) => t.id === "x1")).toBe(false);
  });

  test("budgets validate category and amount", () => {
    const s = demoState(today);
    expect(() => reduce(s, { type: "setBudgets", budgets: { dining: -5 } })).toThrow(DomainError);
    expect(() => reduce(s, { type: "setBudgets", budgets: { nope: 100 } as never })).toThrow(DomainError);
    expect(reduce(s, { type: "setBudgets", budgets: { dining: 0 }, merge: true }).budgets.dining).toBeUndefined();
  });
});
