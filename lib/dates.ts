/**
 * Calendar dates are plain "YYYY-MM-DD" strings in Dubai time (Asia/Dubai, UTC+4, no DST).
 * We never use the device timezone for "today".
 */
export type ISODate = string; // YYYY-MM-DD
export type MonthKey = string; // YYYY-MM

export const TIME_ZONE = "Asia/Dubai";

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isISODate(value: unknown): value is ISODate {
  if (typeof value !== "string") return false;
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

/** Today's calendar date in Dubai for the given instant. */
export function dubaiToday(now: Date = new Date()): ISODate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function toUTC(date: ISODate): number {
  const m = ISO_RE.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole calendar days from `from` to `to` (to − from). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / 86_400_000);
}

/**
 * Days the money must last: counts today, excludes payday.
 * Payday tomorrow → 1 day. Payday today or in the past → 0 (plan expired).
 */
export function spendingDays(today: ISODate, payday: ISODate): number {
  return Math.max(0, daysBetween(today, payday));
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function addDays(date: ISODate, n: number): ISODate {
  const d = new Date(toUTC(date) + n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/**
 * Add calendar months, clamping to the month's last day.
 * `anchorDay` keeps a series on its original day (31 Jan → 28 Feb → 31 Mar).
 */
export function addMonths(date: ISODate, n: number, anchorDay?: number): ISODate {
  const m = ISO_RE.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + n;
  const year = Math.floor(total / 12);
  const month1 = (total % 12) + 1;
  const day = Math.min(anchorDay ?? Number(m[3]), daysInMonth(year, month1));
  return `${year}-${String(month1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function monthOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

export function shiftMonth(month: MonthKey, n: number): MonthKey {
  return addMonths(`${month}-01`, n).slice(0, 7);
}

export function monthLabel(month: MonthKey, style: "short" | "long" = "long"): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-GB", {
    month: style,
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDate(date: ISODate, opts: { weekday?: boolean; year?: boolean } = {}): string {
  return new Date(toUTC(date)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: opts.year ? "numeric" : undefined,
    weekday: opts.weekday ? "short" : undefined,
    timeZone: "UTC",
  });
}

/** Friendly relative phrase: "today", "tomorrow", "in 5 days", "3 days ago". */
export function relativeDay(today: ISODate, date: ISODate): string {
  const d = daysBetween(today, date);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d === -1) return "yesterday";
  return d > 0 ? `in ${d} days` : `${-d} days ago`;
}

/** Month options for the header dropdown: 12 months back to 12 ahead. */
export function monthRange(center: MonthKey, back = 12, ahead = 12): MonthKey[] {
  return Array.from({ length: back + ahead + 1 }, (_, i) => shiftMonth(center, i - back));
}
