"use client";

import { useStore } from "@/lib/store";
import { monthTotals, spendingByCategory } from "@/lib/finance";
import { formatDate, monthLabel, monthOf, relativeDay } from "@/lib/dates";
import { formatAed } from "@/lib/money";
import { newId } from "@/lib/demo";
import { CATEGORIES } from "@/lib/types";
import { BalanceCard } from "@/components/Hero";
import { useEditor } from "@/components/forms";
import { Empty, Money } from "@/components/ui";
import { useFin } from "@/components/Fin";
import { budgetStatus } from "@/lib/fin/advisor";

const KIND_LABEL = { bill: "Bill", rent_cheque: "Rent cheque", instalment: "Instalment" } as const;

export default function MoneyPage() {
  const { state, summary, month, today, dispatch } = useStore();
  const fin = useFin();
  const budgetLines = budgetStatus(state, today).filter((l) => l.budget !== null || l.spent > 0);
  const edit = useEditor();
  const isNow = month === monthOf(today);
  const bills = state.bills
    .filter((b) => monthOf(b.due) === month || (isNow && !b.paidTxnId && b.due < today))
    .sort((a, b) => Number(!!a.paidTxnId) - Number(!!b.paidTxnId) || a.due.localeCompare(b.due));
  const ledger = state.transactions.filter((t) => monthOf(t.date) === month).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const cats = spendingByCategory(state, month);
  const maxCat = cats[0]?.total ?? 1;
  const totals = monthTotals(state, month);
  const pending = state.income.filter((i) => !i.receivedTxnId);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">{monthLabel(month)}{isNow ? " · this month" : ""}</p>
          <h1>Money</h1>
          <p className="muted">Your actual cash, what&apos;s set aside, and every dirham in and out.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => edit({ kind: "bill" })}>＋ Bill</button>
          <button className="btn primary" onClick={() => edit({ kind: "txn", direction: "out" })}>＋ Expense</button>
        </div>
      </div>

      <div className="grid">
        <BalanceCard compact />
        <section className="card" aria-labelledby="adds-h">
          <h2 id="adds-h">How it adds up</h2>
          <div className="breakdown">
            <div><span>Actual balance</span><Money fils={summary.actual} exact /></div>
            <div><span>− Unpaid bills before payday</span><Money fils={-summary.bills} exact /></div>
            <div><span>− Your household share</span><Money fils={-summary.household} exact /></div>
            <div><span>= Projected at payday</span><Money fils={summary.projected} exact /></div>
            <div><span>− Protected cash</span><Money fils={-summary.protectedCash} exact /></div>
            <div className="total"><span>Available to spend</span><Money fils={summary.available} exact /></div>
          </div>
          <p className="muted small" style={{ marginTop: 12 }}>
            Goal savings already left your cash when you added them, so they&apos;re not deducted twice.
            {summary.pendingIncome > 0 && ` Expected income (${formatAed(summary.pendingIncome)}) isn't counted until it arrives.`}
          </p>
        </section>
      </div>

      <div className="grid even">
        <section className="card" aria-labelledby="bills-h">
          <div className="card-head">
            <h2 id="bills-h">Bills & commitments</h2>
            <button className="btn small soft" onClick={() => edit({ kind: "bill" })}>＋ Add</button>
          </div>
          {bills.length === 0 ? (
            <Empty emoji="🧾" title={`No bills in ${monthLabel(month, "short")}`}><p>Add rent cheques, DEWA, school fees or instalments so they&apos;re set aside before you spend.</p></Empty>
          ) : (
            <ul className="list">
              {bills.map((b) => (
                <li key={b.id} className="item">
                  <span className="icon" aria-hidden="true">{CATEGORIES.find((c) => c.id === b.category)?.emoji}</span>
                  <span className="grow">
                    <b>{b.name}</b>
                    <small>
                      {b.paidTxnId ? <span className="badge ok">Paid</span> : b.due < today ? <span className="badge warn">Overdue</span> : <span className="badge">{relativeDay(today, b.due)}</span>}{" "}
                      {formatDate(b.due)} · {KIND_LABEL[b.kind]}
                      {b.repeat && ` · every ${b.repeat.everyMonths === 1 ? "month" : `${b.repeat.everyMonths} months`}${b.repeat.remaining ? `, ${b.repeat.remaining} left` : ""}`}
                      {!b.paidTxnId && state.plan && b.due >= state.plan.payday && " · after payday"}
                    </small>
                  </span>
                  <Money fils={b.amount} className="amt" />
                  {!b.paidTxnId && (
                    <span className="item-actions">
                      <button className="btn small primary" onClick={() => dispatch({ type: "payBill", billId: b.id, txnId: newId(), nextBillId: newId(), date: today }, `${b.name} paid. ${formatAed(b.amount)} left your balance and the bill is cleared.`)}>Mark paid</button>
                      <button className="btn small ghost" onClick={() => edit({ kind: "bill", item: b })} aria-label={`Edit ${b.name}`}>Edit</button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="inc-h">
          <div className="card-head">
            <h2 id="inc-h">Expected income</h2>
            <button className="btn small soft" onClick={() => edit({ kind: "income" })}>＋ Add</button>
          </div>
          {pending.length === 0 ? (
            <Empty emoji="🗓️" title="Nothing expected"><p>Add your salary or a freelance payment. We never count it until it lands.</p></Empty>
          ) : (
            <ul className="list">
              {pending.map((i) => (
                <li key={i.id} className="item">
                  <span className="icon" aria-hidden="true">💰</span>
                  <span className="grow"><b>{i.name}</b><small>Expected {formatDate(i.expected)} · not counted yet</small></span>
                  <Money fils={i.amount} className="amt" />
                  <span className="item-actions">
                    <button className="btn small primary" onClick={() => dispatch({ type: "receiveIncome", id: i.id, txnId: newId(), date: today }, `${i.name} received. ${formatAed(i.amount)} added to your balance. Remember to set your next payday.`)}>Received</button>
                    <button className="btn small ghost" onClick={() => edit({ kind: "income", item: i })} aria-label={`Edit ${i.name}`}>Edit</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <h3 style={{ margin: "22px 0 8px" }}>{monthLabel(month, "short")} at a glance</h3>
          <div className="breakdown">
            <div><span>Money in</span><Money fils={totals.moneyIn} /></div>
            <div><span>Money out</span><Money fils={totals.moneyOut} /></div>
          </div>
          {cats.length > 0 && (
            <ul className="list" aria-label="Spending by category" style={{ marginTop: 12 }}>
              {cats.map((c) => {
                const meta = CATEGORIES.find((x) => x.id === c.category)!;
                return (
                  <li key={c.category} style={{ padding: "8px 0" }}>
                    <div className="row between"><span>{meta.emoji} {meta.label}</span><Money fils={c.total} /></div>
                    <div className="bar" aria-hidden="true"><span style={{ width: `${Math.max(4, (c.total / maxCat) * 100)}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="budgets-h">
        <div className="card-head">
          <div><h2 id="budgets-h">Budgets</h2><p className="muted small" style={{ margin: "4px 0 0" }}>{monthLabel(monthOf(today))} so far, whichever month you&apos;re viewing</p></div>
          <div className="row">
            <button type="button" className="btn small soft" onClick={() => fin.ask("Review my spending")}>✦ Ask Fin to suggest</button>
            {Object.keys(state.budgets).length > 0 && (
              <button type="button" className="btn small ghost" onClick={() => { if (window.confirm("Clear all budgets?")) dispatch({ type: "setBudgets", budgets: {} }, "Budgets cleared."); }}>Clear</button>
            )}
          </div>
        </div>
        {budgetLines.length === 0 ? (
          <Empty emoji="🧮" title="No budgets yet"><p>Ask Fin to set budgets from your spending, or say “set dining budget to 400”.</p></Empty>
        ) : (
          <ul className="list">
            {budgetLines.map((l) => {
              const cat = CATEGORIES.find((c) => c.id === l.category)!;
              const pct = l.budget ? Math.min(100, Math.round((l.spent * 100) / l.budget)) : 0;
              const over = l.budget !== null && l.spent > l.budget;
              return (
                <li key={l.category} className="item">
                  <span className="icon" aria-hidden="true">{cat.emoji}</span>
                  <span className="grow">
                    <b>{cat.label}</b>
                    <small>
                      {formatAed(l.spent, { exact: true })}{l.budget !== null ? ` of ${formatAed(l.budget)}` : " · no budget"}
                      {over && <> · <span className="badge warn">{formatAed(l.spent - l.budget!, { exact: true })} over</span></>}
                    </small>
                    {l.budget !== null && (
                      <span className={`budget-bar ${over ? "over" : ""}`} role="progressbar" aria-label={`${cat.label} budget used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="ledger-h">
        <div className="card-head">
          <h2 id="ledger-h">Ledger · {monthLabel(month)}</h2>
          <div className="row">
            <button className="btn small soft" onClick={() => edit({ kind: "txn", direction: "in" })}>＋ Money in</button>
            <button className="btn small soft" onClick={() => edit({ kind: "txn", direction: "out" })}>＋ Expense</button>
          </div>
        </div>
        {ledger.length === 0 ? (
          <Empty emoji="📒" title="No transactions this month"><p>{isNow ? "Log spending as you go and your daily allowance stays honest." : "Pick another month from the menu at the top."}</p></Empty>
        ) : (
          <ul className="list">
            {ledger.map((t) => {
              const meta = CATEGORIES.find((c) => c.id === t.category);
              const editable = t.kind === "expense" || (t.kind === "income" && !t.refId);
              return (
                <li key={t.id} className="item">
                  <span className="icon" aria-hidden="true">{t.kind === "goal" ? "🎯" : t.kind === "adjustment" ? "⚖️" : t.amount > 0 ? "💰" : meta?.emoji}</span>
                  <span className="grow"><b>{t.note}</b><small>{formatDate(t.date, { weekday: true })} · {t.kind === "goal" ? "Goal" : t.kind === "adjustment" ? "Balance update" : t.kind === "household" ? "Household share" : t.kind === "bill" ? "Bill payment" : meta?.label}</small></span>
                  <Money fils={t.amount} sign exact className={`amt ${t.amount > 0 ? "in" : ""}`} />
                  {editable && <span className="item-actions"><button className="btn small ghost" onClick={() => edit({ kind: "txn", item: t })} aria-label={`Edit ${t.note}`}>Edit</button></span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
