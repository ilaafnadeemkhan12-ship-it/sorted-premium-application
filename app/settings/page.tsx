"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { exportCsv, exportJson } from "@/lib/storage";
import { cloud } from "@/lib/cloud";
import { useFin } from "@/components/Fin";
import { formatAed, parseAed } from "@/lib/money";

function download(name: string, data: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function CloudCard() {
  const { state, dispatch, notify, setCloudStatus } = useStore();
  const [email, setEmail] = useState("");
  const [signedIn, setSignedIn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    cloud.email().then(setSignedIn).catch(() => setSignedIn(null));
  }, []);

  if (!cloud.configured) {
    return (
      <section className="card" aria-labelledby="cloud-h">
        <h2 id="cloud-h">Cloud sync</h2>
        <p className="muted">Not set up on this copy of sorted. Everything stays in this browser. To sync across devices, connect a Supabase project (see the README). No bank connections are ever made.</p>
      </section>
    );
  }
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await cloud.signIn(email);
      notify("Check your inbox for a sign-in link.", "ok");
    } catch (err) {
      notify((err as Error).message, "error");
    }
    setBusy(false);
  };
  const connect = async () => {
    setBusy(true);
    try {
      const remote = await cloud.load(state.theme);
      if (remote) {
        dispatch({ type: "replace", state: remote }, "Loaded your synced plan.");
      } else if (state.mode !== "demo" && window.confirm("Copy the plan on this device into your account?")) {
        await cloud.uploadAll(state);
        dispatch({ type: "replace", state: { ...state, mode: "cloud" } }, "Your plan is now synced.");
      }
      setCloudStatus("");
    } catch (err) {
      notify((err as Error).message, "error");
    }
    setBusy(false);
  };
  return (
    <section className="card" aria-labelledby="cloud-h">
      <h2 id="cloud-h">Cloud sync</h2>
      {signedIn ? (
        <>
          <p>Signed in as <b>{signedIn}</b>. {state.mode === "cloud" ? "This device is syncing." : "This device isn't syncing yet."}</p>
          <div className="row">
            {state.mode !== "cloud" && <button className="btn primary" disabled={busy} onClick={connect}>Sync this device</button>}
            <button className="btn" onClick={async () => { await cloud.signOut(); setSignedIn(null); dispatch({ type: "replace", state: { ...state, mode: "local" } }, "Signed out. Your data on this device is kept."); }}>Sign out</button>
          </div>
        </>
      ) : (
        <form onSubmit={send} noValidate>
          <p className="muted">Sign in with a one-time email link. Your private data is protected by per-user row policies.</p>
          <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
          <button className="btn primary" disabled={busy || !email}>Email me a link</button>
        </form>
      )}
    </section>
  );
}

export default function SettingsPage() {
  const { state, dispatch, startDemo, startFresh, eraseEverything, notify } = useStore();
  const fin = useFin();
  const [income, setIncome] = useState("");
  const [aiServerOn, setAiServerOn] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/fin").then((r) => r.json()).then((d) => live && setAiServerOn(Boolean(d.enabled))).catch(() => {});
    return () => { live = false; };
  }, []);
  const router = useRouter();
  const stamp = new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings & privacy</h1>
          <p className="muted">You&apos;re in control: what&apos;s shared, what reminds you, and where your data lives.</p>
        </div>
      </div>
      <div className="grid even">
        <section className="card" aria-labelledby="consent-h">
          <h2 id="consent-h">Permissions</h2>
          <label className="check">
            <input type="checkbox" checked={state.consent.reminders} onChange={(e) => dispatch({ type: "setConsent", consent: { reminders: e.target.checked } }, e.target.checked ? "Reminders allowed. Choose which dates to be reminded about in Life." : "Reminders off. We've switched off every reminder.")} />
            <span>Allow reminders<span className="hint">Shown in the app for dates you choose. Turning this off switches every reminder off.</span></span>
          </label>
          <label className="check">
            <input type="checkbox" checked={state.consent.householdSharing} onChange={(e) => dispatch({ type: "setConsent", consent: { householdSharing: e.target.checked } }, e.target.checked ? "Household sharing on." : "Household sharing off. Shared costs are hidden from your plan's people list.")} />
            <span>Allow household sharing<span className="hint">Lets you invite people to split shared costs. Your private balance, ledger, goals and wishes are never shared.</span></span>
          </label>
        </section>

        <section className="card" aria-labelledby="fin-h">
          <h2 id="fin-h"><span aria-hidden="true" style={{ color: "var(--accent)" }}>✦</span> Fin assistant</h2>
          <p className="muted small">Fin reads what you type, say or paste, and suggests changes. Nothing is saved until you press Confirm. Fin can&apos;t see other apps or your bank: to log bank alerts, copy the SMS or notification and paste it into Fin.</p>
          <label className="check">
            <input type="checkbox" checked={state.consent.voice} onChange={(e) => dispatch({ type: "setConsent", consent: { voice: e.target.checked } }, e.target.checked ? "Voice on. Use the mic in Fin, or switch on “Listen for Hi Fin”." : "Voice off. Fin stopped listening.")} disabled={!fin.speech} />
            <span>Allow voice<span className="hint">{fin.speech ? "Uses your browser's speech recognition, which may send audio to its provider (for example Google in Chrome). sorted. never stores audio. The “Hi Fin” listener only runs while you switch it on, in that tab." : "Your browser doesn't support speech recognition. Typing “Hi Fin…” works the same."}</span></span>
          </label>
          {fin.aiEnabled || state.consent.ai || aiServerOn ? (
            <label className="check">
              <input type="checkbox" checked={state.consent.ai} onChange={(e) => dispatch({ type: "setConsent", consent: { ai: e.target.checked } }, e.target.checked ? "Fin will use Claude to understand messages." : "Fin understands messages on this device only.")} />
              <span>Use Claude to understand messages<span className="hint">Sends your message and a summary (available amount, bill names and dates, budgets, goal names) to Anthropic&apos;s API through this app&apos;s server. No transaction list, no household members. Changes still need your Confirm.</span></span>
            </label>
          ) : (
            <p className="muted small">AI understanding is off on this server. Fin&apos;s on-device understanding handles amounts, dates, bills, SMS and savings plans.</p>
          )}
          <form className="row" style={{ alignItems: "flex-end" }} onSubmit={(e) => { e.preventDefault(); const p = parseAed(income); if (p.ok) dispatch({ type: "setMonthlyIncome", amount: p.fils }, "Monthly income saved for planning."); else notify(p.message, "error"); }}>
            <label style={{ flex: "1 1 200px" }}>Usual monthly take-home pay<span className="hint">Used only for savings plans. {state.advisor.monthlyIncome ? `Now ${formatAed(state.advisor.monthlyIncome)}.` : "Not set: Fin estimates from your history."}</span>
              <input inputMode="decimal" value={income} onChange={(e) => setIncome(e.target.value)} placeholder="e.g. 14,500" />
            </label>
            <button className="btn" type="submit">Save</button>
            {state.advisor.monthlyIncome && <button className="btn ghost" type="button" onClick={() => dispatch({ type: "setMonthlyIncome", amount: null }, "Monthly income cleared.")}>Clear</button>}
          </form>
          {state.finDismissed.length > 0 && (
            <button type="button" className="btn small ghost" style={{ marginTop: 12 }} onClick={() => dispatch({ type: "replace", state: { ...state, finDismissed: [] } }, "Fin will show dismissed reminders again.")}>Show {state.finDismissed.length} dismissed reminders again</button>
          )}
        </section>

        <section className="card" aria-labelledby="data-h">
          <h2 id="data-h">Your data</h2>
          <p className="muted small">{state.mode === "demo" ? "You're exploring a sample plan. All names and numbers are made up." : "Your plan is saved in this browser" + (state.mode === "cloud" ? " and synced to your account." : " only.")}</p>
          <div className="row">
            <button className="btn" onClick={() => { download(`sorted-export-${stamp}.json`, exportJson(state), "application/json"); notify("Export downloaded.", "ok"); }}>Export all (JSON)</button>
            <button className="btn" onClick={() => { download(`sorted-ledger-${stamp}.csv`, exportCsv(state), "text/csv"); notify("Ledger downloaded.", "ok"); }}>Ledger (CSV)</button>
          </div>
          <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "18px 0" }} />
          <div className="row">
            {state.mode === "demo" && (
              <button className="btn" onClick={() => { if (window.confirm("Reset the sample plan to its original numbers?")) startDemo(); }}>Reset sample plan</button>
            )}
            <button className="btn" onClick={() => { if (window.confirm("Start fresh with an empty plan? Your current data on this device will be cleared.")) { startFresh(); router.push("/welcome"); } }}>Start fresh</button>
            <button className="btn danger" onClick={async () => {
              if (!window.confirm("Permanently delete all your sorted data from this device" + (state.mode === "cloud" ? " and your account" : "") + "? This can't be undone.")) return;
              if (state.mode === "cloud") {
                try { await cloud.deleteAccount(); } catch (err) { notify(`Couldn't delete your account: ${(err as Error).message}`, "error"); return; }
              }
              eraseEverything();
              router.push("/welcome");
            }}>Delete everything</button>
          </div>
        </section>
      </div>
      <CloudCard />
    </>
  );
}
