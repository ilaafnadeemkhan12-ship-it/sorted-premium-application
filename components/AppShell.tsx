"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { StoreProvider, useStore } from "@/lib/store";
import { monthLabel, monthOf, monthRange } from "@/lib/dates";
import { EditorProvider, useEditor } from "./forms";
import { Toasts, Wordmark } from "./ui";
import { FinLauncher, FinProvider } from "./Fin";

export const NAV = [
  { href: "/", label: "Overview" },
  { href: "/money", label: "Money" },
  { href: "/goals", label: "Goals" },
  { href: "/life", label: "Life" },
  { href: "/owed", label: "Money owed" },
  { href: "/wishlist", label: "Wishlist" },
  { href: "/household", label: "Household" },
  { href: "/settings", label: "Settings" },
];

const OPEN_ROUTES = ["/welcome", "/brand"];

function Frame({ children }: { children: ReactNode }) {
  const { ready, state, month, setMonth, today, persisted, toasts, cloudStatus } = useStore();
  const edit = useEditor();
  const path = usePathname();
  const router = useRouter();
  const needsOnboarding = ready && !state.onboarded && !OPEN_ROUTES.includes(path);

  useEffect(() => {
    if (needsOnboarding) router.replace("/welcome");
  }, [needsOnboarding, router]);

  if (!ready || needsOnboarding) {
    return (
      <div className="loading" aria-busy="true">
        <Wordmark size={40} />
        <span className="visually-hidden">Loading your plan</span>
      </div>
    );
  }

  const status =
    cloudStatus ||
    (!persisted
      ? "Storage unavailable. Changes last until you close this tab."
      : state.mode === "demo"
        ? "Sample plan with made-up data · saved in this browser only"
        : state.mode === "cloud"
          ? "Synced to your account"
          : "Saved in this browser only");

  return (
    <div className={`shell ${toasts.length ? "has-toast" : ""}`}>
      <a href="#main" className="skip">Skip to content</a>
      <header className="top">
        <Link href="/" aria-label="sorted. home" style={{ textDecoration: "none" }}><Wordmark /></Link>
        {state.onboarded && path !== "/welcome" && (
          <div className="top-actions">
            <label className="visually-hidden" htmlFor="month">Month</label>
            <select id="month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: "auto", marginTop: 0, minHeight: 44 }}>
              {monthRange(monthOf(today)).map((m) => (
                <option key={m} value={m}>{monthLabel(m, "short")}{m === monthOf(today) ? " · now" : ""}</option>
              ))}
            </select>
            <Link className="btn" href="/brand">✳ Brand studio</Link>
          </div>
        )}
      </header>
      {state.onboarded && path !== "/welcome" && (
        <nav className="nav" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}>{n.label}</Link>
          ))}
        </nav>
      )}
      <main id="main" key={path} tabIndex={-1} style={{ outline: "none" }}>{children}</main>
      <footer className="footer">
        <span role="status">{status}</span>
        <span>No bank connections. No charges. <Link href="/settings">Export or delete your data</Link></span>
      </footer>
      {state.onboarded && path !== "/welcome" && (
        <div className="fabs">
          <FinLauncher />
          <button type="button" className="btn primary fab" onClick={() => edit({ kind: "quick" })} aria-haspopup="dialog">＋ Quick add</button>
        </div>
      )}
      <Toasts />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <StoreProvider>
      <EditorProvider>
        <FinProvider>
          <Frame>{children}</Frame>
        </FinProvider>
      </EditorProvider>
    </StoreProvider>
  );
}
