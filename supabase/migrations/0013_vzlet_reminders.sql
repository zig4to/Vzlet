-- Vzlet: opomniki (push obvestila na telefon) za posamezna opravila.
-- - pisi_vzlet_push_subscriptions: naročnine naprav (ena vrstica na napravo).
-- - pisi_vzlet_reminders: kdaj spomniti na opravilo (remind_at, absolutni čas).
-- Pošilja Edge Function `vzlet-reminders` (supabase/functions/), ki jo pg_cron
-- kliče vsako minuto prek pg_net.

create table if not exists public.pisi_vzlet_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists pisi_vzlet_push_subscriptions_user_id_idx
  on public.pisi_vzlet_push_subscriptions(user_id);

alter table public.pisi_vzlet_push_subscriptions enable row level security;

create policy "pisi_vzlet_push_select_own" on public.pisi_vzlet_push_subscriptions
  for select using (user_id = auth.uid());
create policy "pisi_vzlet_push_insert_own" on public.pisi_vzlet_push_subscriptions
  for insert with check (user_id = auth.uid());
create policy "pisi_vzlet_push_update_own" on public.pisi_vzlet_push_subscriptions
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "pisi_vzlet_push_delete_own" on public.pisi_vzlet_push_subscriptions
  for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.pisi_vzlet_push_subscriptions to authenticated;

create table if not exists public.pisi_vzlet_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- null = testno obvestilo iz Nastavitev
  task_id uuid references public.pisi_vzlet_tasks(id) on delete cascade,
  title text not null,
  remind_at timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pisi_vzlet_reminders_due_idx
  on public.pisi_vzlet_reminders(remind_at) where sent_at is null;
create index if not exists pisi_vzlet_reminders_task_id_idx
  on public.pisi_vzlet_reminders(task_id);

alter table public.pisi_vzlet_reminders enable row level security;

create policy "pisi_vzlet_reminders_select_own" on public.pisi_vzlet_reminders
  for select using (user_id = auth.uid());
create policy "pisi_vzlet_reminders_insert_own" on public.pisi_vzlet_reminders
  for insert with check (user_id = auth.uid());
create policy "pisi_vzlet_reminders_update_own" on public.pisi_vzlet_reminders
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "pisi_vzlet_reminders_delete_own" on public.pisi_vzlet_reminders
  for delete using (user_id = auth.uid());

grant select, insert, update, delete on public.pisi_vzlet_reminders to authenticated;

-- Vsako minuto pokliči pošiljatelja. Funkcija je idempotentna (pošlje le
-- zapadle, še neposlane opomnike), zato ne potrebuje skrivnosti.
create extension if not exists pg_cron;

select cron.schedule(
  'vzlet-reminders',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://abjnxhfxjolwwxlckkje.supabase.co/functions/v1/vzlet-reminders',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{}'::jsonb
     ) $$
);
