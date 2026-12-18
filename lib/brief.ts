import { THEMES } from "./types";

/** The original development brief, with the selected palette filled in. */
export function buildBrief(theme: number): string {
  return `Act as a senior product designer and full-stack engineer. Build and run Sorted, a mobile-first UAE personal finance and life organiser. Deliver working source, migrations, setup instructions, tests and a demo. If I attach HTML use it as the visual and interaction reference. Start with a runnable local version and list any external setup separately.

IDENTITY
sorted. — Your life, a little easier.
Selected theme ${THEMES[theme].join(" ")}. Tokens in order are ink, accent, canvas, tint. Include live switching across ${JSON.stringify(THEMES)}. Use white cards, 26px corners, ample space, a lowercase Arial Bold wordmark with a coloured period, Georgia regular headings 32–42px, Segoe UI with Arial fallback for body 15–16px and tabular numbers. Repeat the twelve-petal line motif on the balance card. Use gentle, specific feedback and emoji goal icons. Respect reduced motion, keyboard navigation, contrast and screen readers.

BUILD
Use TypeScript, Next.js, responsive CSS and Supabase Auth/Postgres with per-user row policies. Offer a no-login local demo with synthetic data and clear reset. Never embed secrets. Keep private accounts separate from invited household members. Require consent for sharing and reminders. Provide export and deletion. No real bank connections or charges.

FLOW
Onboard with AED balance, protected cash, next salary date and unpaid commitments. Month dropdown, overview, quick add, edits, undo and empty states. Keep a dated transaction ledger with recurring rent cheques, instalments and spending categories. Distinguish projected and actual balances. Deduct unpaid bills due before payday and the user's household share only once. When paid, reduce cash and remove the obligation atomically. Never count pending income or double deduct goal savings. Store integer fils. Use Dubai calendar days including today and excluding payday. Show shortfalls, floor daily allowance to fils and request a new date for expired plans.

Make Can I afford it? the hero interaction. Enter a price or tap a wish, preview remaining funds, daily allowance and shortfall without changing records. Save to wishlist or confirm expense separately. Add circular goal progress with contributions, debt payoff, emergency and wedding goals. Life calendar covers renewals and appointments. Money owed tracks refunds, deposits and reimbursements with due dates, status and editable follow-up drafts. Household supports equal, proportional and custom splits. Include an interactive branding page with theme preview. Keep deeper tools off the overview.

VERIFY
Test 6000 balance minus 1500 protected minus 3200 bills minus 300 household = 1000. A 250 purchase leaves 750, or 57.69/day over 13 days. A 1200 purchase shows a 200 shortfall. Test month rollover, duplicate payments, zero days, negative inputs, persistence, access isolation and 360px mobile layout. Run tests and report actual results and limitations. Do not claim live integrations or publish without my instruction.`;
}
