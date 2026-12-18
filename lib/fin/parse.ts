/**
 * Fin's offline language understanding. Pure functions, no network.
 * Turns "Hi Fin, add 100 aed paid for netflix subscription" into a structured intent.
 */
import { MAX_FILS, type Fils } from "../money";
import { addDays, addMonths, daysInMonth, isISODate, type ISODate } from "../dates";
import type { Category } from "../types";

export type Intent =
  | { type: "expense"; amount: Fils; note: string; category: Category; date: ISODate }
  | { type: "income"; amount: Fils; note: string; date: ISODate }
  | { type: "bill"; amount: Fils; note: string; category: Category; due: ISODate; everyMonths: number }
  | { type: "pay_bill"; query: string; amount: Fils | null; date: ISODate }
  | { type: "save_goal"; amount: Fils; byDate: ISODate; note: string }
  | { type: "afford"; amount: Fils; note: string }
  | { type: "set_income"; amount: Fils }
  | { type: "budget"; category: Category; amount: Fils }
  | { type: "status" }
  | { type: "budget_review" }
  | { type: "nudges" }
  | { type: "help" }
  | { type: "alerts"; alerts: BankAlert[] }
  | { type: "unknown"; text: string };

export interface BankAlert {
  direction: "out" | "in";
  amount: Fils;
  merchant: string;
  date: ISODate;
  category: Category;
  raw: string;
}

/** "Hi Fin", "Hey Finn", "hi fin," … — tolerant of speech-to-text spellings. */
export const WAKE_RE = /^\s*(?:hi|hey|hai|hiya|hello|ok|okay|high)[\s,]+(?:fin|finn|fen|phin|fin's|fins)\b[\s,.!:;-]*/i;

export function stripWake(text: string): { woke: boolean; rest: string } {
  const m = WAKE_RE.exec(text);
  return m ? { woke: true, rest: text.slice(m[0].length).trim() } : { woke: false, rest: text.trim() };
}

/** Finds "hi fin" anywhere in a longer voice transcript; returns what was said after it. */
export function findWake(transcript: string): string | null {
  const m = /\b(?:hi|hey|hai|hiya|hello|ok|okay|high)[\s,]+(?:fin|finn|fen|phin|fin's|fins)\b[\s,.!:;-]*/i.exec(transcript);
  return m ? transcript.slice(m.index + m[0].length).trim() : null;
}

/* ───────────── Categories ───────────── */

const KEYWORDS: [Category, RegExp][] = [
  ["subscriptions", /\b(netflix|spotify|osn|shahid|anghami|youtube premium|youtube|icloud|apple (music|one|tv)|disney|amazon prime|prime video|starzplay|chatgpt|claude|subscription|membership|patreon|xbox|playstation|ps plus)\b/i],
  ["utilities", /\b(dewa|sewa|addc|aadc|fewa|etisalat|e&|du|internet|wifi|wi-fi|mobile plan|phone bill|electricity|water bill|empower|district cooling|gas bill|lootah)\b/i],
  ["housing", /\b(rent|ejari|cheque|landlord|service charge|maintenance fee|real estate|tawtheeq)\b/i],
  ["groceries", /\b(carrefour|lulu|spinneys|waitrose|union ?coop|choithrams|grocer(y|ies)|supermarket|kibsons|instashop|el grocer|viva|west zone)\b/i],
  ["dining", /\b(talabat|deliveroo|careem food|noon food|zomato|starbucks|tim hortons|costa|karak|cafe|café|coffee|restaurant|dinner|lunch|breakfast|brunch|shawarma|pizza|burger|mcdonald'?s|kfc)\b/i],
  ["transport", /\b(careem|uber|taxi|rta|salik|nol|metro|enoc|adnoc|eppco|emarat|petrol|fuel|parking|car wash|car service|hala)\b/i],
  ["health", /\b(pharmacy|aster|clinic|doctor|dentist|hospital|boots|life pharmacy|medicine|gym|fitness|physio|insurance premium)\b/i],
  ["education", /\b(school|tuition|course|udemy|coursera|books?|university|nursery|exam)\b/i],
  ["remittance", /\b(remit|remittance|send(ing)? home|al ansari|lulu exchange|western union|wise transfer|family transfer)\b/i],
  ["family", /\b(kids?|baby|nanny|maid|family|gift for (mum|mom|dad))\b/i],
  ["fun", /\b(cinema|vox|reel|concert|trip|hotel|flight|emirates|flydubai|air arabia|airbnb|holiday|game|party|ticket)\b/i],
  ["shopping", /\b(noon|amazon|namshi|ikea|mall|shein|zara|h&m|centrepoint|sharaf dg|clothes|shoes|shopping|bag|watch|phone)\b/i],
];

export function guessCategory(text: string): Category {
  for (const [cat, re] of KEYWORDS) if (re.test(text)) return cat;
  return "other";
}

/* ───────────── Amounts ───────────── */

const CURRENCY = "(?:aed|dhs?|dirhams?|درهم)";

function toFils(numText: string, suffix = ""): Fils | null {
  const clean = numText.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean) && !(suffix && /^\d+(\.\d+)?$/.test(clean))) return null;
  let value = Number(clean);
  const s = suffix.toLowerCase();
  if (s === "k" || s.startsWith("thousand")) value *= 1000;
  if (s === "m" || s.startsWith("million")) value *= 1_000_000;
  const fils = Math.round(value * 100);
  return fils > 0 && fils <= MAX_FILS ? fils : null;
}

/** Finds the money amount in a sentence, preferring numbers next to a currency word. */
export function findAmount(text: string): { fils: Fils; match: string } | null {
  const num = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)";
  const mult = "(k|m|thousand|million)?";
  // A minus sign before an amount is never accepted as money spent or received.
  if (new RegExp(`(?:^|[\\s(:])[-−]\\s*(?:${CURRENCY}\\.?\\s*)?\\d`, "i").test(text)) return null;
  const patterns = [
    new RegExp(`${CURRENCY}\\.?\\s*${num}\\s*${mult}\\b`, "i"),
    new RegExp(`${num}\\s*${mult}\\s*${CURRENCY}\\b`, "i"),
    new RegExp(`\\b${num}\\s*(k|thousand|million)\\b`, "i"),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const f = toFils(m[1], m[2] ?? "");
      if (f) return { fils: f, match: m[0] };
    }
  }
  // Fall back to a bare number that isn't part of a date ("15 dec", "15/12", "2027").
  const bare = /(?<![\d/.-])(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![\d/])(?!\s*(?:st|nd|rd|th)\b)(?!\s*(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)(?!\s*(?:days?|weeks?|months?|years?)\b)/gi;
  let m: RegExpExecArray | null;
  while ((m = bare.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
    if (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*$/.test(before)) continue;
    if (/^(19|20)\d\d$/.test(m[1])) continue;
    if (/\b(in|for|next)\s+$/.test(before) && /^\d{1,2}$/.test(m[1])) continue; // "in 3 months"
    const f = toFils(m[1]);
    if (f) return { fils: f, match: m[0] };
  }
  return null;
}

/* ───────────── Dates ───────────── */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthIndex(word: string): number {
  return MONTHS.indexOf(word.slice(0, 3).toLowerCase());
}

function iso(y: number, m1: number, d: number): ISODate | null {
  const v = `${y}-${String(m1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isISODate(v) ? v : null;
}

/** A specific day mentioned in the text, e.g. "yesterday", "on 15 dec", "15/12/2026". Past-leaning. */
export function findDay(text: string, today: ISODate, future = false): ISODate | null {
  const t = text.toLowerCase();
  if (/\bday before yesterday\b/.test(t)) return addDays(today, -2);
  if (/\byesterday\b/.test(t)) return addDays(today, -1);
  if (/\btoday\b|\btonight\b|\bthis morning\b/.test(t)) return today;
  if (/\btomorrow\b/.test(t)) return addDays(today, 1);
  if (/\bnext week\b/.test(t)) return addDays(today, 7);
  const ty = Number(today.slice(0, 4));
  const pick = (m1: number, d: number, y?: number) => {
    if (y) return iso(y < 100 ? 2000 + y : y, m1, d);
    const same = iso(ty, m1, d);
    if (!same) return null;
    if (future && same < today) return iso(ty + 1, m1, d);
    if (!future && same > addDays(today, 31)) return iso(ty - 1, m1, d);
    return same;
  };
  let m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s+(\d{4}))?/i.exec(t);
  if (m) return pick(monthIndex(m[2]) + 1, Number(m[1]), m[3] ? Number(m[3]) : undefined);
  m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?/i.exec(t);
  if (m) return pick(monthIndex(m[1]) + 1, Number(m[2]), m[3] ? Number(m[3]) : undefined);
  m = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/.exec(t); // UAE style: day/month
  if (m) return pick(Number(m[2]), Number(m[1]), m[3] ? Number(m[3]) : undefined);
  m = /\b(?:on the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/.exec(t);
  if (m) {
    const d = Number(m[1]);
    const thisMonth = iso(ty, Number(today.slice(5, 7)), d);
    if (thisMonth) return future && thisMonth < today ? addMonths(thisMonth, 1, d) : thisMonth;
  }
  return null;
}

/** A deadline: "by feb", "by end of march 2027", "in 3 months", "by 15 feb", "within 6 weeks". */
export function findDeadline(text: string, today: ISODate): ISODate | null {
  const t = text.toLowerCase();
  let m = /\b(?:in|within|over)\s+(\d{1,2}|a|one|two|three|four|five|six|nine|twelve)\s+(months?|weeks?|years?)\b/.exec(t);
  if (m) {
    const words: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, nine: 9, twelve: 12 };
    const n = words[m[1]] ?? Number(m[1]);
    if (m[2].startsWith("week")) return addDays(today, n * 7);
    if (m[2].startsWith("year")) return addMonths(today, n * 12);
    return addMonths(today, n);
  }
  if (/\b(by|before)\s+(the\s+)?end of (the\s+)?year\b/.test(t)) return `${today.slice(0, 4)}-12-31`;
  const day = /\b(?:by|before|until|till|on)\s+(?:the\s+)?(\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?\b(?:\s+\d{4})?)/.exec(t);
  if (day) return findDay(day[1], today, true);
  m = /\b(?:by|before|until|till|in|for)\s+(?:the\s+)?(?:end of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:\s+(\d{4}))?/.exec(t);
  if (m) {
    const m1 = monthIndex(m[1]) + 1;
    let y = m[2] ? Number(m[2]) : Number(today.slice(0, 4));
    if (!m[2] && `${y}-${String(m1).padStart(2, "0")}` < today.slice(0, 7)) y += 1;
    return iso(y, m1, daysInMonth(y, m1));
  }
  return null;
}

/* ───────────── Descriptions ───────────── */

const FILLER = /\b(?:i|i've|i have|just|please|can you|could you|would you|kindly|add|record|log|note|track|put|that|which|was|were|is|a|an|the|my|me|of|aed|dhs?|dirhams?|paid|pay|spent|spend|bought|buy|purchased|got|for|on|at|to|from|with|in|today|yesterday|tonight|this morning|amount|expense|transaction|cost|costs|it|and|manage|budget|card|cash|using|via)\b/gi;

function titleCase(s: string): string {
  return s.replace(/\b([a-z])/g, (c) => c.toUpperCase());
}

/** "add 100 aed paid for netflix subscription" → "Netflix subscription". */
export function describe(text: string, amountMatch?: string): string {
  let s = text;
  if (amountMatch) s = s.replace(amountMatch, " ");
  const anchor = /\b(?:for|on|at|to|from)\s+(.+)$/i.exec(s);
  let core = anchor ? anchor[1] : s;
  core = core
    .replace(/\b(?:yesterday|today|tonight|tomorrow|this morning|last night|on \d{1,2}(?:st|nd|rd|th)?\s*\w*|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)\b/gi, " ")
    .replace(/\b(and|then)\b.*\b(manage|budget|plan)\b.*$/i, " ")
    .replace(/[.,!?;:]+/g, " ");
  let cleaned = core.replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) cleaned = s.replace(FILLER, " ").replace(/[^\p{L}\p{N}&' -]/gu, " ").replace(/\s+/g, " ").trim();
  cleaned = cleaned.slice(0, 60);
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/* ───────────── Bank SMS / notification alerts ───────────── */

// Bank messages mention a card or account (often masked) or say debited/credited.
// Plain chat such as "spent AED 45 on lunch" is not an alert.
const ALERT_HINT = /\b(card|a\/c|acct|account)\b.*\b(debited|credited|used|spent|purchase|transaction|payment)\b|\b(debited|credited)\b.*\b(aed|dhs)\b|\b(aed|dhs)\b.*\b(debited|credited)\b|\b(?:xx|\*{2,})\d{3,4}\b/i;

/** Detects pasted bank SMS / app notifications. One alert per line or message block. */
export function parseAlerts(text: string, today: ISODate): BankAlert[] {
  const blocks = text.split(/\n\s*\n|\n(?=\S)/).map((b) => b.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out: BankAlert[] = [];
  for (const raw of blocks) {
    if (!ALERT_HINT.test(raw)) continue;
    if (/\b(otp|one[- ]time password|verification code)\b/i.test(raw)) continue;
    const scrubbed = raw.replace(/\b(?:avl|avail|available|current|outstanding|o\/s)\.?\s*(?:bal|balance|limit|amt)\.?\s*(?:is|:)?\s*(?:aed|dhs)?\s*[\d,]+(?:\.\d+)?\s*(?:aed|dhs)?/gi, " ");
    const amt = /(?:aed|dhs)\.?\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:aed|dhs)\b/i.exec(scrubbed);
    if (!amt) continue;
    const fils = toFils(amt[1] ?? amt[2]);
    if (!fils) continue;
    const credit = /\b(credited|received|deposit(ed)?|refund(ed)?|salary|incoming)\b/i.test(scrubbed) && !/\b(debited|spent|purchase|used)\b/i.test(scrubbed);
    const merchantMatch =
      /\b(?:at|to|towards|from|merchant:?|by)\s+([A-Za-z0-9&'.*\- ]{2,40}?)(?=\s+(?:on|dated|at\s+\d|for|via|ref|avl|avail|available|using|with)\b|[.,;]|\s*$)/i.exec(scrubbed);
    let merchant = merchantMatch ? merchantMatch[1].replace(/\*+/g, " ").replace(/\.(com|ae)\b/i, "").trim() : credit ? "Money in" : "Card purchase";
    if (/^(your|the|a|an)\b/i.test(merchant) || /\b(card|account|a\/c)\b/i.test(merchant)) merchant = credit ? (/salary/i.test(raw) ? "Salary" : "Money in") : "Card purchase";
    if (credit && /salary/i.test(raw)) merchant = "Salary";
    const date = findDay(scrubbed.replace(/\b\d{1,2}:\d{2}\b/g, " "), today) ?? today;
    out.push({
      direction: credit ? "in" : "out",
      amount: fils,
      merchant: titleCase(merchant.toLowerCase()).replace(/\bDewa\b/, "DEWA").replace(/\bAdnoc\b/, "ADNOC").replace(/\bEnoc\b/, "ENOC"),
      date: date > today ? today : date,
      category: credit ? "other" : guessCategory(merchant + " " + raw),
      raw,
    });
  }
  return out;
}

/* ───────────── Intent ───────────── */

export function parseIntent(input: string, today: ISODate): Intent {
  const { rest } = stripWake(input);
  const text = rest.replace(/\s+/g, " ").trim();
  const t = text.toLowerCase();
  if (!t || /^(help|what can you do|hi|hello|hey)\??$/.test(t)) return { type: "help" };

  const alerts = parseAlerts(input, today);
  if (alerts.length > 0) return { type: "alerts", alerts };

  const amount = findAmount(text);

  if (/\b(remind|reminders?|anything due|what'?s due|what do i owe|upcoming|notifications?|nudges?|to confirm|pending)\b/.test(t) && !amount)
    return { type: "nudges" };
  if (/\b(how am i doing|how'?s my|status|overview|summary|how much (can|do) i (have|spend)|left to spend|daily allowance|balance)\b/.test(t) && !/\bsave\b/.test(t) && !amount)
    return { type: "status" };
  if (/\b(review|check|analy[sz]e|squeeze|optimi[sz]e|cut)\b.*\b(budget|spending|expenses?)\b|\bwhere (does|is) my money go/.test(t) && !/\bsave\b/.test(t))
    return { type: "budget_review" };

  if (amount && /\b(save|saving|put aside|set aside|collect|build up|reach)\b/.test(t)) {
    const byDate = findDeadline(text, today) ?? addMonths(today, 3);
    const label = /\bfor\s+(?:a|an|my|our|the)?\s*([a-z][a-z ]{2,30}?)(?:\s+by|\s+in|\s+before|$)/i.exec(text.replace(amount.match, " "));
    return { type: "save_goal", amount: amount.fils, byDate, note: label ? label[1].trim() : "" };
  }
  if (amount && /\b(can i afford|afford|should i buy|can i buy|is it ok to (buy|spend))\b/.test(t))
    return { type: "afford", amount: amount.fils, note: describe(text.replace(/\b(can i afford|afford|should i buy|can i buy|is it ok to (buy|spend))\b/i, " "), amount.match) };
  if (amount && /\b(my (monthly )?(salary|income|pay) is|i earn|i make|i get paid|take[- ]home)\b/.test(t))
    return { type: "set_income", amount: amount.fils };
  if (amount && /\b(budget|limit|cap)\b/.test(t) && !/\b(spent|paid|bought)\b/.test(t)) {
    const cat = guessCategory(text.replace(/\b(budget|limit|cap)\b/gi, ""));
    const named = CATEGORY_WORDS.find(([, re]) => re.test(t));
    return { type: "budget", category: named ? named[0] : cat, amount: amount.fils };
  }
  if (amount && /\b(bill|due|remind me to pay|rent cheque|instal?ments?|every month|monthly|each month|per month|recurring)\b/.test(t) && !/\b(paid|spent|bought)\b/.test(t)) {
    const due = findDay(text, today, true) ?? addDays(today, 7);
    const note = describe(text.replace(/\b(bill|due|remind me to pay|every month|monthly|each month|per month|recurring)\b/gi, " "), amount.match) || "Bill";
    const every = /\b(quarterly|every (3|three) months)\b/.test(t) ? 3 : /\b(yearly|annual(ly)?|every year)\b/.test(t) ? 12 : /\b(every month|monthly|each month|per month|recurring|instal?ments?)\b/.test(t) ? 1 : 0;
    return { type: "bill", amount: amount.fils, note, category: guessCategory(text), due, everyMonths: every };
  }
  if (/\b(i paid|paid|mark(ed)?|cleared|settled)\b/.test(t) && /\b(bill|dewa|rent|cheque|instal?ment|sewa|addc|etisalat|du|internet)\b/.test(t) && !/\bfor\b/.test(t)) {
    const q = describe(text.replace(/\b(bill|mark(ed)?|as|cleared|settled)\b/gi, " "), amount?.match);
    return { type: "pay_bill", query: q, amount: amount?.fils ?? null, date: findDay(text, today) ?? today };
  }
  if (amount && /\b(received|got paid|salary came|was paid|earned|refund came|credited|deposited|income|paid me|sent me|gave me|transferred me|got \S+(?: \S+)? from)\b/.test(t) && !/\bpaid (for|to)\b/.test(t)) {
    const note = describe(text.replace(/\b(received|got paid|got|credited|deposited|income)\b/gi, " "), amount.match) || "Money in";
    return { type: "income", amount: amount.fils, note, date: findDay(text, today) ?? today };
  }
  if (amount) {
    const note = describe(text, amount.match) || "Expense";
    const date = findDay(text.replace(amount.match, " "), today) ?? today;
    return { type: "expense", amount: amount.fils, note, category: guessCategory(text), date: date > today ? today : date };
  }
  if (/\b(save|saving)\b/.test(t)) return { type: "unknown", text: "save-no-amount" };
  return { type: "unknown", text };
}

const CATEGORY_WORDS: [Category, RegExp][] = [
  ["dining", /\b(dining|eating out|food|restaurants?|coffee)\b/],
  ["groceries", /\bgrocer(y|ies)\b/],
  ["transport", /\b(transport|fuel|petrol|taxi|car)\b/],
  ["shopping", /\bshopping\b/],
  ["fun", /\b(fun|entertainment|going out|trips?)\b/],
  ["subscriptions", /\bsubscriptions?\b/],
  ["utilities", /\butilities\b/],
  ["health", /\b(health|gym)\b/],
];
