"use client";

import { useId, useState } from "react";
import { useStore } from "@/lib/store";
import { previewPurchase } from "@/lib/finance";
import { formatAed, parseAed, type Fils } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { useEditor } from "./forms";
import { Petals } from "./ui";

export function BalanceCard({ compact = false }: { compact?: boolean }) {
  const { summary } = useStore();
  const edit = useEditor();
  return (
    <section className="card hero" aria-labelledby="bal-h">
      <Petals />
      <p className="eyebrow" id="bal-h">Available until payday</p>
      <p className="amount num" aria-live="polite">{formatAed(summary.available)}</p>
      {summary.expired ? (
        <div className="notice warn" style={{ background: "#fff" }} role="alert">
          <b>Your payday has passed.</b> Choose your next salary date so we can plan the days ahead.
          <div style={{ marginTop: 10 }}><button type="button" className="btn primary small" onClick={() => edit({ kind: "plan" })}>Set next payday</button></div>
        </div>
      ) : summary.available < 0 ? (
        <p>You&apos;re <b className="num">{formatAed(summary.shortfall)}</b> short before payday. Try moving a bill, or easing off protected cash for now.</p>
      ) : (
        <p>
          <b className="num">{formatAed(summary.perDay, { exact: true })}</b> a day for <b>{summary.days} {summary.days === 1 ? "day" : "days"}</b>
          <span className="muted"> · payday {summary.payday && formatDate(summary.payday, { weekday: true })}</span>
        </p>
      )}
      {!compact && (
        <div className="hero-stats">
          <div><span>Actual cash</span><b className="num">{formatAed(summary.actual)}</b></div>
          <div><span>Projected at payday</span><b className="num">{formatAed(summary.projected)}</b></div>
          <div><span>Protected</span><b className="num">{formatAed(summary.protectedCash)}</b></div>
        </div>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={() => edit({ kind: "plan" })}>Edit plan ↗</button>
        <button type="button" className="btn ghost" onClick={() => edit({ kind: "txn", direction: "out" })}>Log spending</button>
      </div>
    </section>
  );
}

/**
 * "Can I afford it?" — the hero interaction. Typing a price previews the result live,
 * without touching any records. Saving or buying are separate, explicit actions.
 */
export function AffordCard({ initialPrice }: { initialPrice?: Fils }) {
  const { summary, state } = useStore();
  const edit = useEditor();
  const id = useId();
  const [value, setValue] = useState(initialPrice != null ? String(initialPrice / 100) : "250");
  const [wishId, setWishId] = useState<string | null>(null);
  const parsed = parseAed(value);
  const preview = parsed.ok ? previewPurchase(summary, parsed.fils) : null;
  const wish = state.wishes.find((w) => w.id === wishId);
  return (
    <section className="card" aria-labelledby={`${id}-h`}>
      <div className="card-head">
        <h2 id={`${id}-h`}>Can I afford it?</h2>
        <span className="badge">Preview only</span>
      </div>
      <label htmlFor={`${id}-p`}>
        Price
        <div className="money-input" style={{ marginTop: 6 }}>
          <span aria-hidden="true">AED</span>
          <input id={`${id}-p`} inputMode="decimal" autoComplete="off" value={value}
            onChange={(e) => { setValue(e.target.value); setWishId(null); }}
            aria-invalid={!parsed.ok && value !== "" ? true : undefined} aria-describedby={`${id}-a`} style={{ fontSize: 22, fontWeight: 600 }} />
        </div>
      </label>
      {state.wishes.length > 0 && (
        <div className="chips" role="group" aria-label="Test a wish">
          {state.wishes.slice(0, 4).map((w) => (
            <button key={w.id} type="button" className="chip" aria-pressed={wishId === w.id}
              onClick={() => { setValue(String(w.amount / 100)); setWishId(w.id); }}>
              {w.emoji} {w.name}
            </button>
          ))}
        </div>
      )}
      <div id={`${id}-a`} aria-live="polite" className={`afford-answer ${preview && !preview.affordable ? "short" : ""}`}>
        {!parsed.ok ? (
          <span>{value === "" ? "Enter a price to see how it fits." : parsed.message}</span>
        ) : preview!.expired ? (
          <span>Your plan has ended. <button type="button" className="btn small" onClick={() => edit({ kind: "plan" })}>Set your next payday</button> to check a purchase.</span>
        ) : preview!.shortfall > 0 ? (
          <>
            <strong className="num">{formatAed(preview!.shortfall, { exact: true })} short</strong>
            <span>This would take you over your plan. It might be worth waiting until payday or saving it as a wish.</span>
          </>
        ) : (
          <>
            <strong className="num">{formatAed(preview!.remaining, { exact: true })} left</strong>
            <span>
              That&apos;s <b className="num">{formatAed(preview!.perDay, { exact: true })}</b> a day for {summary.days} {summary.days === 1 ? "day" : "days"}, down from {formatAed(summary.perDay, { exact: true })}.
            </span>
          </>
        )}
      </div>
      {preview && !preview.expired && (
        <div className="row" style={{ marginTop: 14 }}>
          {!wish && <button type="button" className="btn soft" onClick={() => edit({ kind: "wish", preset: { amount: parsed.ok ? parsed.fils : undefined } })}>Save to wishlist</button>}
          <button type="button" className="btn primary" onClick={() => edit({ kind: "txn", direction: "out", preset: { amount: parsed.ok ? parsed.fils : undefined, note: wish?.name, wishId: wish?.id } })}>
            {preview.shortfall > 0 ? "Buy anyway…" : "I bought it"}
          </button>
        </div>
      )}
    </section>
  );
}
