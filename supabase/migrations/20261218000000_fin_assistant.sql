-- Fin assistant: monthly category budgets, a remembered monthly income, consent for voice
-- wake word and AI answers, per-goal monthly plan amounts and dismissed reminders.

alter table public.profiles
  add column consent_voice boolean not null default false,
  add column consent_ai boolean not null default false,
  add column monthly_income bigint check (monthly_income > 0),
  add column fin_dismissed jsonb not null default '[]'::jsonb;

alter table public.goals add column monthly bigint check (monthly > 0);

create table public.budgets (
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  category text not null check (category in ('groceries','dining','transport','housing','utilities','shopping','health',
                                             'family','fun','education','remittance','subscriptions','other')),
  amount bigint not null check (amount > 0),
  primary key (user_id, category)
);
alter table public.budgets enable row level security;
alter table public.budgets force row level security;
create policy budgets_owner_all on public.budgets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.budgets to authenticated;
revoke all on public.budgets from anon;

-- Include budgets in the personal export.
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
    'money_owed', coalesce((select jsonb_agg(o) from public.money_owed o where user_id = auth.uid()), '[]'),
    'budgets', coalesce((select jsonb_agg(b) from public.budgets b where user_id = auth.uid()), '[]')
  );
$$;
