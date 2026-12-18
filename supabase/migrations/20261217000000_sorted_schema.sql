-- sorted. — Supabase schema
-- All money is stored as bigint fils (1 AED = 100 fils). All dates are Dubai calendar dates.
-- Every personal table is private to its owner via row level security.
-- Household data is visible only to members who have accepted an invitation.

create extension if not exists pgcrypto;

-- ───────────────────────── Personal (private) tables ─────────────────────────

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  theme smallint not null default 0 check (theme between 0 and 2),
  onboarded boolean not null default false,
  consent_reminders boolean not null default false,
  consent_household boolean not null default false,
  consent_updated_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.plans (
  user_id uuid primary key references auth.users (id) on delete cascade default auth.uid(),
  opening_balance bigint not null check (opening_balance >= 0),
  opening_date date not null,
  protected_cash bigint not null default 0 check (protected_cash >= 0),
  payday date not null,
  updated_at timestamptz not null default now()
);

create table public.transactions (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null check (length(id) between 1 and 64),
  date date not null,
  amount bigint not null check (amount <> 0),
  kind text not null check (kind in ('expense','income','bill','goal','household','adjustment','owed')),
  category text not null default 'other',
  note text not null default '' check (length(note) <= 200),
  ref_id text,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
-- Database-level guard against paying the same obligation twice.
create unique index transactions_one_payment_per_ref
  on public.transactions (user_id, kind, ref_id)
  where ref_id is not null and kind in ('bill','income','owed','household');
create index transactions_by_date on public.transactions (user_id, date);

create table public.bills (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null check (length(id) between 1 and 64),
  series_id text not null,
  name text not null check (length(name) between 1 and 80),
  amount bigint not null check (amount > 0),
  due date not null,
  category text not null default 'other',
  kind text not null default 'bill' check (kind in ('bill','rent_cheque','instalment')),
  repeat_every_months smallint check (repeat_every_months between 1 and 12),
  repeat_remaining integer check (repeat_remaining >= 1),
  repeat_anchor_day smallint check (repeat_anchor_day between 1 and 31),
  paid_txn_id text,
  primary key (user_id, id),
  unique (user_id, series_id, due)
);

create table public.income (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null,
  name text not null check (length(name) between 1 and 80),
  amount bigint not null check (amount > 0),
  expected date not null,
  received_txn_id text,
  primary key (user_id, id)
);

create table public.goals (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null,
  name text not null check (length(name) between 1 and 50),
  emoji text not null default '✨',
  type text not null check (type in ('savings','emergency','wedding','debt')),
  target bigint not null check (target > 0),
  target_date date,
  primary key (user_id, id)
);

create table public.contributions (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null,
  goal_id text not null,
  date date not null,
  amount bigint not null check (amount > 0),
  txn_id text not null,
  primary key (user_id, id),
  foreign key (user_id, goal_id) references public.goals (user_id, id) on delete cascade
);

create table public.wishes (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null,
  name text not null check (length(name) between 1 and 60),
  emoji text not null default '🎁',
  amount bigint not null check (amount > 0),
  created_at date not null default current_date,
  primary key (user_id, id)
);

create table public.life_events (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null,
  title text not null check (length(title) between 1 and 80),
  date date not null,
  kind text not null check (kind in ('renewal','appointment','other')),
  notes text not null default '' check (length(notes) <= 500),
  remind boolean not null default false,
  primary key (user_id, id)
);

create table public.money_owed (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  id text not null,
  "from" text not null check (length("from") between 1 and 60),
  amount bigint not null check (amount > 0),
  due date not null,
  kind text not null check (kind in ('refund','deposit','reimbursement')),
  status text not null default 'waiting' check (status in ('waiting','followed_up','received')),
  draft text not null default '' check (length(draft) <= 2000),
  received_txn_id text,
  primary key (user_id, id)
);

-- Reminders may only be switched on when the user has consented.
create or replace function public.enforce_reminder_consent() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.remind and not coalesce((select consent_reminders from public.profiles where user_id = new.user_id), false) then
    raise exception 'reminder_consent_required' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger life_events_reminder_consent before insert or update on public.life_events
  for each row execute function public.enforce_reminder_consent();

-- ───────────────────────── Row level security: owner only ─────────────────────────

do $$
declare t text;
begin
  foreach t in array array['profiles','plans','transactions','bills','income','goals','contributions','wishes','life_events','money_owed'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format($p$create policy "%1$s_owner_all" on public.%1$I for all to authenticated
                     using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))$p$, t);
  end loop;
end $$;

-- ───────────────────────── Household (shared with consent) ─────────────────────────

create table public.households (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null default 'Home' check (length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  id text not null,
  user_id uuid references auth.users (id) on delete cascade,  -- null until the invitee accepts
  email text not null default '',
  name text not null check (length(name) between 1 and 40),
  income bigint not null default 0 check (income >= 0),       -- split weight the member chose to share
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  consented_at timestamptz,
  primary key (household_id, id),
  unique (household_id, user_id)
);

create table public.shared_costs (
  household_id uuid not null references public.households (id) on delete cascade,
  id text not null,
  name text not null check (length(name) between 1 and 80),
  amount bigint not null check (amount > 0),
  due date not null,
  category text not null default 'other',
  split text not null default 'equal' check (split in ('equal','proportional','custom')),
  custom jsonb not null default '{}'::jsonb,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (household_id, id)
);

create table public.shared_cost_payments (
  household_id uuid not null,
  cost_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  txn_id text not null,
  amount bigint not null check (amount > 0),
  paid_on date not null,
  primary key (household_id, cost_id, user_id),          -- one payment per member per cost
  foreign key (household_id, cost_id) references public.shared_costs (household_id, id) on delete cascade
);

-- Membership check used by policies. security definer avoids recursive policy evaluation.
create or replace function public.is_household_member(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.households h where h.id = hid and h.owner_id = auth.uid())
      or exists (select 1 from public.household_members m
                 where m.household_id = hid and m.user_id = auth.uid() and m.status = 'accepted');
$$;
revoke all on function public.is_household_member(uuid) from public;
grant execute on function public.is_household_member(uuid) to authenticated;

create or replace function public.is_household_owner(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.households h where h.id = hid and h.owner_id = auth.uid());
$$;
create or replace function public.has_pending_invite(hid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.household_members m where m.household_id = hid and m.status = 'pending'
                 and lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and m.email <> '');
$$;
revoke all on function public.is_household_owner(uuid) from public;
revoke all on function public.has_pending_invite(uuid) from public;
grant execute on function public.is_household_owner(uuid), public.has_pending_invite(uuid) to authenticated;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.shared_costs enable row level security;
alter table public.shared_cost_payments enable row level security;
alter table public.households force row level security;
alter table public.household_members force row level security;
alter table public.shared_costs force row level security;
alter table public.shared_cost_payments force row level security;

create policy households_select on public.households for select to authenticated
  using (owner_id = (select auth.uid()) or public.is_household_member(id)
         or public.has_pending_invite(id));
create policy households_insert on public.households for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy households_update on public.households for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy households_delete on public.households for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Members see each other; an invitee sees only their own pending invitation row.
create policy members_select on public.household_members for select to authenticated
  using (public.is_household_member(household_id)
         or user_id = (select auth.uid())
         or (status = 'pending' and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))));
-- Only the owner invites, and invitations always start pending without a linked account.
create policy members_insert on public.household_members for insert to authenticated
  with check (public.is_household_owner(household_id)
              and ((status = 'pending' and user_id is null) or user_id = (select auth.uid())));
create policy members_update on public.household_members for update to authenticated
  using (public.is_household_owner(household_id)
         or user_id = (select auth.uid()))
  with check (public.is_household_owner(household_id)
              or user_id = (select auth.uid()));
create policy members_delete on public.household_members for delete to authenticated
  using (public.is_household_owner(household_id)
         or user_id = (select auth.uid()));

-- Consent belongs to the invitee: status and account links change only through respond_to_invitation().
create or replace function public.protect_member_consent() returns trigger
language plpgsql set search_path = public as $$
begin
  if (new.status is distinct from old.status or new.user_id is distinct from old.user_id)
     and coalesce(current_setting('sorted.consent_rpc', true), '') <> 'on' then
    raise exception 'consent_changes_need_invitee' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger household_members_consent before update on public.household_members
  for each row execute function public.protect_member_consent();

create policy shared_costs_member_all on public.shared_costs for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy payments_select on public.shared_cost_payments for select to authenticated
  using (public.is_household_member(household_id));
create policy payments_insert on public.shared_cost_payments for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_household_member(household_id));
create policy payments_delete on public.shared_cost_payments for delete to authenticated
  using (user_id = (select auth.uid()));

-- ───────────────────────── Atomic operations ─────────────────────────
-- These run as the caller (security invoker), so every statement is still checked by RLS.

create or replace function public.add_months_anchored(d date, n int, anchor int) returns date
language sql immutable as $$
  select make_date(extract(year from t)::int, extract(month from t)::int,
                   least(anchor, extract(day from (t + interval '1 month - 1 day'))::int))
  from (select (date_trunc('month', d) + make_interval(months => n))::date as t) s;
$$;

-- Pay a bill: record the cash movement, mark the bill paid and schedule the next cheque/instalment.
create or replace function public.pay_bill(p_bill_id text, p_txn_id text, p_next_bill_id text, p_date date)
returns void language plpgsql security invoker set search_path = public as $$
declare b public.bills;
begin
  select * into b from public.bills where user_id = auth.uid() and id = p_bill_id for update;
  if not found then raise exception 'bill_not_found' using errcode = 'P0002'; end if;
  if b.paid_txn_id is not null then raise exception 'already_paid' using errcode = 'P0001'; end if;

  insert into public.transactions (user_id, id, date, amount, kind, category, note, ref_id)
  values (auth.uid(), p_txn_id, p_date, -b.amount, 'bill', b.category, b.name, b.id);
  update public.bills set paid_txn_id = p_txn_id where user_id = auth.uid() and id = b.id;

  if b.repeat_every_months is not null and (b.repeat_remaining is null or b.repeat_remaining > 1) then
    insert into public.bills (user_id, id, series_id, name, amount, due, category, kind,
                              repeat_every_months, repeat_remaining, repeat_anchor_day)
    values (auth.uid(), p_next_bill_id, b.series_id, b.name, b.amount,
            public.add_months_anchored(b.due, b.repeat_every_months, coalesce(b.repeat_anchor_day, extract(day from b.due)::int)),
            b.category, b.kind, b.repeat_every_months,
            case when b.repeat_remaining is null then null else b.repeat_remaining - 1 end,
            b.repeat_anchor_day)
    on conflict (user_id, series_id, due) do nothing;
  end if;
end $$;

create or replace function public.receive_income(p_income_id text, p_txn_id text, p_date date)
returns void language plpgsql security invoker set search_path = public as $$
declare i public.income;
begin
  select * into i from public.income where user_id = auth.uid() and id = p_income_id for update;
  if not found then raise exception 'income_not_found' using errcode = 'P0002'; end if;
  if i.received_txn_id is not null then raise exception 'already_received' using errcode = 'P0001'; end if;
  insert into public.transactions (user_id, id, date, amount, kind, category, note, ref_id)
  values (auth.uid(), p_txn_id, p_date, i.amount, 'income', 'other', i.name, i.id);
  update public.income set received_txn_id = p_txn_id where user_id = auth.uid() and id = i.id;
end $$;

create or replace function public.receive_owed(p_owed_id text, p_txn_id text, p_date date)
returns void language plpgsql security invoker set search_path = public as $$
declare o public.money_owed;
begin
  select * into o from public.money_owed where user_id = auth.uid() and id = p_owed_id for update;
  if not found then raise exception 'owed_not_found' using errcode = 'P0002'; end if;
  if o.received_txn_id is not null then raise exception 'already_received' using errcode = 'P0001'; end if;
  insert into public.transactions (user_id, id, date, amount, kind, category, note, ref_id)
  values (auth.uid(), p_txn_id, p_date, o.amount, 'owed', 'other', initcap(o.kind) || ' from ' || o."from", o.id);
  update public.money_owed set received_txn_id = p_txn_id, status = 'received' where user_id = auth.uid() and id = o.id;
end $$;

create or replace function public.contribute(p_goal_id text, p_contribution_id text, p_txn_id text, p_amount bigint, p_date date)
returns void language plpgsql security invoker set search_path = public as $$
declare g public.goals;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'amount_must_be_positive' using errcode = 'P0001'; end if;
  select * into g from public.goals where user_id = auth.uid() and id = p_goal_id;
  if not found then raise exception 'goal_not_found' using errcode = 'P0002'; end if;
  insert into public.transactions (user_id, id, date, amount, kind, category, note, ref_id)
  values (auth.uid(), p_txn_id, p_date, -p_amount, 'goal', 'other',
          case when g.type = 'debt' then 'Payment to ' else 'Saved to ' end || g.name, g.id);
  insert into public.contributions (user_id, id, goal_id, date, amount, txn_id)
  values (auth.uid(), p_contribution_id, g.id, p_date, p_amount, p_txn_id);
end $$;

-- Pay my share of a household cost exactly once.
create or replace function public.pay_shared_share(p_household_id uuid, p_cost_id text, p_txn_id text, p_amount bigint, p_date date)
returns void language plpgsql security invoker set search_path = public as $$
declare c public.shared_costs;
begin
  select * into c from public.shared_costs where household_id = p_household_id and id = p_cost_id for update;
  if not found then raise exception 'cost_not_found' using errcode = 'P0002'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > c.amount then raise exception 'invalid_share' using errcode = 'P0001'; end if;
  insert into public.shared_cost_payments (household_id, cost_id, user_id, txn_id, amount, paid_on)
  values (p_household_id, p_cost_id, auth.uid(), p_txn_id, p_amount, p_date);   -- PK rejects duplicates
  insert into public.transactions (user_id, id, date, amount, kind, category, note, ref_id)
  values (auth.uid(), p_txn_id, p_date, -p_amount, 'household', c.category, c.name || ' (your share)', c.id);
end $$;

-- Create a household with the caller as its first, accepted member.
create or replace function public.create_household(p_name text, p_member_id text, p_display_name text, p_income bigint)
returns uuid language plpgsql security invoker set search_path = public as $$
declare hid uuid;
begin
  if not coalesce((select consent_household from public.profiles where user_id = auth.uid()), false) then
    raise exception 'household_consent_required' using errcode = 'P0001';
  end if;
  insert into public.households (owner_id, name) values (auth.uid(), coalesce(nullif(p_name, ''), 'Home')) returning id into hid;
  insert into public.household_members (household_id, id, user_id, email, name, income, status, consented_at)
  values (hid, p_member_id, auth.uid(), coalesce(auth.jwt() ->> 'email', ''), p_display_name, coalesce(p_income, 0), 'accepted', now());
  return hid;
end $$;

-- The invitee (matched by their verified email) accepts or declines. Nobody else can.
create or replace function public.respond_to_invitation(p_household_id uuid, p_accept boolean, p_income bigint default 0)
returns void language plpgsql security definer set search_path = public as $$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or v_email = '' then raise exception 'not_signed_in' using errcode = '42501'; end if;
  perform set_config('sorted.consent_rpc', 'on', true);
  update public.household_members
     set user_id = case when p_accept then auth.uid() else null end,
         status = case when p_accept then 'accepted' else 'declined' end,
         income = case when p_accept then greatest(coalesce(p_income, 0), 0) else 0 end,
         consented_at = now()
   where household_id = p_household_id and lower(household_members.email) = v_email and household_members.status = 'pending';
  if not found then raise exception 'invitation_not_found' using errcode = 'P0002'; end if;
  perform set_config('sorted.consent_rpc', 'off', true);
end $$;
revoke all on function public.respond_to_invitation(uuid, boolean, bigint) from public;
grant execute on function public.respond_to_invitation(uuid, boolean, bigint) to authenticated;

-- Export everything the caller owns as one JSON document.
create or replace function public.export_my_data() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where user_id = auth.uid()),
    'plan', (select to_jsonb(p) from public.plans p where user_id = auth.uid()),
    'transactions', coalesce((select jsonb_agg(t order by date) from public.transactions t where user_id = auth.uid()), '[]'),
    'bills', coalesce((select jsonb_agg(b) from public.bills b where user_id = auth.uid()), '[]'),
    'income', coalesce((select jsonb_agg(i) from public.income i where user_id = auth.uid()), '[]'),
    'goals', coalesce((select jsonb_agg(g) from public.goals g where user_id = auth.uid()), '[]'),
    'contributions', coalesce((select jsonb_agg(c) from public.contributions c where user_id = auth.uid()), '[]'),
    'wishes', coalesce((select jsonb_agg(w) from public.wishes w where user_id = auth.uid()), '[]'),
    'life_events', coalesce((select jsonb_agg(e) from public.life_events e where user_id = auth.uid()), '[]'),
    'money_owed', coalesce((select jsonb_agg(o) from public.money_owed o where user_id = auth.uid()), '[]')
  );
$$;

-- Permanently delete the caller's account. Personal rows and owned households cascade.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;

-- Table privileges: anon gets nothing; authenticated users are limited by the policies above.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
