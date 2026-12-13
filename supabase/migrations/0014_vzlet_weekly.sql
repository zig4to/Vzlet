-- Vzlet: tedenske naloge — s splošnega seznama ("En teden") z rokom 7 dni.
-- Ločeno od dnevnega cilja: opravljena v roku +5 točk na dan opravljanja
-- (done_on), po roku (due_date < danes) -25 na dan roka in nazaj na splošni
-- seznam (status 'expired'). Točke prišteva syncTodayPointsAction /
-- settleVzletAction v pisi_vzlet_days.points.

create table if not exists public.pisi_vzlet_weekly (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  due_date date not null,
  status text not null default 'open' check (status in ('open', 'done', 'expired')),
  -- lokalni dan, ko je bila odkljukana (za +5)
  done_on date,
  created_at timestamptz not null default now()
);

create index if not exists pisi_vzlet_weekly_user_id_idx
  on public.pisi_vzlet_weekly(user_id, status);

alter table public.pisi_vzlet_weekly enable row level security;

create policy "pisi_vzlet_weekly_select_own" on public.pisi_vzlet_weekly
  for select using (user_id = auth.uid());
create policy "pisi_vzlet_weekly_insert_own" on public.pisi_vzlet_weekly
  for insert with check (user_id = auth.uid());
create policy "pisi_vzlet_weekly_update_own" on public.pisi_vzlet_weekly
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "pisi_vzlet_weekly_delete_own" on public.pisi_vzlet_weekly
  for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.pisi_vzlet_weekly to authenticated;
