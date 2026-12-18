"use client";

import { useStore } from "@/lib/store";
import { goalProgress } from "@/lib/finance";
import { formatDate, daysBetween } from "@/lib/dates";
import { formatAed } from "@/lib/money";
import { GOAL_TYPES } from "@/lib/types";
import { useEditor } from "@/components/forms";
import { ConfirmButton, Empty, Money, Ring } from "@/components/ui";

export default function GoalsPage() {
  const { state, today, dispatch, summary } = useStore();
  const edit = useEditor();
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Goals</h1>
          <p className="muted">Savings, an emergency cushion, your wedding, or clearing a debt. Money you add leaves your spendable cash once and is never counted twice.</p>
        </div>
        <button className="btn primary" onClick={() => edit({ kind: "goal" })}>＋ New goal</button>
      </div>

      {state.goals.length === 0 ? (
        <section className="card">
          <Empty emoji="🎯" title="Pick your first goal"><p>Choose a starting point. You can rename it later.</p></Empty>
          <div className="row" style={{ justifyContent: "center" }}>
            {GOAL_TYPES.map((g) => <button key={g.id} className="btn soft" onClick={() => edit({ kind: "goal", type: g.id })}>{g.emoji} {g.label}</button>)}
          </div>
        </section>
      ) : (
        <div className="grid even">
          {state.goals.map((g, i) => {
            const p = goalProgress(g, state);
            const history = state.contributions.filter((c) => c.goalId === g.id).sort((a, b) => b.date.localeCompare(a.date));
            const months = g.targetDate ? Math.max(1, Math.ceil(daysBetween(today, g.targetDate) / 30)) : null;
            const typeLabel = GOAL_TYPES.find((t) => t.id === g.type)?.label;
            return (
              <section key={g.id} className="card" aria-labelledby={`g-${g.id}`}>
                <div className="row" style={{ alignItems: "flex-start", gap: 18 }}>
                  <Ring pct={p.pct} emoji={g.emoji} index={i} label={`${p.pct}% complete`} />
                  <div className="grow" style={{ flex: 1, minWidth: 160 }}>
                    <p className="eyebrow">{typeLabel}</p>
                    <h2 id={`g-${g.id}`}>{g.name}</h2>
                    <p style={{ marginTop: 6 }}>
                      <b>{formatAed(p.saved)}</b> {g.type === "debt" ? "paid" : "saved"} of {formatAed(g.target)}
                    </p>
                    {p.left === 0 ? (
                      <p className="badge ok">{g.type === "debt" ? "Debt cleared. Well done! 🎉" : "Goal reached! 🎉"}</p>
                    ) : (
                      <p className="muted small">
                        {formatAed(p.left)} to go
                        {months && g.targetDate && g.targetDate > today && ` · about ${formatAed(Math.ceil(p.left / months))} a month until ${formatDate(g.targetDate, { year: true })}`}
                      </p>
                    )}
                  </div>
                </div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn primary small" onClick={() => edit({ kind: "contribute", goal: g })} disabled={summary.expired}>
                    {g.type === "debt" ? "Record payment" : "Add money"}
                  </button>
                  <button className="btn small ghost" onClick={() => edit({ kind: "goal", item: g })}>Edit goal</button>
                </div>
                {history.length > 0 && (
                  <details style={{ marginTop: 14 }}>
                    <summary style={{ cursor: "pointer", fontWeight: 600 }}>Contributions ({history.length})</summary>
                    <ul className="list">
                      {history.map((c) => (
                        <li key={c.id} className="item">
                          <span className="grow"><b className="num">{formatAed(c.amount, { exact: true })}</b><small>{formatDate(c.date, { year: true })}</small></span>
                          <ConfirmButton confirmText={`Remove this ${formatAed(c.amount)} contribution? The money returns to your spendable balance if it was added since you started.`}
                            onConfirm={() => dispatch({ type: "deleteContribution", id: c.id }, "Contribution removed.")}>Remove</ConfirmButton>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            );
          })}
        </div>
      )}
      {summary.goalSaved > 0 && (
        <p className="muted small">Across all goals: <Money fils={summary.goalSaved} /> set aside. That money is no longer in your spendable balance.</p>
      )}
    </>
  );
}
