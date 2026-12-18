"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { formatAed, parseAed, type Fils } from "@/lib/money";
import { useStore } from "@/lib/store";

/** The twelve-petal line motif from the brand. Decorative only. */
export function Petals({ className = "petals" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      {Array.from({ length: 12 }, (_, i) => (
        <ellipse key={i} cx="100" cy="56" rx="17" ry="44" transform={`rotate(${i * 30} 100 100)`} stroke="currentColor" strokeWidth="2.5" fill="none" />
      ))}
    </svg>
  );
}

export function Wordmark({ size }: { size?: number }) {
  return (
    <span className="wordmark" style={size ? { fontSize: size, letterSpacing: -size * 0.055 } : undefined}>
      sorted<i>.</i>
    </span>
  );
}

const RING_COLORS = ["var(--accent)", "#3f9f86", "#8c74d6", "#d99a1e"];

export function Ring({ pct, emoji, index = 0, label }: { pct: number; emoji: string; index?: number; label: string }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  return (
    <div className="ring" role="img" aria-label={label}>
      <svg viewBox="0 0 104 104">
        <circle className="track" cx="52" cy="52" r={r} fill="none" strokeWidth="10" />
        <circle className="value" cx="52" cy="52" r={r} fill="none" strokeWidth="10" strokeLinecap="round" stroke={RING_COLORS[index % 4]} strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, pct) / 100)} />
      </svg>
      <div className="center" aria-hidden="true">
        <div>
          <span>{emoji}</span>
          <br />
          <b>{pct}%</b>
        </div>
      </div>
    </div>
  );
}

/** Accessible modal built on <dialog>: focus is trapped, Escape closes, focus returns on close. */
export function Sheet({ open, onClose, title, children, description }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={`${id}-t`}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="sheet-body">
          <div className="sheet-head">
            <div>
              <h2 id={`${id}-t`}>{title}</h2>
              {description && <p className="muted small" style={{ margin: "6px 0 0" }}>{description}</p>}
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** AED input that validates to integer fils and reports a friendly error. */
export function MoneyField({ label, value, onChange, hint, error, allowZero, autoFocus, name }: {
  label: string; value: string; onChange: (v: string) => void; hint?: string; error?: string | null; allowZero?: boolean; autoFocus?: boolean; name?: string;
}) {
  const id = useId();
  const parsed = value === "" ? null : parseAed(value, { allowZero });
  const message = error ?? (parsed && !parsed.ok ? parsed.message : null);
  return (
    <label htmlFor={id}>
      {label}
      {hint && <span className="hint">{hint}</span>}
      <div className="money-input" style={{ marginTop: 6 }}>
        <span aria-hidden="true">AED</span>
        <input
          id={id}
          name={name}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${id}-e` : undefined}
          placeholder="0.00"
        />
      </div>
      {message && <span className="field-error" id={`${id}-e`} role="alert">{message}</span>}
    </label>
  );
}

/** Parse a money field for submit. Returns fils or null (and the caller shows the field error). */
export function filsOrNull(value: string, allowZero = false): Fils | null {
  const r = parseAed(value, { allowZero });
  return r.ok ? r.fils : null;
}

export function Money({ fils, exact, sign, className }: { fils: Fils; exact?: boolean; sign?: boolean; className?: string }) {
  return <span className={`num ${className ?? ""}`}>{formatAed(fils, { exact, sign })}</span>;
}

export function Empty({ emoji, title, children }: { emoji: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="emoji" aria-hidden="true">{emoji}</span>
      <h3 style={{ marginBottom: 6, color: "var(--ink)" }}>{title}</h3>
      {children}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="label">
      <span id={`seg-${label}`}>{label}</span>
      <div className="segmented" role="group" aria-labelledby={`seg-${label}`} style={{ marginTop: 6 }}>
        {options.map((o) => (
          <button type="button" key={o.id} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.label}</button>
        ))}
      </div>
    </div>
  );
}

export function Toasts() {
  const { toasts, dismiss, undo, canUndo } = useStore();
  return (
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone === "error" ? "error" : ""}`} role={t.tone === "error" ? "alert" : "status"}>
          <p>{t.message}</p>
          {t.undo && canUndo && <button type="button" onClick={undo}>Undo</button>}
          <button type="button" className="x" aria-label="Dismiss message" onClick={() => dismiss(t.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}

export function ConfirmButton({ children, confirmText, onConfirm, className = "btn danger small" }: { children: ReactNode; confirmText: string; onConfirm: () => void; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => { if (window.confirm(confirmText)) onConfirm(); }}>
      {children}
    </button>
  );
}
