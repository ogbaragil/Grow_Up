-- Grow UP — Reminder emails ON by default
-- Run once in the Supabase SQL Editor, AFTER smart_email_engine_v2.sql and
-- delayed_welcome_email.sql. Safe to re-run.
--
-- What it does
--   1. New signups get reminders switched on.
--   2. Existing users who never had reminders on are switched on.
--      Anyone who had them on and later turned them off (last_sent_date is set
--      while enabled = false) is left off, so a deliberate opt-out is respected.
--   2b. Adds the daily goals update setting (on for everyone by default).
--   3. (Optional, section 3) schedules the daily send-reminders run, if you
--      don't already have a cron job for it.
--
-- Users can turn reminders off at any time in Settings → Email reminders, and
-- every reminder email now links straight there.

-- 1) Default for new rows + signup trigger --------------------------------
alter table public.growup_email_preferences
  alter column enabled set default true;

create or replace function public.handle_new_growup_user_email_preferences()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Only creates the preferences row; the welcome email is still sent by the
  -- delayed-welcome cron (see delayed_welcome_email.sql).
  insert into public.growup_email_preferences (
    user_id, email, enabled, transaction_reminder_days, monthly_balance_day,
    goal_reminders, milestone_emails, welcome_email_sent, created_at, updated_at
  )
  values (
    new.id, new.email, true, 1, 28, true, true, false, now(), now()
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_growup_email_preferences on auth.users;
create trigger on_auth_user_created_growup_email_preferences
after insert on auth.users
for each row
execute function public.handle_new_growup_user_email_preferences();

-- 1b) Daily goals update (on by default, its own switch in Settings) ------
alter table public.growup_email_preferences
  add column if not exists daily_goal_email boolean not null default true;

-- 2) Existing users ---------------------------------------------------------
-- Preview first if you like:
--   select count(*) from public.growup_email_preferences
--   where enabled = false and last_sent_date is null;
update public.growup_email_preferences
set enabled = true,
    goal_reminders = coalesce(goal_reminders, true),
    updated_at = now()
where enabled = false
  and last_sent_date is null;   -- never had a reminder: was never really "on"

-- 3) OPTIONAL — daily schedule ---------------------------------------------
-- Only run this if send-reminders is NOT already on a schedule. Check with:
--   select jobname, schedule from cron.job;
-- Uses the same Vault secrets as delayed_welcome_email.sql (project_ref,
-- service_role_key). 21:00 UTC = 8 am in Sydney/Melbourne (AEDT).
-- The function sends at most one reminder per user per day, so a second
-- schedule would not double-send reminders, but avoid running two anyway.
--
-- select cron.unschedule('growup-daily-reminders')
-- where exists (select 1 from cron.job where jobname = 'growup-daily-reminders');
--
-- select cron.schedule(
--   'growup-daily-reminders',
--   '0 21 * * *',
--   $cron$
--   select net.http_post(
--     url := 'https://'
--            || (select decrypted_secret from vault.decrypted_secrets where name = 'project_ref')
--            || '.supabase.co/functions/v1/send-reminders',
--     headers := jsonb_build_object(
--       'Authorization', 'Bearer '
--         || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key'),
--       'Content-Type', 'application/json'
--     ),
--     body := '{}'::jsonb
--   );
--   $cron$
-- );
