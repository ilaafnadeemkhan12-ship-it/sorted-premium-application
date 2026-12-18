"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useStore } from "@/lib/store";
import { goalProgress, myShare } from "@/lib/finance";
import { addDays, formatDate, relativeDay } from "@/lib/dates";
import { formatAed, parseAed } from "@/lib/money";
import { AffordCard, BalanceCard } from "@/components/Hero";
import { useEditor } from "@/components/forms";
import { Empty, Ring } from "@/components/ui";
import { FinBanner } from "@/components/Fin";

function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Dubai" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function Overview() {
  const { state, today, summary } = useStore();
  const edit = useEditor();
  const params = useSearchParams();
  const priceParam = params.get("price");
  const parsed = priceParam ? parseAed(priceParam) : null;
  const horizon = addDays(today, 14);

  type Upcoming = { id: string; title: string; date: string; meta: string; href: string; emoji: string };
  const upcoming: Upcoming[] = [
    ...state.bills.filter((b) => !b.paidTxnId && b.due <= horizon).map((b) => ({ id: b.id, title: b.name, date: b.due, meta: formatAed(b.amount), href: "/money", emoji: b.kind === "rent_cheque" ? "🏠" : b.kind === "instalment" ? "📆" : "🧾" })),
    ...state.shared.filter((c) => !c.paidTxnId && c.due <= horizon).map((c) => ({ id: c.id, title: c.name, date: c.due, meta: `Your share ${formatAed(myShare(c, state.members))}`, href: "/household", emoji: "🏡" })),
    ...state.events.filter((e) => e.date >= today && e.date <= horizon && (e.remind || e.date <= addDays(today, 7))).map((e) => ({ id: e.id, title: e.title, date: e.date, meta: e.remind ? "🔔 Reminder on" : e.kind === "renewal" ? "Renewal" : "Appointment", href: "/life", emoji: "📅" })),
    ...state.owed.filter((o) => !o.receivedTxnId && o.due <= horizon).map((o) => ({ id: o.id, title: `${o.from} owes you`, date: o.due, meta: formatAed(o.amount), href: "/owed", emoji: "🤝" })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const goals = state.goals.slice(0, 4);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">{formatDate(today, { weekday: true, year: true })}</p>
          <h1>{greeting()}, your day is sorted<span className="dot">.</span></h1>
        </div>
      </div>
      <div className="grid">
        <BalanceCard />
        <AffordCard key={priceParam ?? "default"} initialPrice={parsed && parsed.ok ? parsed.fils : undefined} />
      </div>
      <FinBanner />
      <div className="grid even">
        <section className="card" aria-labelledby="goals-h">
          <div className="card-head">
            <h2 id="goals-h">Goals</h2>
            <Link className="btn small soft" href="/goals">All goals</Link>
          </div>
          {goals.length === 0 ? (
            <Empty emoji="🌱" title="No goals yet"><p>Start with a small emergency fund. Even AED 100 a month adds up.</p><button className="btn primary small" onClick={() => edit({ kind: "goal", type: "emergency" })}>Create a goal</button></Empty>
          ) : (
            <div className="rings">
              {goals.map((g, i) => {
                const p = goalProgress(g, state);
                return (
                  <button key={g.id} type="button" className="ring-card" onClick={() => edit({ kind: "contribute", goal: g })} aria-label={`${g.name}: ${p.pct}% of ${formatAed(g.target)}. Add money`}>
                    <Ring pct={p.pct} emoji={g.emoji} index={i} label={`${p.pct}%`} />
                    <b>{g.name}</b><br />
                    <small className="muted">{formatAed(p.saved)} of {formatAed(g.target)}</small>
                  </button>
                );
              })}
            </div>
          )}
        </section>
        <section className="card" aria-labelledby="soon-h">
          <div className="card-head">
            <h2 id="soon-h">Coming up</h2>
            <span className="muted small">Next 14 days</span>
          </div>
          {upcoming.length === 0 ? (
            <Empty emoji="🌤️" title="Nothing due"><p>A clear fortnight. Enjoy it.</p></Empty>
          ) : (
            <ul className="list">
              {upcoming.slice(0, 7).map((u) => (
                <li key={u.id} className="item">
                  <span className="icon" aria-hidden="true">{u.emoji}</span>
                  <span className="grow"><b>{u.title}</b><small>{u.date < today ? <span className="badge warn">Overdue</span> : relativeDay(today, u.date)} · {u.meta}</small></span>
                  <Link className="btn small ghost" href={u.href} aria-label={`Open ${u.title}`}>Open ↗</Link>
                </li>
              ))}
            </ul>
          )}
          {summary.pendingIncome > 0 && <p className="muted small" style={{ marginTop: 10 }}>Expected income of {formatAed(summary.pendingIncome)} isn&apos;t counted until it arrives.</p>}
        </section>
      </div>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Overview />
    </Suspense>
  );
}
