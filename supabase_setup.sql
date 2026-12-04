create table if not exists public.my_day_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{"tasks":{},"workouts":[],"transactions":[]}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.my_day_data enable row level security;
drop policy if exists "Users can read their own MY DAY data" on public.my_day_data;
drop policy if exists "Users can insert their own MY DAY data" on public.my_day_data;
drop policy if exists "Users can update their own MY DAY data" on public.my_day_data;
create policy "Users can read their own MY DAY data" on public.my_day_data for select to authenticated using (auth.uid() = user_id);
create policy "Users can insert their own MY DAY data" on public.my_day_data for insert to authenticated with check (auth.uid() = user_id);
create policy "Users can update their own MY DAY data" on public.my_day_data for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.my_day_data to authenticated;