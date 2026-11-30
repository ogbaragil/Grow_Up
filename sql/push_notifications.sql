-- Grow UP — Phone notifications (Web Push)
-- Run once in the Supabase SQL Editor BEFORE deploying the push-subscription
-- and send-reminders functions. Safe to re-run.
--
-- What it does
--   1. growup_push_keys: holds the VAPID key pair. The push-subscription
--      function generates it on first use and stores it here, so nobody has
--      to create, copy or paste a key. RLS is on with no policies, so only the
--      service role (edge functions) can read it. Never select it into chat.
--   2. growup_push_subscriptions: one row per device that turned phone
--      notifications on (endpoint is unique per browser/device install).
--      Rows are written only by the push-subscription function, after it has
--      checked the signed-in user. A signed-in user can read their own rows.
--      Rows go when the account is deleted (on delete cascade).
--   3. growup_email_preferences.last_push_date: one push per user per day,
--      tracked separately from last_sent_date (emails).

-- 1) VAPID keys --------------------------------------------------------------
create table if not exists public.growup_push_keys (
  id smallint primary key default 1 check (id = 1),
  public_key text not null,          -- base64url, uncompressed P-256 point
  private_jwk jsonb not null,        -- ECDSA P-256 private key (JWK)
  created_at timestamptz not null default now()
);
alter table public.growup_push_keys enable row level security;
revoke all on public.growup_push_keys from anon, authenticated;

-- 2) Device subscriptions ----------------------------------------------------
create table if not exists public.growup_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0
);
create index if not exists growup_push_subscriptions_user_idx
  on public.growup_push_subscriptions (user_id);

alter table public.growup_push_subscriptions enable row level security;
revoke insert, update, delete on public.growup_push_subscriptions from anon, authenticated;

drop policy if exists "Users read own push subscriptions" on public.growup_push_subscriptions;
create policy "Users read own push subscriptions"
  on public.growup_push_subscriptions for select
  to authenticated
  using (auth.uid() = user_id);

-- 3) Daily dedupe for pushes ------------------------------------------------
alter table public.growup_email_preferences
  add column if not exists last_push_date date;

-- Check after running:
--   select count(*) from public.growup_push_subscriptions;
--   select (count(*) = 0) as no_keys_yet from public.growup_push_keys;   -- keys appear after the first "Turn on"
