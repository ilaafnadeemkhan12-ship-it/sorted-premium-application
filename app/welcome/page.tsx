"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useStore } from "@/lib/store";
import { newId } from "@/lib/demo";
import { addDays, spendingDays } from "@/lib/dates";
import { formatAed, parseAed } from "@/lib/money";
import { dailyAllowance } from "@/lib/finance";
import type { Bill } from "@/lib/types";
import { MoneyField, Petals, Wordmark } from "@/components/ui";

interface Draft { id: string; name: string; amount: string; due: string }

export default function Welcome() {
  const { today, dispatch, startDemo, state } = useStore();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [balance, setBalance] = useState("");
  const [reserve, setReserve] = useState("");
  const [payday, setPayday] = useState("");
  const [bills, setBills] = useState<Draft[]>([]);
  const [error, setError] = useState<string | null>(null);

  const b = parseAed(balance, { allowZero: true });
  const r = parseAed(reserve || "0", { allowZero: true });
  const parsedBills = bills.map((d) => ({ d, p: parseAed(d.amount) }));
  const billTotal = parsedBills.filter((x) => x.p.ok && x.d.due < payday).reduce((s, x) => s + (x.p.ok ? x.p.fils : 0), 0);
  const available = b.ok && r.ok ? b.fils - r.fils - billTotal : 0;
  const days = payday ? spendingDays(today, payday) : 0;

  const next = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (step === 1 && !b.ok) return setError(b.message);
    if (step === 2 && !r.ok) return setError(r.message);
    if (step === 3 && (!payday || payday <= today)) return setError("Pick a salary date after today.");
    if (step === 4) {
      const bad = parsedBills.find((x) => !x.d.name.trim() || !x.p.ok || !x.d.due);
      if (bad) return setError(!bad.d.name.trim() ? "Give each commitment a name." : !bad.p.ok ? bad.p.message : "Add a due date.");
      return finish();
    }
    setStep(step + 1);
  };

  const finish = () => {
    if (!b.ok || !r.ok) return;
    const list: Bill[] = parsedBills.map(({ d, p }) => ({
      id: d.id, seriesId: d.id, name: d.name.trim(), amount: p.ok ? p.fils : 0, due: d.due, category: "housing", kind: "bill", repeat: null, paidTxnId: null,
    }));
    const ok = dispatch({ type: "onboard", mode: "local", plan: { openingBalance: b.fils, openingDate: today, protectedCash: r.fils, payday }, bills: list }, "You're all set. Here's what you can spend each day.");
    if (ok) router.replace("/");
  };

  if (step === 0) {
    return (
      <div className="grid" style={{ marginTop: 24, alignItems: "stretch" }}>
        <section className="card hero" style={{ minHeight: 360 }}>
          <Petals />
          <Wordmark size={54} />
          <h1 style={{ marginTop: 26, color: "#fff" }}>Your life, a little easier.</h1>
          <p style={{ maxWidth: "40ch", marginTop: 14 }}>Know exactly what you can spend until payday, in dirhams, with rent cheques, bills and goals already set aside.</p>
        </section>
        <section className="card" aria-labelledby="start-h">
          <h2 id="start-h">Let&apos;s get you sorted</h2>
          <p className="muted">Four quick questions. Takes about a minute. Nothing connects to your bank.</p>
          <div className="stack" style={{ marginTop: 18 }}>
            <button className="btn primary block" onClick={() => setStep(1)}>Start my plan</button>
            <button className="btn soft block" onClick={() => { startDemo(); router.replace("/"); }}>Explore a sample plan first</button>
          </div>
          <p className="muted small" style={{ marginTop: 16 }}>The sample uses made-up data and lives only in this browser. You can reset or delete it any time.</p>
          <p className="small" style={{ marginTop: 8 }}><Link href="/brand">Brand studio ↗</Link></p>
          {state.onboarded && <p className="small"><Link href="/">Back to my plan</Link></p>}
        </section>
      </div>
    );
  }

  return (
    <section className="card" style={{ maxWidth: 560, margin: "24px auto 0" }} aria-labelledby="step-h">
      <div className="steps" aria-hidden="true">{[1, 2, 3, 4].map((i) => <span key={i} className={i <= step ? "on" : ""} />)}</div>
      <p className="eyebrow">Step {step} of 4</p>
      <form onSubmit={next} noValidate>
        {step === 1 && (
          <>
            <h1 id="step-h" style={{ marginBottom: 14 }}>What&apos;s in your account today?</h1>
            <MoneyField label="Current balance" hint="Your main current account, as your bank app shows it." value={balance} onChange={setBalance} allowZero autoFocus error={error} />
          </>
        )}
        {step === 2 && (
          <>
            <h1 id="step-h" style={{ marginBottom: 14 }}>How much should stay untouched?</h1>
            <MoneyField label="Protected cash" hint="A cushion you never want to dip into. Zero is fine." value={reserve} onChange={setReserve} allowZero autoFocus error={error} />
          </>
        )}
        {step === 3 && (
          <>
            <h1 id="step-h" style={{ marginBottom: 14 }}>When is your next salary?</h1>
            <label>Next salary date<span className="hint">We count today and stop the day before payday, in Dubai time.</span>
              <input type="date" min={addDays(today, 1)} value={payday} onChange={(e) => setPayday(e.target.value)} autoFocus aria-invalid={!!error} />
            </label>
            {error && <p className="field-error" role="alert">{error}</p>}
          </>
        )}
        {step === 4 && (
          <>
            <h1 id="step-h" style={{ marginBottom: 6 }}>Anything unpaid before then?</h1>
            <p className="muted">Rent cheques, DEWA, school fees, instalments. We set these aside so you don&apos;t spend them by accident.</p>
            {bills.map((d, i) => (
              <fieldset key={d.id} style={{ border: "1px solid var(--line)", borderRadius: 18, padding: "14px 14px 0", margin: "0 0 12px" }}>
                <legend className="small" style={{ fontWeight: 700, padding: "0 6px" }}>Commitment {i + 1}</legend>
                <label>Name<input value={d.name} maxLength={80} onChange={(e) => setBills(bills.map((x) => (x.id === d.id ? { ...x, name: e.target.value } : x)))} placeholder="e.g. Rent cheque" /></label>
                <div className="form-grid">
                  <MoneyField label="Amount" value={d.amount} onChange={(v) => setBills(bills.map((x) => (x.id === d.id ? { ...x, amount: v } : x)))} />
                  <label>Due<input type="date" value={d.due} onChange={(e) => setBills(bills.map((x) => (x.id === d.id ? { ...x, due: e.target.value } : x)))} /></label>
                </div>
                <button type="button" className="btn small ghost" style={{ marginBottom: 12 }} onClick={() => setBills(bills.filter((x) => x.id !== d.id))}>Remove</button>
              </fieldset>
            ))}
            <button type="button" className="btn soft" onClick={() => setBills([...bills, { id: newId(), name: "", amount: "", due: addDays(today, 3) }])}>＋ Add a commitment</button>
            {error && <p className="field-error" role="alert">{error}</p>}
            <div className="notice" style={{ marginTop: 16 }} aria-live="polite">
              {available < 0
                ? <>You&apos;d be <b className="num">{formatAed(-available)}</b> short before payday. That&apos;s useful to know now, and we&apos;ll help you plan around it.</>
                : <>You&apos;ll have <b className="num">{formatAed(available)}</b> to spend: <b className="num">{formatAed(dailyAllowance(available, days), { exact: true })}</b> a day for {days} days.</>}
            </div>
          </>
        )}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={() => { setError(null); setStep(step - 1); }}>Back</button>
          <button type="submit" className="btn primary">{step === 4 ? "Finish" : "Continue"}</button>
        </div>
      </form>
    </section>
  );
}
