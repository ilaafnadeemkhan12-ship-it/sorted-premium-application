"use client";

import Link from "next/link";
import { useStore } from "@/lib/store";
import { formatDate, monthLabel, monthOf, relativeDay } from "@/lib/dates";
import { useEditor } from "@/components/forms";
import { Empty } from "@/components/ui";

const KIND = { renewal: { label: "Renewal", emoji: "🔁" }, appointment: { label: "Appointment", emoji: "🩺" }, other: { label: "Other", emoji: "📌" } } as const;

export default function LifePage() {
  const { state, today, dispatch } = useStore();
  const edit = useEditor();
  const upcoming = state.events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const past = state.events.filter((e) => e.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const byMonth = new Map<string, typeof upcoming>();
  for (const e of upcoming) byMonth.set(monthOf(e.date), [...(byMonth.get(monthOf(e.date)) ?? []), e]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Life calendar</h1>
          <p className="muted">Visa and Emirates ID renewals, car registration, insurance and appointments, all in one calm list.</p>
        </div>
        <button className="btn primary" onClick={() => edit({ kind: "event" })}>＋ Add date</button>
      </div>
      {!state.consent.reminders && (
        <p className="notice">Reminders are off. <Link href="/settings">Turn them on in Settings</Link> if you&apos;d like a heads-up on your overview. We only remind you with your permission.</p>
      )}
      <section className="card" aria-label="Upcoming dates">
        {upcoming.length === 0 ? (
          <Empty emoji="📅" title="Nothing on the calendar"><p>Add your next renewal so it never sneaks up on you.</p><button className="btn primary small" onClick={() => edit({ kind: "event" })}>Add a date</button></Empty>
        ) : (
          [...byMonth.entries()].map(([m, events]) => (
            <div key={m}>
              <h3 className="cal-month">{monthLabel(m)}</h3>
              <ul className="list">
                {events.map((e) => (
                  <li key={e.id} className="item">
                    <span className="icon" aria-hidden="true">{KIND[e.kind].emoji}</span>
                    <span className="grow"><b>{e.title}</b><small>{formatDate(e.date, { weekday: true })} · {relativeDay(today, e.date)} · {KIND[e.kind].label}{e.notes && ` · ${e.notes}`}</small></span>
                    <span className="item-actions">
                      <button className="btn small ghost" aria-pressed={e.remind} disabled={!state.consent.reminders}
                        onClick={() => dispatch({ type: "saveEvent", event: { ...e, remind: !e.remind } }, e.remind ? "Reminder off." : `We'll remind you about ${e.title}.`)}
                        aria-label={`${e.remind ? "Turn off" : "Turn on"} reminder for ${e.title}`}>
                        {e.remind ? "🔔 On" : "🔕 Off"}
                      </button>
                      <button className="btn small ghost" onClick={() => edit({ kind: "event", item: e })} aria-label={`Edit ${e.title}`}>Edit</button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
      {past.length > 0 && (
        <details className="card" style={{ marginTop: 18 }}>
          <summary style={{ cursor: "pointer", fontWeight: 600 }}>Past dates ({past.length})</summary>
          <ul className="list">
            {past.map((e) => (
              <li key={e.id} className="item">
                <span className="grow"><b>{e.title}</b><small>{formatDate(e.date, { year: true })}</small></span>
                <button className="btn small ghost" onClick={() => edit({ kind: "event", item: e })}>Edit</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
