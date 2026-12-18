"use client";

import Link from "next/link";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { THEMES } from "@/lib/types";
import { buildBrief } from "@/lib/brief";
import { Petals, Ring, Wordmark } from "@/components/ui";

export default function BrandPage() {
  const { state, dispatch, notify } = useStore();
  const [copied, setCopied] = useState(false);
  const [name, ink, accent, canvas, tint] = THEMES[state.theme];
  const brief = buildBrief(state.theme);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brief);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      notify("Couldn't copy automatically. Select the text and copy it manually.", "error");
    }
  };
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([brief], { type: "text/plain" }));
    a.download = "Sorted-Claude.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Brand studio</p>
          <h1>Your life, a little easier<span className="dot">.</span></h1>
        </div>
        {!state.onboarded && <Link className="btn" href="/welcome">← Back</Link>}
      </div>
      <div className="grid">
        <section className="card" aria-labelledby="pal-h">
          <Wordmark size={64} />
          <p className="muted" style={{ marginTop: 10 }}>A lowercase Arial Bold wordmark with a coloured period.</p>
          <h2 id="pal-h" style={{ marginTop: 18 }}>Palette</h2>
          <p className="muted small">Pick a palette. It applies across the whole app straight away.</p>
          <div className="grid three" style={{ margin: "12px 0 6px" }}>
            {THEMES.map(([n, ...cs], i) => (
              <button key={n} type="button" className="theme-option" aria-pressed={state.theme === i} onClick={() => dispatch({ type: "setTheme", theme: i }, `${n} applied.`)}>
                <span className="dots" aria-hidden="true">{cs.map((c) => <span key={c} style={{ background: c }} />)}</span>
                <b>{n}</b>
              </button>
            ))}
          </div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 10, marginTop: 14 }}>
            {[["Ink", ink], ["Accent", accent], ["Canvas", canvas], ["Tint", tint]].map(([l, c]) => (
              <div key={l}><div className="swatch" style={{ background: c }} /><small><b>{l}</b><br /><span className="num">{c}</span></small></div>
            ))}
          </div>
          <h2 style={{ marginTop: 22 }}>Type</h2>
          <p style={{ fontFamily: "var(--serif)", fontSize: 36, lineHeight: 1.1, margin: "8px 0" }}>Georgia Regular for headings</p>
          <p>Segoe UI with Arial fallback for body text at 15–16px, with <span className="num">tabular numbers: 1,234.50</span>.</p>
          <h2 style={{ marginTop: 22 }}>Voice</h2>
          <p>Gentle and specific. Say what happened and what&apos;s next: “DEWA paid. AED 500 left your balance and the bill is cleared.” Never shame and never alarm.</p>
        </section>
        <div className="stack">
          <section className="card hero" aria-label={`${name} preview`}>
            <Petals />
            <p className="eyebrow">Preview · {name}</p>
            <p className="amount num">AED 1,000</p>
            <p><b className="num">AED 76.92</b> a day for 13 days</p>
            <div className="row"><span className="btn">Edit plan ↗</span><span className="btn ghost">Log spending</span></div>
          </section>
          <section className="card">
            <div className="rings">
              {[["💍", 42], ["🌴", 64], ["✨", 30]].map(([e, p], i) => (
                <div key={i} style={{ textAlign: "center" }}><Ring pct={p as number} emoji={e as string} index={i} label={`Sample goal ${p}%`} /></div>
              ))}
            </div>
          </section>
          <section className="card" aria-labelledby="brief-h">
            <h2 id="brief-h">Build with Claude</h2>
            <p className="muted small">The development brief, updated with your selected palette.</p>
            <label className="visually-hidden" htmlFor="brief">Claude prompt</label>
            <textarea id="brief" className="brief" readOnly value={brief} />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={copy}>{copied ? "Copied ✓" : "Copy prompt"}</button>
              <button className="btn" onClick={save}>Save prompt</button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
