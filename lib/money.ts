/**
 * All money in Sorted is stored as integer fils (1 AED = 100 fils).
 * Floating point is only ever used for display, never for arithmetic.
 */
export type Fils = number;

export const MAX_FILS = 99_999_999_999; // AED 999,999,999.99

export class MoneyError extends Error {}

/** True when the value is a safe integer number of fils. */
export function isFils(value: unknown): value is Fils {
  return typeof value === "number" && Number.isSafeInteger(value);
}

export type ParseResult = { ok: true; fils: Fils } | { ok: false; message: string };

/**
 * Parse user input such as "1,250.5" or "AED 99" into fils without floating point.
 * Rejects negatives, more than two decimals, empty strings and absurd values.
 */
export function parseAed(input: string, opts: { allowZero?: boolean } = {}): ParseResult {
  const raw = String(input ?? "")
    .replace(/aed/gi, "")
    .replace(/[,\s]/g, "")
    .trim();
  if (raw === "") return { ok: false, message: "Enter an amount in AED." };
  if (raw.startsWith("-")) return { ok: false, message: "Amounts can't be negative." };
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(raw) ?? /^()\.(\d{1,2})$/.exec(raw);
  if (!match) {
    if (/^\d*\.\d{3,}$/.test(raw)) return { ok: false, message: "Use up to two decimal places." };
    return { ok: false, message: "Enter a number, like 250 or 99.50." };
  }
  const whole = match[1] === "" ? 0 : Number(match[1]);
  const frac = Number((match[2] ?? "").padEnd(2, "0") || "0");
  const fils = whole * 100 + frac;
  if (!Number.isSafeInteger(fils) || fils > MAX_FILS) {
    return { ok: false, message: "That amount is too large." };
  }
  if (fils === 0 && !opts.allowZero) return { ok: false, message: "Enter an amount above zero." };
  return { ok: true, fils };
}

/** Require a non-negative integer of fils (or positive when `positive`). */
export function assertFils(value: number, label = "Amount", positive = true): Fils {
  if (!isFils(value)) throw new MoneyError(`${label} must be a whole number of fils.`);
  if (value < 0) throw new MoneyError(`${label} can't be negative.`);
  if (positive && value === 0) throw new MoneyError(`${label} must be above zero.`);
  if (value > MAX_FILS) throw new MoneyError(`${label} is too large.`);
  return value;
}

/** Format fils as "AED 1,234.50". Whole dirhams drop the decimals unless `exact`. */
export function formatAed(fils: Fils, opts: { exact?: boolean; sign?: boolean } = {}): string {
  const negative = fils < 0;
  const abs = Math.abs(Math.trunc(fils));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeStr = whole.toLocaleString("en-US");
  const showFrac = opts.exact || frac !== 0;
  const body = showFrac ? `${wholeStr}.${String(frac).padStart(2, "0")}` : wholeStr;
  const sign = negative ? "−" : opts.sign && fils > 0 ? "+" : "";
  return `${sign}AED ${body}`;
}

/** Fils → editable input string ("1250.5" → "1250.50"). */
export function filsToInput(fils: Fils | undefined | null): string {
  if (fils == null) return "";
  const abs = Math.abs(fils);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`.replace(/\.00$/, "");
}

/** Integer division that floors toward negative infinity. */
export function floorDiv(a: number, b: number): number {
  if (b === 0) throw new MoneyError("Division by zero.");
  return Math.floor(a / b);
}

/**
 * Split `total` fils across integer weights so the parts always sum to the total
 * (largest-remainder method, ties broken by order). Used for household splits.
 */
export function allocate(total: Fils, weights: number[]): Fils[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0 || sum <= 0) return weights.map(() => 0);
  const base = weights.map((w) => Math.floor((total * w) / sum));
  let remainder = total - base.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, r: (total * w) % sum }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; remainder > 0 && k < order.length; k++, remainder--) base[order[k].i] += 1;
  return base;
}
