-- Push (FCM HTTP v1) support. Applied 2026-12-03.
-- app_secrets: server-only key/value store (service account JSON lives here).
-- No policy for anon/authenticated: only the service role can read or write it.
create table if not exists public.app_secrets (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
grant select, insert, update, delete on public.app_secrets to service_role;

-- push_tokens: one row per device FCM token a user's app registered.
create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null,
  platform text not null default 'android',
  updated_at timestamptz not null default now(),
  unique (user_id, token)
);
alter table public.push_tokens enable row level security;
drop policy if exists "own push tokens" on public.push_tokens;
create policy "own push tokens" on public.push_tokens
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.push_tokens to authenticated;
grant select, insert, update, delete on public.push_tokens to service_role;
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);
