import { describe, expect, it } from "vitest";
import { summarize, previewPurchase, myShare, goalProgress, actualBalance, dailyAllowance, spendingByCategory } from "@/lib/finance";
import { reduce, DomainError } from "@/lib/reducer";
import { emptyState, demoState } from "@/lib/demo";
import { parseAed, formatAed, allocate } from "@/lib/money";
import { addMonths, dubaiToday, spendingDays, shiftMonth, monthRange } from "@/lib/dates";
import { parseState, loadState, saveState, exportCsv, type StorageLike } from "@/lib/storage";
import type { Bill, State } from "@/lib/types";

const TODAY = "2026-12-17";
const PAYDAY = "2026-12-30"; // 13 days counting today, excluding payday

/** The brief's reference scenario built from scratch (not the demo seed). */
function briefState(): State {
  let s = emptyState();
  const bill = (id: string, amount: number, due: string): Bill => ({
    id, seriesId: id, name: id, amount, due, category: "housing", kind: "bill", repeat: null, paidTxnId: null,
  });
  s = reduce(s, {
    type: "onboard",
    mode: "local",
    plan: { openingBalance: 600_000, openingDate: TODAY, protectedCash: 150_000, payday: PAYDAY },
    bills: [bill("rent", 270_000, "2026-12-20"), bill("dewa", 50_000, "2026-12-22")],
  });
  s = reduce(s, { type: "setConsent", consent: { householdSharing: true } });
  s = reduce(s, { type: "saveMember", member: { id: "me", name: "Me", email: "", isMe: true, income: 0, consent: "accepted" } });
  s = reduce(s, { type: "saveMember", member: { id: "flat", name: "Flatmate", email: "", isMe: false, income: 0, consent: "accepted" } });
  s = reduce(s, {
    type: "saveShared",
    cost: { id: "groc", name: "Groceries", amount: 60_000, due: "2026-12-24", category: "groceries", split: "equal", custom: {}, paidTxnId: null },
  });
  return s;
}

describe("brief reference numbers", () => {
  it("6000 − 1500 protected − 3200 bills − 300 household = 1000", () => {
    const sum = summarize(briefState(), TODAY);
    expect(sum.actual).toBe(600_000);
    expect(sum.protectedCash).toBe(150_000);
    expect(sum.bills).toBe(320_000);
    expect(sum.household).toBe(30_000);
    expect(sum.available).toBe(100_000);
    expect(sum.days).toBe(13);
  });

  it("a 250 purchase leaves 750, or 57.69/day over 13 days", () => {
    const p = previewPurchase(summarize(briefState(), TODAY), 25_000);
    expect(p.remaining).toBe(75_000);
    expect(p.perDay).toBe(5_769); // floor(75000/13) = 5769.23 → 5769 fils
    expect(formatAed(p.perDay)).toBe("AED 57.69");
    expect(p.affordable).toBe(true);
  });

  it("a 1200 purchase shows a 200 shortfall", () => {
    const p = previewPurchase(summarize(briefState(), TODAY), 120_000);
    expect(p.shortfall).toBe(20_000);
    expect(p.perDay).toBe(0);
    expect(p.affordable).toBe(false);
  });

  it("preview never changes records", () => {
    const s = briefState();
    const before = JSON.stringify(s);
    previewPurchase(summarize(s, TODAY), 99_999);
    expect(JSON.stringify(s)).toBe(before);
  });

  it("the synthetic demo seed reproduces the same 1000 / 13 days", () => {
    const sum = summarize(demoState(TODAY), TODAY);
    expect(sum.available).toBe(100_000);
    expect(sum.days).toBe(13);
    expect(sum.actual).toBe(600_000);
  });
});

describe("Dubai calendar days", () => {
  it("counts today and excludes payday", () => {
    expect(spendingDays("2026-12-17", "2026-12-18")).toBe(1);
    expect(spendingDays("2026-12-17", "2026-12-30")).toBe(13);
  });
  it("zero days when payday is today or past → plan expired, allowance 0", () => {
    expect(spendingDays("2026-12-17", "2026-12-17")).toBe(0);
    expect(spendingDays("2026-12-17", "2026-12-01")).toBe(0);
    const s = briefState();
    const sum = summarize(s, PAYDAY);
    expect(sum.days).toBe(0);
    expect(sum.expired).toBe(true);
    expect(sum.perDay).toBe(0);
    expect(previewPurchase(sum, 100).affordable).toBe(false);
  });
  it("uses Dubai time, not UTC, for today", () => {
    expect(dubaiToday(new Date("2026-12-31T19:59:00Z"))).toBe("2026-12-31");
    expect(dubaiToday(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
  });
  it("floors the daily allowance to the fils", () => {
    expect(dailyAllowance(100, 3)).toBe(33);
    expect(dailyAllowance(-500, 3)).toBe(0);
    expect(dailyAllowance(500, 0)).toBe(0);
  });
});

describe("month rollover", () => {
  it("adds months across year end and clamps month length", () => {
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonths("2027-02-28", 1, 31)).toBe("2027-03-31");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(monthRange("2026-12", 1, 1)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });

  it("paying a recurring rent cheque schedules the next one on its anchor day", () => {
    let s = briefState();
    s = reduce(s, {
      type: "saveBill",
      bill: { id: "cheque", seriesId: "cheque", name: "Rent cheque", amount: 1000, due: "2027-01-31", category: "housing", kind: "rent_cheque", repeat: { everyMonths: 1, remaining: 3, anchorDay: 31 }, paidTxnId: null },
    });
    s = reduce(s, { type: "payBill", billId: "cheque", txnId: "p1", nextBillId: "cheque-2", date: TODAY });
    const next = s.bills.find((b) => b.id === "cheque-2")!;
    expect(next.due).toBe("2027-02-28");
    expect(next.repeat?.remaining).toBe(2);
    s = reduce(s, { type: "payBill", billId: "cheque-2", txnId: "p2", nextBillId: "cheque-3", date: TODAY });
    expect(s.bills.find((b) => b.id === "cheque-3")!.due).toBe("2027-03-31");
    s = reduce(s, { type: "payBill", billId: "cheque-3", txnId: "p3", nextBillId: "cheque-4", date: TODAY });
    expect(s.bills.find((b) => b.id === "cheque-4")).toBeUndefined(); // instalments finished
  });
});

describe("payments are atomic and never duplicated", () => {
  it("paying a bill reduces cash and removes the obligation in one step", () => {
    const s0 = briefState();
    const s1 = reduce(s0, { type: "payBill", billId: "rent", txnId: "pay-rent", nextBillId: "x", date: TODAY });
    const a = summarize(s0, TODAY);
    const b = summarize(s1, TODAY);
    expect(b.actual).toBe(a.actual - 270_000);
    expect(b.bills).toBe(a.bills - 270_000);
    expect(b.available).toBe(a.available); // money was already reserved → no double deduction
    expect(s1.transactions.filter((t) => t.refId === "rent")).toHaveLength(1);
  });

  it("a duplicate payment is refused and the state is unchanged", () => {
    const s1 = reduce(briefState(), { type: "payBill", billId: "rent", txnId: "pay-1", nextBillId: "x", date: TODAY });
    expect(() => reduce(s1, { type: "payBill", billId: "rent", txnId: "pay-2", nextBillId: "y", date: TODAY })).toThrow(DomainError);
    expect(s1.transactions.filter((t) => t.refId === "rent")).toHaveLength(1);
  });

  it("household share is deducted once, and paying it does not deduct again", () => {
    const s0 = briefState();
    const s1 = reduce(s0, { type: "payShare", costId: "groc", txnId: "share-1", date: TODAY });
    expect(summarize(s1, TODAY).household).toBe(0);
    expect(summarize(s1, TODAY).available).toBe(summarize(s0, TODAY).available);
    expect(() => reduce(s1, { type: "payShare", costId: "groc", txnId: "share-2", date: TODAY })).toThrow(/already paid/);
  });

  it("re-sending the same transaction id is idempotent", () => {
    const t = { id: "dup", date: TODAY, amount: -500, kind: "expense" as const, category: "dining" as const, note: "Coffee", refId: null };
    const s1 = reduce(briefState(), { type: "addTxn", txn: t });
    const s2 = reduce(s1, { type: "addTxn", txn: t });
    expect(s2.transactions.filter((x) => x.id === "dup")).toHaveLength(1);
  });
});

describe("income, goals and money owed", () => {
  it("pending income is never counted until received", () => {
    let s = reduce(briefState(), { type: "saveIncome", income: { id: "sal", name: "Salary", amount: 1_000_000, expected: PAYDAY, receivedTxnId: null } });
    expect(summarize(s, TODAY).available).toBe(100_000);
    expect(summarize(s, TODAY).pendingIncome).toBe(1_000_000);
    s = reduce(s, { type: "receiveIncome", id: "sal", txnId: "r1", date: TODAY });
    expect(summarize(s, TODAY).available).toBe(1_100_000);
    expect(() => reduce(s, { type: "receiveIncome", id: "sal", txnId: "r2", date: TODAY })).toThrow(DomainError);
  });

  it("goal savings leave cash once and are never deducted again", () => {
    let s = reduce(briefState(), { type: "saveGoal", goal: { id: "w", name: "Wedding", emoji: "💍", type: "wedding", target: 1_000_000, targetDate: null } });
    s = reduce(s, { type: "contribute", goalId: "w", contributionId: "c1", txnId: "ct1", amount: 20_000, date: TODAY });
    const sum = summarize(s, TODAY);
    expect(sum.actual).toBe(580_000);
    expect(sum.available).toBe(80_000); // 1000 − 200, not 1000 − 400
    expect(goalProgress(s.goals[0], s)).toEqual({ saved: 20_000, pct: 2, left: 980_000 });
    s = reduce(s, { type: "deleteContribution", id: "c1" });
    expect(summarize(s, TODAY).available).toBe(100_000);
  });

  it("money owed only reaches the balance when received", () => {
    let s = reduce(briefState(), {
      type: "saveOwed",
      owed: { id: "o", from: "Shop", amount: 5_000, due: TODAY, kind: "refund", status: "waiting", draft: "", receivedTxnId: null },
    });
    expect(summarize(s, TODAY).actual).toBe(600_000);
    s = reduce(s, { type: "receiveOwed", id: "o", txnId: "or", date: TODAY });
    expect(summarize(s, TODAY).actual).toBe(605_000);
    expect(s.owed[0].status).toBe("received");
  });
});

describe("household splits", () => {
  const base = () => {
    let s = reduce(emptyState(), { type: "setConsent", consent: { householdSharing: true } });
    s = reduce(s, { type: "saveMember", member: { id: "me", name: "Me", email: "", isMe: true, income: 300_000, consent: "accepted" } });
    s = reduce(s, { type: "saveMember", member: { id: "a", name: "A", email: "", isMe: false, income: 100_000, consent: "accepted" } });
    return s;
  };
  const cost = { id: "c", name: "Internet", amount: 40_000, due: TODAY, category: "utilities" as const, custom: {}, paidTxnId: null };

  it("equal split", () => expect(myShare({ ...cost, split: "equal" }, base().members)).toBe(20_000));
  it("proportional split by income", () => expect(myShare({ ...cost, split: "proportional" }, base().members)).toBe(30_000));
  it("custom split in basis points", () =>
    expect(myShare({ ...cost, split: "custom", custom: { me: 2500, a: 7500 } }, base().members)).toBe(10_000));
  it("custom split must total 100%", () =>
    expect(() => reduce(base(), { type: "saveShared", cost: { ...cost, split: "custom", custom: { me: 5000, a: 4000 } } })).toThrow(/100%/));
  it("invited members are excluded until they consent", () => {
    const s = reduce(base(), { type: "saveMember", member: { id: "p", name: "P", email: "p@example.com", isMe: false, income: 0, consent: "pending" } });
    expect(myShare({ ...cost, split: "equal" }, s.members)).toBe(20_000);
  });
  it("inviting requires sharing consent", () =>
    expect(() => reduce(emptyState(), { type: "saveMember", member: { id: "x", name: "X", email: "", isMe: false, income: 0, consent: "pending" } })).toThrow(/sharing/));
  it("allocations always sum to the total", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(1, [1, 1]).reduce((a, b) => a + b)).toBe(1);
  });
});

describe("input validation", () => {
  it("parses AED into integer fils", () => {
    expect(parseAed("250")).toEqual({ ok: true, fils: 25_000 });
    expect(parseAed("1,250.5")).toEqual({ ok: true, fils: 125_050 });
    expect(parseAed("0.1")).toEqual({ ok: true, fils: 10 });
    expect(parseAed(".99")).toEqual({ ok: true, fils: 99 });
  });
  it("rejects negative, empty, zero and over-precise inputs", () => {
    expect(parseAed("-5").ok).toBe(false);
    expect(parseAed("").ok).toBe(false);
    expect(parseAed("0").ok).toBe(false);
    expect(parseAed("0", { allowZero: true }).ok).toBe(true);
    expect(parseAed("1.005").ok).toBe(false);
    expect(parseAed("abc").ok).toBe(false);
    expect(parseAed("1e5").ok).toBe(false);
  });
  it("reducer refuses negative or fractional fils", () => {
    const s = briefState();
    expect(() => reduce(s, { type: "saveWish", wish: { id: "w", name: "Bag", emoji: "👜", amount: -100, createdAt: TODAY } })).toThrow(DomainError);
    expect(() => reduce(s, { type: "saveWish", wish: { id: "w", name: "Bag", emoji: "👜", amount: 10.5, createdAt: TODAY } })).toThrow(DomainError);
  });
  it("refuses a salary date that is not after today", () => {
    expect(() =>
      reduce(briefState(), { type: "setPlan", balance: 1, protectedCash: 0, payday: TODAY, adjustmentId: "a", today: TODAY }),
    ).toThrow(/after today/);
  });
  it("a balance update is recorded as one ledger adjustment", () => {
    const s = reduce(briefState(), { type: "setPlan", balance: 650_000, protectedCash: 150_000, payday: PAYDAY, adjustmentId: "adj", today: TODAY });
    expect(actualBalance(s)).toBe(650_000);
    expect(s.transactions.find((t) => t.id === "adj")?.amount).toBe(50_000);
    expect(spendingByCategory(s, "2026-12")).toEqual([]); // adjustments aren't spending
  });
  it("reminders require consent, and withdrawing it switches them off", () => {
    const ev = { id: "e", title: "Visa", date: TODAY, kind: "renewal" as const, notes: "", remind: true };
    expect(() => reduce(briefState(), { type: "saveEvent", event: ev })).toThrow(/permission/);
    let s = reduce(briefState(), { type: "setConsent", consent: { reminders: true } });
    s = reduce(s, { type: "saveEvent", event: ev });
    s = reduce(s, { type: "setConsent", consent: { reminders: false } });
    expect(s.events[0].remind).toBe(false);
  });
});

describe("persistence", () => {
  const memory = (): StorageLike => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  it("round-trips state", () => {
    const store = memory();
    const s = briefState();
    expect(saveState(store, s)).toBe(true);
    expect(loadState(store)).toEqual(s);
  });
  it("survives corrupt or foreign data", () => {
    expect(parseState("{not json")).toBeNull();
    expect(parseState(JSON.stringify({ schema: 99 }))).toBeNull();
    const repaired = parseState(JSON.stringify({ schema: 1, transactions: [{ amount: 1.5, date: "x" }], bills: "nope" }))!;
    expect(repaired.transactions).toEqual([]);
    expect(repaired.bills).toEqual([]);
  });
  it("exports the ledger as CSV in AED", () => {
    const s = reduce(briefState(), { type: "payBill", billId: "rent", txnId: "p", nextBillId: "n", date: TODAY });
    expect(exportCsv(s)).toContain("2026-12-17,rent,housing,bill,-2700.00");
  });
});
