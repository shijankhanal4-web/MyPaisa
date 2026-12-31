create table if not exists public.finance_states (
  user_id uuid primary key references auth.users (id) on delete cascade,
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.finance_states enable row level security;

revoke all on table public.finance_states from anon, public;
grant select, insert, update on table public.finance_states to authenticated;

drop policy if exists "Users can read their own finance state" on public.finance_states;
create policy "Users can read their own finance state"
  on public.finance_states for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own finance state" on public.finance_states;
create policy "Users can create their own finance state"
  on public.finance_states for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own finance state" on public.finance_states;
create policy "Users can update their own finance state"
  on public.finance_states for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
