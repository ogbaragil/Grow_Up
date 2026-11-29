-- Grow UP — account deletion requests
-- Safe to run more than once. The Delete Your Account page used to insert into
-- this table straight from the browser; it now goes through the
-- request-account-deletion edge function, which writes with the service role.
-- So the table needs no browser (anon) access at all.

create table if not exists public.account_deletion_requests (
  id bigint generated always as identity primary key,
  email text not null,
  requested_at timestamptz not null default now()
);

create index if not exists account_deletion_requests_email_time
  on public.account_deletion_requests (email, requested_at desc);

alter table public.account_deletion_requests enable row level security;
-- No policies: only the service role (the edge function) can read or write.
-- If an older "anyone can insert" policy exists, it can be dropped once the
-- new page is live, e.g.:
--   drop policy if exists "<policy name>" on public.account_deletion_requests;

-- When the "your account has been deleted" email went out (set by the
-- send-deletion-confirmation edge function). Null = not confirmed yet.
alter table public.account_deletion_requests
  add column if not exists confirmation_sent_at timestamptz;
