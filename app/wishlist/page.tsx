"use client";

import { useRouter } from "next/navigation";
import { useStore } from "@/lib/store";
import { previewPurchase } from "@/lib/finance";
import { formatAed } from "@/lib/money";
import { useEditor } from "@/components/forms";
import { Empty, Money } from "@/components/ui";

export default function WishlistPage() {
  const { state, summary } = useStore();
  const edit = useEditor();
  const router = useRouter();
  const wishes = [...state.wishes].sort((a, b) => a.amount - b.amount);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Wishlist</h1>
          <p className="muted">Things you&apos;d love, with no pressure. Test any of them against your plan. Testing never spends anything.</p>
        </div>
        <button className="btn primary" onClick={() => edit({ kind: "wish" })}>＋ Add a wish</button>
      </div>
      <section className="card">
        {wishes.length === 0 ? (
          <Empty emoji="🎁" title="Your wishlist is empty"><p>Add something you&apos;re thinking about, then check whether it fits before payday.</p></Empty>
        ) : (
          <ul className="list">
            {wishes.map((w) => {
              const p = previewPurchase(summary, w.amount);
              return (
                <li key={w.id} className="item">
                  <span className="icon" aria-hidden="true">{w.emoji}</span>
                  <span className="grow">
                    <b>{w.name}</b>
                    <small>
                      {p.expired ? "Set your next payday to test this" : p.affordable ? `Fits: ${formatAed(p.perDay, { exact: true })}/day left after` : `${formatAed(p.shortfall)} short this pay cycle`}
                    </small>
                  </span>
                  <Money fils={w.amount} className="amt" />
                  <span className="item-actions">
                    <button className="btn small soft" onClick={() => router.push(`/?price=${w.amount / 100}`)} aria-label={`Test ${w.name} in Can I afford it`}>Test</button>
                    <button className="btn small" onClick={() => edit({ kind: "txn", direction: "out", preset: { amount: w.amount, note: w.name, wishId: w.id } })} aria-label={`I bought ${w.name}`}>Bought</button>
                    <button className="btn small ghost" onClick={() => edit({ kind: "wish", item: w })} aria-label={`Edit ${w.name}`}>Edit</button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
