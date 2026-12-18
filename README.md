# sorted.

*Your life, a little easier.* A mobile-first money and life organiser for the UAE. It answers one question well: **how much can I spend each day until payday?**

It runs fully in the browser with no login. Supabase cloud sync is optional.

## Run it locally

Requirements: Node.js 22 or later.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:3000. On first launch, choose **Explore a sample plan first** to load the synthetic demo, or **Start my plan** to onboard with your own numbers.

- The demo uses made-up names and amounts and lives only in your browser. Reset it from **Settings → Reset sample plan**. **Start fresh** and **Delete everything** clear it.
- To pin the date (for demos or screenshots), add `?today=YYYY-MM-DD` to any URL. The date sticks for that tab.

For a production build:

```bash
npm run build && npm start
```

## What's inside

| Area | Where |
| --- | --- |
| Finance engine: integer fils, Dubai days, available, daily allowance, preview | `lib/finance.ts`, `lib/money.ts`, `lib/dates.ts` |
| All state changes, atomic and validated, with gentle errors | `lib/reducer.ts` |
| Client store: persistence, undo, toasts, midnight rollover, theme | `lib/store.tsx`, `lib/storage.ts` |
| Optional Supabase sync | `lib/cloud.ts` |
| Database schema, row level security and atomic functions | `supabase/migrations/` |
| Screens | `app/*/page.tsx` |
| Forms, dialogs, motif, rings | `components/` |

### The rules the engine follows

- Money is stored as **integer fils** everywhere: state, database (`bigint`) and arithmetic. Floats appear only at display time.
- **Actual balance** = opening balance + every ledger transaction. **Projected at payday** = actual − unpaid bills due before payday − your household share. **Available** = projected − protected cash.
- Unpaid bills due **before** payday are deducted, overdue ones included. Your household share is deducted once, and paying it moves it from "commitment" to "ledger" in a single step.
- **Paying a bill** creates the payment transaction and marks the bill paid in one atomic step. It also schedules the next rent cheque or instalment, keeping the anchor day (31 Jan → 28 Feb → 31 Mar). Paying twice is refused.
- **Pending income** and **money owed to you** are never counted until marked received.
- **Goal contributions** leave cash once, through the ledger. Goals are never subtracted again.
- **Days** are Dubai calendar days, counting today and excluding payday. The daily allowance is floored to the fils. When payday has passed, the plan is "expired" and asks for a new date.
- "Can I afford it?" is a pure preview. Saving a wish and recording the expense are separate, explicit buttons.

## Fin, the assistant

Fin opens from the **✦ Fin** button (bottom right, with a badge for things to review) or the Overview banner. Type, talk, or paste. Start with “Hi Fin” or skip it.

- **Logging:** “Hi Fin, can you add 100 aed paid for netflix subscription” → a card showing what will change (*Record AED 100 · Netflix subscription · leaves AED 900 to spend*). Nothing is saved until you press **Add expense**. Subscriptions come with an offer to track them as a monthly bill.
- **No double counting:** if the spending matches an unpaid bill (“paid 500 for DEWA”, or a DEWA card SMS), Fin offers **Mark paid** on the bill instead of adding a second expense. An income credit only clears expected salary when the amount matches exactly. Fin warns when the same amount appears within a day.
- **Bank SMS screening:** paste one or more bank SMS or notification texts. Fin reads each debit or credit, ignores OTP messages and available-balance figures, and gives one confirmable card per transaction.
- **Reminders that ask first:** bills due within 2 days or overdue, expected income, household shares due, overdue money owed, a monthly goal amount around payday, budgets at 90% or more, and expenses that repeat monthly but aren't bills yet. Each one is a question with **Confirm** or **Dismiss**.
- **Advisor:** “Hi Fin, I want to save 10,000 by Feb” counts your paydays until the deadline and works out your average monthly income. That comes from the income you told it, else 45 or more days of history, else your expected salary. It then subtracts commitments (recurring bills spread per month, household shares, essentials) and flexible spending (the larger of your history and your budget). If there's a gap, it squeezes flexible categories in proportion, with caps (dining up to 50%, shopping 60%, groceries 15%, transport 20%; essentials untouched). **Start this plan** creates the goal with a per-payday amount and sets the new budgets in one atomic, undoable step. If the target can't fit, Fin says so and offers the realistic amount and the date you could reach it. Also try “how am I doing?”, “can I afford 250 shoes?”, “review my spending”, “set dining budget to 400”, “my salary is 14,500”.
- **Voice (optional, Settings → Fin):** the mic does push-to-talk. “Listen for ‘Hi Fin’” keeps listening only in that tab, only after you switch it on, and stops when you close the tab. Replies to voice are spoken.
- **Claude (optional):** set `ANTHROPIC_API_KEY` on the server (never `NEXT_PUBLIC_`), and the user must also turn on **Use Claude to understand messages** in Settings. `/api/fin` sends the message plus a summary (available amount, unpaid bill names and dates, budgets, goal names; no ledger, no household members) to `claude-opus-5-5` with structured output, and gets intents back. The browser re-validates every amount and date, then builds the same confirm cards. Requests use the API's server-side fallback (`fallbacks: "default"`), so if the model declines, a fallback model may answer. Without a key, or on any error, Fin uses its on-device understanding.

Code: `lib/fin/parse.ts` (offline language and SMS parsing), `lib/fin/advisor.ts` (averages and savings plans), `lib/fin/engine.ts` (replies, proposals, reminders), `lib/fin/voice.ts`, `lib/fin/ai.ts` with `app/api/fin/route.ts`, and `components/Fin.tsx`. Every confirm dispatches one `batch` action: all or nothing, with undo.

## Tests

```bash
npm test              # unit: finance engine, reducer, validation, persistence (57 tests, incl. Fin)
npm run test:db       # database: runs the real migration on Postgres (18 tests)
npm run test:e2e      # browser: desktop + 360px mobile, includes axe accessibility scan (34 tests)
npm run test:all      # typecheck, lint, all of the above, and a production build
```

`test:db` needs a Postgres database. Set `DATABASE_URL`; the default is `postgres://postgres:postgres@127.0.0.1:5432/sorted_test`. The test **drops and recreates the `public` and `auth` schemas**, so use a throwaway database. It installs a minimal stand-in for Supabase's `auth.uid()` and `auth.jwt()`. Without a database the tests are skipped, not failed.

`test:e2e` builds nothing itself. Run `npm run build` first; Playwright starts `next start` on port 3200.

## External setup (optional): Supabase cloud sync

Nothing here is required to run the app. These steps are manual and have not been run against a live Supabase project.

1. Create a Supabase project.
2. Apply both files in `supabase/migrations/` in order, either with `supabase db push` or by pasting it into the SQL editor.
3. In Authentication, enable **Email** (magic link). Add your site URL and `<site>/settings` as redirect URLs.
4. Copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. These are public by design. **Never** put the `service_role` key in this app.
5. Restart the app. **Settings → Cloud sync** lets you sign in and either copy this device's plan up or load an existing one.

### Security model

- Every personal table (`budgets`, `plans`, `transactions`, `bills`, `income`, `goals`, `contributions`, `wishes`, `life_events`, `money_owed`, `profiles`) is `owner only` with forced RLS. Anonymous users have no table privileges.
- Household tables are separate. An invitee sees only their own pending invitation. Shared costs become visible after **they** accept via `respond_to_invitation`, which matches their verified email. The owner can't accept on their behalf; a trigger enforces this. Members never see each other's private tables.
- Atomic operations (`pay_bill`, `receive_income`, `receive_owed`, `contribute`, `pay_shared_share`) run as the caller, so RLS still applies. A partial unique index stops a bill, income, owed item or household share being paid twice.
- `export_my_data()` returns everything you own as JSON. `delete_my_account()` deletes the auth user, and all personal rows and owned households cascade.
- Reminders can only be enabled when `profiles.consent_reminders` is true (database trigger and UI). Household invites need `consent_household`.

## Known limitations

- **Cloud sync is untested against a hosted Supabase.** The SQL is tested on Postgres 16 with an auth stand-in. The browser sync code (`lib/cloud.ts`) has been typechecked but never run against a server. Sync is "last write wins" per row. Only the atomic actions listed above are transactional on the server; other multi-row edits (such as deleting a goal with its contributions) are applied as several requests.
- In local mode, household members exist only on your device. You record whether they agreed; real invitations need cloud sync.
- Reminders appear inside the app only. No push notifications, email or SMS are sent.
- No real bank connections, payments or charges. Balances are what you enter.
- Undo keeps the last 30 changes for the current tab only.
- Single currency (AED).
- **Fin can't read other apps, notifications or your bank.** A web app has no access to them. “Screening” means you paste or share bank SMS and notification text. A native app or share target could automate this later.
- Fin's offline understanding is rule-based: it handles common phrasings, UAE merchants and typical bank SMS formats, not every wording. Unrecognised messages get suggestions instead of guesses.
- **The Claude path is untested live:** this build environment can't reach the Anthropic API. The route is typechecked and built, and its fallback to offline understanding is what the tests exercise.
- Speech recognition depends on the browser: Chrome, Edge and Safari support it, Firefox doesn't. Chrome sends audio to Google's speech service. The wake word is tested with a simulated speech API, not a real microphone.
- Savings plans assume one payday a month and are estimates, not financial advice.
