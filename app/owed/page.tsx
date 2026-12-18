"use client";

import { useState } from "react";
import { useStore } from "@/lib/store";
import { formatDate, relativeDay } from "@/lib/dates";
import { formatAed } from "@/lib/money";
import { newId } from "@/lib/demo";
import { kindLabel } from "@/lib/reducer";
import type { Owed } from "@/lib/types";
import { useEditor } from "@/components/forms";
import { Empty, Money } from "@/components/ui";

function Draft({ o }: { o: Owed }) {
  const { dispatch, notify } = useStore();
  const [text, setText] = useState(o.draft);
  const dirty = text !== o.draft;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      notify("Draft copied. Paste it into WhatsApp or email.", "ok");
    } catch {
      notify("Couldn't copy automatically. Select the text and copy it manually.", "error");
    }
  };
  return (
    <div style={{ marginTop: 10 }}>
      <label>
        Follow-up draft
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} style={{ minHeight: 150 }} />
      </label>
      <div className="row">
        <button className="btn small soft" onClick={copy}>Copy draft</button>
        {dirty && <button className="btn small" onClick={() => dispatch({ type: "saveOwed", owed: { ...o, draft: text } }, "Draft saved.")}>Save draft</button>}
        {o.status === "waiting" && <button className="btn small ghost" onClick={() => dispatch({ type: "saveOwed", owed: { ...o, draft: text, status: "followed_up" } }, `Marked as followed up with ${o.from}.`)}>I&apos;ve followed up</button>}
      </div>
    </div>
  );
}

export default function OwedPage() {
  const { state, today, dispatch } = useStore();
  const edit = useEditor();
  const open = state.owed.filter((o) => !o.receivedTxnId).sort((a, b) => a.due.localeCompare(b.due));
  const done = state.owed.filter((o) => o.receivedTxnId);
  const total = open.reduce((s, o) => s + o.amount, 0);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Money owed to you</h1>
          <p className="muted">Refunds, security deposits and work reimbursements. Tracked here, and only added to your balance when they arrive.</p>
        </div>
        <button className="btn primary" onClick={() => edit({ kind: "owed" })}>＋ Track money owed</button>
      </div>
      {open.length > 0 && <p className="notice"><b className="num">{formatAed(total)}</b> on its way to you across {open.length} {open.length === 1 ? "item" : "items"}, not counted in your plan.</p>}
      {open.length === 0 ? (
        <section className="card"><Empty emoji="🤝" title="Nobody owes you anything"><p>When you&apos;re waiting on a refund or deposit, add it here with a due date and we&apos;ll help you follow up.</p></Empty></section>
      ) : (
        <div className="grid even">
          {open.map((o) => (
            <section key={o.id} className="card" aria-labelledby={`o-${o.id}`}>
              <div className="card-head">
                <div>
                  <p className="eyebrow">{kindLabel(o.kind)}</p>
                  <h2 id={`o-${o.id}`}>{o.from}</h2>
                </div>
                <Money fils={o.amount} className="amt" />
              </div>
              <p className="small">
                {o.due < today ? <span className="badge warn">Overdue {relativeDay(today, o.due)}</span> : <span className="badge">Due {relativeDay(today, o.due)}</span>}{" "}
                {formatDate(o.due, { year: true })} · {o.status === "followed_up" ? <span className="badge ok">Followed up</span> : "Waiting"}
              </p>
              <Draft o={o} key={o.draft} />
              <div className="row" style={{ marginTop: 12 }}>
                <button className="btn primary small" onClick={() => dispatch({ type: "receiveOwed", id: o.id, txnId: newId(), date: today }, `${formatAed(o.amount)} from ${o.from} received and added to your balance.`)}>Mark received</button>
                <button className="btn small ghost" onClick={() => edit({ kind: "owed", item: o })}>Edit</button>
              </div>
            </section>
          ))}
        </div>
      )}
      {done.length > 0 && (
        <details className="card" style={{ marginTop: 18 }}>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Received ({done.length})</summary>
          <ul className="list">
            {done.map((o) => (
              <li key={o.id} className="item"><span className="grow"><b>{o.from}</b><small>{kindLabel(o.kind)} · received</small></span><Money fils={o.amount} className="amt in" /></li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
