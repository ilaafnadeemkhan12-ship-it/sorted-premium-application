"use client";

import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import { useStore } from "@/lib/store";
import { newId } from "@/lib/demo";
import { filsToInput, formatAed, parseAed } from "@/lib/money";
import { addDays, formatDate } from "@/lib/dates";
import { defaultDraft, kindLabel } from "@/lib/reducer";
import { myShare } from "@/lib/finance";
import {
  CATEGORIES, GOAL_TYPES,
  type Bill, type BillKind, type Category, type Goal, type GoalType, type Income, type LifeEvent, type LifeKind, type Member,
  type Owed, type OwedKind, type SharedCost, type SplitMode, type Transaction, type Wish,
} from "@/lib/types";
import { MoneyField, Segmented, Sheet } from "./ui";

export type EditorRequest =
  | { kind: "quick" }
  | { kind: "plan" }
  | { kind: "txn"; item?: Transaction; direction?: "out" | "in"; preset?: { amount?: number; note?: string; wishId?: string } }
  | { kind: "bill"; item?: Bill }
  | { kind: "income"; item?: Income }
  | { kind: "goal"; item?: Goal; type?: GoalType }
  | { kind: "contribute"; goal: Goal }
  | { kind: "wish"; item?: Wish; preset?: { amount?: number } }
  | { kind: "event"; item?: LifeEvent }
  | { kind: "owed"; item?: Owed }
  | { kind: "member"; item?: Member }
  | { kind: "shared"; item?: SharedCost };

const EditorCtx = createContext<(r: EditorRequest) => void>(() => undefined);
export const useEditor = () => useContext(EditorCtx);

export function EditorProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<EditorRequest | null>(null);
  const close = () => setReq(null);
  const titles: Record<EditorRequest["kind"], string> = {
    quick: "Quick add", plan: "Your plan", txn: "Transaction", bill: "Bill or commitment", income: "Expected income", goal: "Goal",
    contribute: "Add to goal", wish: "Wishlist item", event: "Life calendar", owed: "Money owed to you", member: "Household member", shared: "Shared cost",
  };
  let title = req ? titles[req.kind] : "";
  if (req && "item" in req && req.item) title = `Edit ${title.toLowerCase()}`;
  if (req?.kind === "txn" && !req.item) title = req.direction === "in" ? "Money in" : "Spent something";
  if (req?.kind === "contribute") title = req.goal.type === "debt" ? `Pay towards ${req.goal.name}` : `Add to ${req.goal.name}`;
  return (
    <EditorCtx.Provider value={setReq}>
      {children}
      <Sheet open={req !== null} onClose={close} title={title}>
        {req?.kind === "quick" && <QuickAdd open={setReq} />}
        {req?.kind === "plan" && <PlanForm done={close} />}
        {req?.kind === "txn" && <TxnForm item={req.item} direction={req.direction} preset={req.preset} done={close} />}
        {req?.kind === "bill" && <BillForm item={req.item} done={close} />}
        {req?.kind === "income" && <IncomeForm item={req.item} done={close} />}
        {req?.kind === "goal" && <GoalForm item={req.item} type={req.type} done={close} />}
        {req?.kind === "contribute" && <ContributeForm goal={req.goal} done={close} />}
        {req?.kind === "wish" && <WishForm item={req.item} preset={req.preset} done={close} />}
        {req?.kind === "event" && <EventForm item={req.item} done={close} />}
        {req?.kind === "owed" && <OwedForm item={req.item} done={close} />}
        {req?.kind === "member" && <MemberForm item={req.item} done={close} />}
        {req?.kind === "shared" && <SharedForm item={req.item} done={close} />}
      </Sheet>
    </EditorCtx.Provider>
  );
}

function QuickAdd({ open }: { open: (r: EditorRequest) => void }) {
  const options: { label: string; hint: string; emoji: string; r: EditorRequest }[] = [
    { label: "Spent something", hint: "Coffee, groceries, a taxi", emoji: "🧾", r: { kind: "txn", direction: "out" } },
    { label: "Money in", hint: "Already in your account", emoji: "💰", r: { kind: "txn", direction: "in" } },
    { label: "Bill before payday", hint: "Rent cheque, DEWA, instalment", emoji: "🏠", r: { kind: "bill" } },
    { label: "Expected income", hint: "Tracked, never counted early", emoji: "🗓️", r: { kind: "income" } },
    { label: "Wish", hint: "Something to save for", emoji: "🎁", r: { kind: "wish" } },
    { label: "Renewal or appointment", hint: "Emirates ID, insurance, dentist", emoji: "📅", r: { kind: "event" } },
    { label: "Money owed to you", hint: "Refund, deposit, reimbursement", emoji: "🤝", r: { kind: "owed" } },
  ];
  return (
    <ul className="list">
      {options.map((o) => (
        <li key={o.label} className="item">
          <span className="icon" aria-hidden="true">{o.emoji}</span>
          <span className="grow"><b>{o.label}</b><small>{o.hint}</small></span>
          <button type="button" className="btn small soft" onClick={() => open(o.r)} aria-label={`Add: ${o.label}`}>Add</button>
        </li>
      ))}
    </ul>
  );
}

function Actions({ done, label = "Save", extra }: { done: () => void; label?: string; extra?: ReactNode }) {
  return (
    <div className="form-actions">
      {extra}
      <span className="spacer" />
      <button type="button" className="btn ghost" onClick={done}>Cancel</button>
      <button type="submit" className="btn primary">{label}</button>
    </div>
  );
}

function CategorySelect({ value, onChange }: { value: Category; onChange: (c: Category) => void }) {
  return (
    <label>
      Category
      <select value={value} onChange={(e) => onChange(e.target.value as Category)}>
        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>)}
      </select>
    </label>
  );
}

function useMoney(initial?: number) {
  const [value, setValue] = useState(initial != null ? filsToInput(initial) : "");
  const [touched, setTouched] = useState(false);
  const parsed = parseAed(value, { allowZero: false });
  return { value, setValue, touched, setTouched, fils: parsed.ok ? parsed.fils : null, error: touched && !parsed.ok ? parsed.message : null };
}

function useMoneyAllowZero(initial?: number) {
  const [value, setValue] = useState(initial != null ? filsToInput(initial) : "");
  const [touched, setTouched] = useState(false);
  const parsed = parseAed(value, { allowZero: true });
  return { value, setValue, touched, setTouched, fils: parsed.ok ? parsed.fils : null, error: touched && !parsed.ok ? parsed.message : null };
}

export function PlanForm({ done }: { done: () => void }) {
  const { state, summary, today, dispatch } = useStore();
  const balance = useMoneyAllowZero(summary.actual);
  const reserve = useMoneyAllowZero(state.plan?.protectedCash ?? 0);
  const [payday, setPayday] = useState(state.plan && state.plan.payday > today ? state.plan.payday : "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    balance.setTouched(true);
    reserve.setTouched(true);
    if (balance.fils === null || reserve.fils === null) return;
    if (dispatch({ type: "setPlan", balance: balance.fils, protectedCash: reserve.fils, payday, adjustmentId: newId(), today }, "Plan updated. Your daily allowance has been recalculated.")) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      {summary.expired && <p className="notice warn">Your last payday has passed. Choose your next salary date to restart the plan.</p>}
      <MoneyField label="Current balance" hint="What your bank app shows right now. A change is logged as a balance update." value={balance.value} onChange={balance.setValue} error={balance.error} allowZero />
      <MoneyField label="Protected cash" hint="Money you never want to touch, like an emergency cushion." value={reserve.value} onChange={reserve.setValue} error={reserve.error} allowZero />
      <label>
        Next salary date
        <span className="hint">Days are counted in Dubai time, including today and excluding payday.</span>
        <input type="date" required min={addDays(today, 1)} value={payday} onChange={(e) => setPayday(e.target.value)} />
      </label>
      <Actions done={done} />
    </form>
  );
}

function TxnForm({ item, direction = "out", preset, done }: { item?: Transaction; direction?: "out" | "in"; preset?: { amount?: number; note?: string; wishId?: string }; done: () => void }) {
  const { today, dispatch } = useStore();
  const isIn = item ? item.amount > 0 : direction === "in";
  const amount = useMoney(item ? Math.abs(item.amount) : preset?.amount);
  const [note, setNote] = useState(item?.note ?? preset?.note ?? "");
  const [date, setDate] = useState(item?.date ?? today);
  const [category, setCategory] = useState<Category>(item?.category ?? (isIn ? "other" : "groceries"));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    const txn: Transaction = { id: item?.id ?? newId(), date, amount: isIn ? amount.fils : -amount.fils, kind: item?.kind ?? (isIn ? "income" : "expense"), category, note, refId: item?.refId ?? null };
    const ok = item
      ? dispatch({ type: "updateTxn", txn }, "Transaction updated.")
      : dispatch({ type: "addTxn", txn, wishId: preset?.wishId }, isIn ? `Added ${formatAed(amount.fils)} to your balance.` : `Recorded ${formatAed(amount.fils)}${note ? ` for ${note}` : ""}.`);
    if (ok) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <MoneyField label="Amount" value={amount.value} onChange={amount.setValue} error={amount.error} autoFocus />
      <label>Description<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder={isIn ? "e.g. Freelance payment" : "e.g. Weekly groceries"} required /></label>
      <div className="form-grid">
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        <CategorySelect value={category} onChange={setCategory} />
      </div>
      <Actions done={done} label={item ? "Save" : isIn ? "Add money in" : "Record expense"}
        extra={item && item.kind === "expense" ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteTxn", id: item.id }, "Transaction removed.") && done()}>Delete</button> : undefined} />
    </form>
  );
}

function BillForm({ item, done }: { item?: Bill; done: () => void }) {
  const { today, dispatch } = useStore();
  const amount = useMoney(item?.amount);
  const [name, setName] = useState(item?.name ?? "");
  const [due, setDue] = useState(item?.due ?? addDays(today, 7));
  const [kind, setKind] = useState<BillKind>(item?.kind ?? "bill");
  const [category, setCategory] = useState<Category>(item?.category ?? "housing");
  const [every, setEvery] = useState(String(item?.repeat?.everyMonths ?? 0));
  const [remaining, setRemaining] = useState(item?.repeat?.remaining ? String(item.repeat.remaining) : "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    const everyMonths = Number(every);
    const bill: Bill = {
      id: item?.id ?? newId(), seriesId: item?.seriesId ?? newId(), name, amount: amount.fils, due, category, kind, paidTxnId: null,
      repeat: everyMonths > 0 ? { everyMonths, remaining: remaining ? Number(remaining) : null, anchorDay: Number(due.slice(8)) } : null,
    };
    if (dispatch({ type: "saveBill", bill }, item ? "Bill updated." : `${name} added. It's set aside until you mark it paid.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <Segmented label="Type" value={kind} onChange={(k) => { setKind(k); if (k === "rent_cheque") { setEvery("3"); setCategory("housing"); } if (k === "instalment") setEvery("1"); }}
        options={[{ id: "bill", label: "Bill" }, { id: "rent_cheque", label: "Rent cheque" }, { id: "instalment", label: "Instalment" }]} />
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={kind === "rent_cheque" ? "Rent cheque 2 of 4" : "e.g. DEWA"} required /></label>
      <MoneyField label="Amount" value={amount.value} onChange={amount.setValue} error={amount.error} />
      <div className="form-grid">
        <label>Due date<input type="date" value={due} onChange={(e) => setDue(e.target.value)} required /></label>
        <CategorySelect value={category} onChange={setCategory} />
        <label>
          Repeats
          <select value={every} onChange={(e) => setEvery(e.target.value)}>
            <option value="0">Doesn&apos;t repeat</option>
            <option value="1">Every month</option>
            <option value="2">Every 2 months</option>
            <option value="3">Every 3 months (4 cheques)</option>
            <option value="4">Every 4 months (3 cheques)</option>
            <option value="6">Every 6 months (2 cheques)</option>
            <option value="12">Every year</option>
          </select>
        </label>
        {every !== "0" && (
          <label>Payments left<span className="hint">Including this one. Blank = ongoing.</span>
            <input inputMode="numeric" value={remaining} onChange={(e) => setRemaining(e.target.value.replace(/\D/g, ""))} placeholder="Ongoing" />
          </label>
        )}
      </div>
      <Actions done={done} extra={item ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteBill", id: item.id }, "Bill removed.") && done()}>Delete</button> : undefined} />
    </form>
  );
}

function IncomeForm({ item, done }: { item?: Income; done: () => void }) {
  const { state, dispatch } = useStore();
  const amount = useMoney(item?.amount);
  const [name, setName] = useState(item?.name ?? "Salary");
  const [expected, setExpected] = useState(item?.expected ?? state.plan?.payday ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    if (dispatch({ type: "saveIncome", income: { id: item?.id ?? newId(), name, amount: amount.fils, expected, receivedTxnId: null } }, "Saved. It won't count until you mark it received.")) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <p className="notice small">Expected income is never added to your balance early. Mark it received when it lands.</p>
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
      <MoneyField label="Amount" value={amount.value} onChange={amount.setValue} error={amount.error} />
      <label>Expected on<input type="date" value={expected} onChange={(e) => setExpected(e.target.value)} required /></label>
      <Actions done={done} extra={item ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteIncome", id: item.id }, "Removed.") && done()}>Delete</button> : undefined} />
    </form>
  );
}

const GOAL_EMOJIS = ["🌴", "💍", "✨", "🏡", "🚗", "🎓", "🧾", "💳", "🕋", "👶", "🐪", "✈️"];

function GoalForm({ item, type: initialType, done }: { item?: Goal; type?: GoalType; done: () => void }) {
  const { dispatch, state } = useStore();
  const [type, setType] = useState<GoalType>(item?.type ?? initialType ?? "savings");
  const target = useMoney(item?.target);
  const [name, setName] = useState(item?.name ?? "");
  const [emoji, setEmoji] = useState(item?.emoji ?? GOAL_TYPES.find((g) => g.id === type)!.emoji);
  const [targetDate, setTargetDate] = useState(item?.targetDate ?? "");
  const saved = state.contributions.filter((c) => c.goalId === item?.id).reduce((s, c) => s + c.amount, 0);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    target.setTouched(true);
    if (target.fils === null) return;
    if (dispatch({ type: "saveGoal", goal: { id: item?.id ?? newId(), name, emoji, type, target: target.fils, targetDate: targetDate || null } }, item ? "Goal updated." : `${emoji} ${name} goal created. Every contribution counts.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <Segmented label="Kind of goal" value={type} onChange={(t) => { setType(t); if (!item) setEmoji(GOAL_TYPES.find((g) => g.id === t)!.emoji); }}
        options={GOAL_TYPES.map((g) => ({ id: g.id, label: g.label.replace(" goal", "") }))} />
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} placeholder={type === "debt" ? "e.g. Credit card" : type === "wedding" ? "e.g. Our wedding" : "e.g. Holiday"} required /></label>
      <div className="label">Icon
        <div className="chips" role="group" aria-label="Goal icon" style={{ marginTop: 6 }}>
          {GOAL_EMOJIS.map((e) => <button type="button" key={e} className="chip" aria-pressed={emoji === e} aria-label={`Icon ${e}`} onClick={() => setEmoji(e)}>{e}</button>)}
        </div>
      </div>
      <MoneyField label={type === "debt" ? "Amount owed" : "Target"} value={target.value} onChange={target.setValue} error={target.error} />
      <label>Target date <span className="hint">Optional</span><input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} /></label>
      <Actions done={done} extra={item ? (
        <button type="button" className="btn danger" onClick={() => {
          if (window.confirm(saved > 0 ? `Delete this goal? ${formatAed(saved)} saved since you started tracking returns to your balance.` : "Delete this goal?"))
            if (dispatch({ type: "deleteGoal", id: item.id }, "Goal deleted.")) done();
        }}>Delete</button>) : undefined} />
    </form>
  );
}

function ContributeForm({ goal, done }: { goal: Goal; done: () => void }) {
  const { today, dispatch, summary } = useStore();
  const amount = useMoney();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    const msg = goal.type === "debt" ? `Paid ${formatAed(amount.fils)} towards ${goal.name}. One step lighter.` : `${formatAed(amount.fils)} saved to ${goal.emoji} ${goal.name}. Lovely progress.`;
    if (dispatch({ type: "contribute", goalId: goal.id, contributionId: newId(), txnId: newId(), amount: amount.fils, date: today }, msg)) done();
  };
  const after = amount.fils !== null ? summary.available - amount.fils : null;
  return (
    <form onSubmit={submit} noValidate>
      <p className="muted small">This moves money out of your spendable cash once. It is never deducted a second time.</p>
      <MoneyField label="Amount" value={amount.value} onChange={amount.setValue} error={amount.error} autoFocus />
      {after !== null && (
        <p className={`notice small ${after < 0 ? "warn" : ""}`}>
          {after < 0 ? `This would leave you ${formatAed(-after)} short before payday.` : `You'd have ${formatAed(after)} left to spend before payday.`}
        </p>
      )}
      <Actions done={done} label={goal.type === "debt" ? "Record payment" : "Add to goal"} />
    </form>
  );
}

function WishForm({ item, preset, done }: { item?: Wish; preset?: { amount?: number }; done: () => void }) {
  const { today, dispatch } = useStore();
  const amount = useMoney(item?.amount ?? preset?.amount);
  const [name, setName] = useState(item?.name ?? "");
  const [emoji, setEmoji] = useState(item?.emoji ?? "🎁");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    if (dispatch({ type: "saveWish", wish: { id: item?.id ?? newId(), name, emoji, amount: amount.fils, createdAt: item?.createdAt ?? today } }, item ? "Wish updated." : `${emoji} ${name} saved to your wishlist. Nothing was spent.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <label>What is it?<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Weekend in Hatta" required autoFocus /></label>
      <MoneyField label="Price" value={amount.value} onChange={amount.setValue} error={amount.error} />
      <div className="label">Icon
        <div className="chips" role="group" aria-label="Wish icon" style={{ marginTop: 6 }}>
          {["🎁", "⛰️", "👟", "📱", "✈️", "🛋️", "⌚", "🎧", "👜", "🏝️"].map((e) => <button type="button" key={e} className="chip" aria-pressed={emoji === e} aria-label={`Icon ${e}`} onClick={() => setEmoji(e)}>{e}</button>)}
        </div>
      </div>
      <Actions done={done} extra={item ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteWish", id: item.id }, "Removed from wishlist.") && done()}>Delete</button> : undefined} />
    </form>
  );
}

function EventForm({ item, done }: { item?: LifeEvent; done: () => void }) {
  const { today, dispatch, state } = useStore();
  const [title, setTitle] = useState(item?.title ?? "");
  const [date, setDate] = useState(item?.date ?? addDays(today, 14));
  const [kind, setKind] = useState<LifeKind>(item?.kind ?? "renewal");
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [remind, setRemind] = useState(item?.remind ?? false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (dispatch({ type: "saveEvent", event: { id: item?.id ?? newId(), title, date, kind, notes, remind } }, item ? "Updated." : `${title} added to your life calendar.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <Segmented label="Type" value={kind} onChange={setKind} options={[{ id: "renewal", label: "Renewal" }, { id: "appointment", label: "Appointment" }, { id: "other", label: "Other" }]} />
      <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Emirates ID renewal" required autoFocus /></label>
      <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
      <label>Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} style={{ minHeight: 80 }} /></label>
      <label className="check">
        <input type="checkbox" checked={remind} disabled={!state.consent.reminders} onChange={(e) => setRemind(e.target.checked)} />
        <span>Remind me in the app<span className="hint">{state.consent.reminders ? "Shown on your overview from 14 days before." : "Turn on reminders in Settings first. We only remind you with permission."}</span></span>
      </label>
      <Actions done={done} extra={item ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteEvent", id: item.id }, "Removed.") && done()}>Delete</button> : undefined} />
    </form>
  );
}

function OwedForm({ item, done }: { item?: Owed; done: () => void }) {
  const { today, dispatch } = useStore();
  const amount = useMoney(item?.amount);
  const [from, setFrom] = useState(item?.from ?? "");
  const [due, setDue] = useState(item?.due ?? addDays(today, 14));
  const [kind, setKind] = useState<OwedKind>(item?.kind ?? "refund");
  const [status, setStatus] = useState<Owed["status"]>(item?.status === "received" ? "waiting" : item?.status ?? "waiting");
  const [draft, setDraft] = useState(item?.draft ?? "");
  const regenerate = () => amount.fils !== null && setDraft(defaultDraft({ from: from || "there", amount: amount.fils, due, kind }, formatAed(amount.fils), formatDate(due, { year: true })));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    const text = draft || defaultDraft({ from, amount: amount.fils, due, kind }, formatAed(amount.fils), formatDate(due, { year: true }));
    if (dispatch({ type: "saveOwed", owed: { id: item?.id ?? newId(), from, amount: amount.fils, due, kind, status, draft: text, receivedTxnId: null } }, item ? "Updated." : `Tracking ${formatAed(amount.fils)} from ${from}. It stays out of your balance until it arrives.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <Segmented label="Type" value={kind} onChange={setKind} options={[{ id: "refund", label: "Refund" }, { id: "deposit", label: "Deposit" }, { id: "reimbursement", label: "Reimbursement" }]} />
      <label>Who owes you?<input value={from} onChange={(e) => setFrom(e.target.value)} maxLength={60} required placeholder="e.g. Old landlord" /></label>
      <MoneyField label="Amount" value={amount.value} onChange={amount.setValue} error={amount.error} />
      <div className="form-grid">
        <label>Due by<input type="date" value={due} onChange={(e) => setDue(e.target.value)} required /></label>
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value as Owed["status"])}>
            <option value="waiting">Waiting</option>
            <option value="followed_up">Followed up</option>
          </select>
        </label>
      </div>
      <label>Follow-up draft<span className="hint">Edit freely. Copy it into WhatsApp or email. We never send anything for you.</span>
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2000} placeholder="We'll write a polite draft for you when you save." />
      </label>
      <Actions done={done} extra={<>
        <button type="button" className="btn ghost" onClick={regenerate} disabled={amount.fils === null}>Write draft for me</button>
        {item && <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteOwed", id: item.id }, "Removed.") && done()}>Delete</button>}
      </>} />
    </form>
  );
}

function MemberForm({ item, done }: { item?: Member; done: () => void }) {
  const { dispatch, state } = useStore();
  const [name, setName] = useState(item?.name ?? "");
  const [email, setEmail] = useState(item?.email ?? "");
  const income = useMoneyAllowZero(item?.income ?? 0);
  const [consent, setConsent] = useState(item?.consent ?? "pending");
  const isMe = item?.isMe ?? false;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    income.setTouched(true);
    if (income.fils === null) return;
    const member: Member = { id: item?.id ?? newId(), name, email, isMe, income: income.fils, consent: isMe ? "accepted" : consent };
    if (dispatch({ type: "saveMember", member }, item ? "Saved." : `Invitation for ${name} recorded. They're only included once they agree.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      {!isMe && <p className="notice small">Household members never see your private balance, ledger, goals or wishes. They only see shared costs once they accept.</p>}
      <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoFocus /></label>
      {!isMe && <label>Email <span className="hint">Used to send an invitation when cloud sync is on.</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
      <MoneyField label="Monthly income for proportional splits" hint={isMe ? "Only used to weight proportional splits." : "Only enter what they've agreed to share."} value={income.value} onChange={income.setValue} error={income.error} allowZero />
      {!isMe && state.mode !== "cloud" && (
        <label>Their answer
          <span className="hint">On this device you record what they told you. With cloud sync, only they can accept.</span>
          <select value={consent} onChange={(e) => setConsent(e.target.value as Member["consent"])}>
            <option value="pending">Invited, waiting for their answer</option>
            <option value="accepted">They agreed to share costs</option>
            <option value="declined">They declined</option>
          </select>
        </label>
      )}
      <Actions done={done} label={item ? "Save" : "Invite"} extra={item && !isMe ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteMember", id: item.id }, `${item.name} removed from your household.`) && done()}>Remove</button> : undefined} />
    </form>
  );
}

function SharedForm({ item, done }: { item?: SharedCost; done: () => void }) {
  const { today, dispatch, state } = useStore();
  const amount = useMoney(item?.amount);
  const [name, setName] = useState(item?.name ?? "");
  const [due, setDue] = useState(item?.due ?? addDays(today, 7));
  const [category, setCategory] = useState<Category>(item?.category ?? "utilities");
  const [split, setSplit] = useState<SplitMode>(item?.split ?? "equal");
  const people = state.members.filter((m) => m.isMe || m.consent === "accepted");
  const [custom, setCustom] = useState<Record<string, string>>(() =>
    Object.fromEntries(people.map((m) => [m.id, item?.custom[m.id] != null ? String(item.custom[m.id] / 100) : String(Math.floor(100 / Math.max(1, people.length)))])),
  );
  const customBp = Object.fromEntries(Object.entries(custom).map(([k, v]) => [k, Math.round(Number(v || 0) * 100)]));
  const customTotal = Object.values(customBp).reduce((a, b) => a + b, 0);
  const preview: SharedCost | null = amount.fils !== null ? { id: "p", name, amount: amount.fils, due, category, split, custom: customBp, paidTxnId: null } : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    amount.setTouched(true);
    if (amount.fils === null) return;
    const cost: SharedCost = { id: item?.id ?? newId(), name, amount: amount.fils, due, category, split, custom: split === "custom" ? customBp : {}, paidTxnId: null };
    if (dispatch({ type: "saveShared", cost }, item ? "Shared cost updated." : `${name} added. Only your share counts against your plan.`)) done();
  };
  return (
    <form onSubmit={submit} noValidate>
      <label>What is it?<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder="e.g. Home internet" /></label>
      <MoneyField label="Total cost" value={amount.value} onChange={amount.setValue} error={amount.error} />
      <div className="form-grid">
        <label>Due date<input type="date" value={due} onChange={(e) => setDue(e.target.value)} required /></label>
        <CategorySelect value={category} onChange={setCategory} />
      </div>
      <Segmented label="Split" value={split} onChange={setSplit} options={[{ id: "equal", label: "Equal" }, { id: "proportional", label: "By income" }, { id: "custom", label: "Custom %" }]} />
      {split === "custom" && (
        <fieldset style={{ border: 0, padding: 0, margin: "0 0 10px" }}>
          <legend className="label" style={{ marginBottom: 6 }}>Shares (must total 100%) · now {customTotal / 100}%</legend>
          <div className="form-grid">
            {people.map((m) => (
              <label key={m.id}>{m.name} %<input inputMode="decimal" value={custom[m.id] ?? ""} onChange={(e) => setCustom({ ...custom, [m.id]: e.target.value.replace(/[^\d.]/g, "") })} /></label>
            ))}
          </div>
        </fieldset>
      )}
      {preview && (split !== "custom" || customTotal === 10000) && (
        <p className="notice small">Your share: <b className="num">{formatAed(myShare(preview, state.members), { exact: true })}</b> of {formatAed(preview.amount)}. {state.members.some((m) => !m.isMe && m.consent === "pending") && "Pending invitees aren't included until they accept."}</p>
      )}
      <Actions done={done} extra={item ? <button type="button" className="btn danger" onClick={() => dispatch({ type: "deleteShared", id: item.id }, "Shared cost removed.") && done()}>Delete</button> : undefined} />
    </form>
  );
}

export { kindLabel };
