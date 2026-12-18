"use client";

import Link from "next/link";
import { useStore } from "@/lib/store";
import { myShare, shares, splitMembers } from "@/lib/finance";
import { formatDate, relativeDay } from "@/lib/dates";
import { formatAed } from "@/lib/money";
import { newId } from "@/lib/demo";
import { useEditor } from "@/components/forms";
import { Empty, Money } from "@/components/ui";

const SPLIT = { equal: "Split equally", proportional: "Split by income", custom: "Custom split" } as const;
const CONSENT = { pending: { label: "Invited · waiting", cls: "" }, accepted: { label: "Sharing", cls: "ok" }, declined: { label: "Declined", cls: "warn" } } as const;

export default function HouseholdPage() {
  const { state, today, dispatch } = useStore();
  const edit = useEditor();
  const me = state.members.find((m) => m.isMe);
  const people = splitMembers(state.members);

  if (!state.consent.householdSharing) {
    return (
      <>
        <div className="page-head"><div><h1>Household</h1><p className="muted">Share rent, groceries and bills with a partner or housemates. Only your share counts against your plan.</p></div></div>
        <section className="card" style={{ maxWidth: 640 }}>
          <h2>Before you share</h2>
          <ul style={{ paddingLeft: 18 }}>
            <li>Your balance, ledger, goals and wishes stay private. Nobody in your household can see them.</li>
            <li>Others only take part in a split after they agree.</li>
            <li>You can turn sharing off at any time in Settings.</li>
          </ul>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={() => dispatch({ type: "setConsent", consent: { householdSharing: true } }, "Household sharing is on. Your private money stays private.")}>I agree, turn on sharing</button>
            <Link className="btn ghost" href="/">Not now</Link>
          </div>
        </section>
      </>
    );
  }

  const setUpMe = () =>
    dispatch({ type: "saveMember", member: { id: newId(), name: "You", email: "", isMe: true, income: 0, consent: "accepted" } }, "Household created.");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Household</h1>
          <p className="muted">Shared costs with the people you live with. Only your share is set aside, and it&apos;s deducted once.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => (me ? edit({ kind: "member" }) : setUpMe())}>＋ Invite</button>
          <button className="btn primary" onClick={() => { if (!me) setUpMe(); edit({ kind: "shared" }); }}>＋ Shared cost</button>
        </div>
      </div>
      <div className="grid">
        <section className="card" aria-labelledby="costs-h">
          <h2 id="costs-h">Shared costs</h2>
          {state.shared.length === 0 ? (
            <Empty emoji="🏡" title="No shared costs yet"><p>Add rent, internet or a grocery kitty. Pick an equal, by-income or custom split.</p></Empty>
          ) : (
            <ul className="list">
              {[...state.shared].sort((a, b) => Number(!!a.paidTxnId) - Number(!!b.paidTxnId) || a.due.localeCompare(b.due)).map((c) => {
                const split = shares(c, state.members);
                const mine = myShare(c, state.members);
                return (
                  <li key={c.id} className="item">
                    <span className="icon" aria-hidden="true">🏡</span>
                    <span className="grow">
                      <b>{c.name}</b>
                      <small>
                        {c.paidTxnId ? <span className="badge ok">Your share paid</span> : c.due < today ? <span className="badge warn">Overdue</span> : <span className="badge">{relativeDay(today, c.due)}</span>}{" "}
                        {formatDate(c.due)} · {SPLIT[c.split]} · total {formatAed(c.amount)}
                        <br />
                        {people.map((p) => `${p.isMe ? "You" : p.name} ${formatAed(split.get(p.id) ?? 0, { exact: true })}`).join(" · ")}
                      </small>
                    </span>
                    <span className="amt"><small className="muted">Your share</small><br /><Money fils={mine} exact /></span>
                    {!c.paidTxnId && (
                      <span className="item-actions">
                        <button className="btn small primary" onClick={() => dispatch({ type: "payShare", costId: c.id, txnId: newId(), date: today }, `Your ${formatAed(mine, { exact: true })} share of ${c.name} is paid.`)}>Pay my share</button>
                        <button className="btn small ghost" onClick={() => edit({ kind: "shared", item: c })} aria-label={`Edit ${c.name}`}>Edit</button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="card" aria-labelledby="mem-h">
          <h2 id="mem-h">People</h2>
          {state.members.length === 0 ? (
            <Empty emoji="👋" title="Just you for now"><button className="btn primary small" onClick={setUpMe}>Set up my household</button></Empty>
          ) : (
            <ul className="list">
              {state.members.map((m) => (
                <li key={m.id} className="item">
                  <span className="icon" aria-hidden="true">{m.isMe ? "🙂" : "👤"}</span>
                  <span className="grow"><b>{m.isMe && m.name !== "You" ? `${m.name} (you)` : m.name}</b><small>{m.isMe ? "Owner · your data stays private" : m.email || "No email"}</small></span>
                  {!m.isMe && <span className={`badge ${CONSENT[m.consent].cls}`}>{CONSENT[m.consent].label}</span>}
                  <button className="btn small ghost" onClick={() => edit({ kind: "member", item: m })} aria-label={`Edit ${m.name}`}>Edit</button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small" style={{ marginTop: 12 }}>
            {state.mode === "cloud"
              ? "Invitees sign in with the invited email and accept themselves. You can't accept for them."
              : "On this device, you record each person's answer. With cloud sync, invitees accept for themselves."}
          </p>
        </section>
      </div>
    </>
  );
}
