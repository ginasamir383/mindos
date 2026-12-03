-- MINDOS database schema (PostgreSQL / Supabase)
-- Phase 1 output. Every user table is isolated with Row Level Security.

create extension if not exists "pgcrypto";
create extension if not exists "vector";

-- ============ PROFILES & SETTINGS ============
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  language text not null default 'ar' check (language in ('ar','en')),
  timezone text not null default 'Africa/Cairo',
  theme text not null default 'system' check (theme in ('light','dark','system')),
  theme_palette text not null default 'midnight',   -- color palette chosen by the user (Run 17)
  theme_mode text not null default 'dark' check (theme_mode in ('light','dark')),
  privacy jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  memory_enabled boolean not null default true,
  ai_actions_enabled boolean not null default true,
  ai_settings jsonb not null default '{}',
  voice_settings jsonb not null default '{"push_to_talk": true}',
  notification_prefs jsonb not null default '{"reminders": true, "briefing": true, "suggestions": true, "overdue": true}',
  updated_at timestamptz not null default now()
);

create table public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_name text,
  platform text not null check (platform in ('web','android','ios')),
  push_token text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- ============ AI ASSISTANT ============
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system','tool')),
  content text not null,
  audio_url text,
  tool_calls jsonb,
  created_at timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

-- Six memory kinds from the spec (section 5)
create type memory_kind as enum ('profile','goals','projects','tasks','conversation','knowledge');

create table public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind memory_kind not null,
  key text,
  content text not null,
  embedding vector(1536),
  sensitive boolean not null default false,
  consent_given boolean not null default false,
  status text not null default 'active' check (status in ('active','superseded')),
  source_message_id uuid references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memories_user_kind_idx on public.memories (user_id, kind) where status = 'active';

-- ============ TASKS / GOALS / PROJECTS / CALENDAR ============
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'todo' check (status in ('todo','in_progress','done','deferred','cancelled')),
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  domain text,
  due_at timestamptz,
  recurrence jsonb,
  parent_task_id uuid references public.tasks(id) on delete cascade,
  project_id uuid,
  goal_id uuid,
  source text not null default 'manual' check (source in ('manual','ai','voice')),
  position int not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_user_status_idx on public.tasks (user_id, status, due_at);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  type text not null check (type in ('educational','career','financial','personal','health','social','creative')),
  description text,
  target_date date,
  status text not null default 'active' check (status in ('active','paused','achieved','dropped')),
  progress_pct int not null default 0 check (progress_pct between 0 and 100),
  plan jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.goal_milestones (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  due_at date,
  status text not null default 'pending' check (status in ('pending','done','skipped')),
  sort_order int not null default 0
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  final_goal text,
  status text not null default 'active' check (status in ('active','on_hold','completed','archived')),
  progress_pct int not null default 0 check (progress_pct between 0 and 100),
  deadline date,
  decision_log jsonb not null default '[]',
  risks jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_phases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  sort_order int not null default 0,
  status text not null default 'pending' check (status in ('pending','in_progress','done')),
  due_at date
);

create table public.project_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content text,
  file_url text,
  created_at timestamptz not null default now()
);

alter table public.tasks
  add constraint tasks_project_fk foreign key (project_id) references public.projects(id) on delete set null,
  add constraint tasks_goal_fk foreign key (goal_id) references public.goals(id) on delete set null;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text,
  start_at timestamptz not null,
  end_at timestamptz,
  timezone text not null default 'Africa/Cairo',
  recurrence jsonb,
  source text not null default 'internal' check (source in ('internal','google')),
  external_id text,
  reminders jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index events_user_time_idx on public.events (user_id, start_at);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  fire_at timestamptz not null,
  channel text not null default 'push' check (channel in ('push','email')),
  status text not null default 'pending' check (status in ('pending','sent','cancelled'))
);
create index reminders_due_idx on public.reminders (status, fire_at);

-- ============ NOTIFICATIONS / SUGGESTIONS / BRIEFINGS ============
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('overload','stalled_goal','schedule_conflict','deadline_risk','time_optimization')),
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','accepted','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table public.briefings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  for_date date not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, for_date)
);

-- ============ AI ACTION AUDIT (spec 20) ============
create table public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  tool_name text not null,
  input jsonb not null,
  output jsonb,
  status text not null default 'pending_approval' check (status in ('pending_approval','executed','rejected','failed')),
  created_at timestamptz not null default now(),
  executed_at timestamptz
);

-- ============ SUBSCRIPTIONS (spec 17) ============
create table public.plans (
  id text primary key,            -- 'free' | 'pro' | 'ultra'
  name text not null,
  price_cents int not null default 0,
  currency text not null default 'USD',
  interval text not null default 'month',
  features jsonb not null default '{}',
  limits jsonb not null default '{}'   -- e.g. {"ai_messages_per_day": 20, "voice_minutes_per_day": 0}
);

insert into public.plans (id, name, price_cents, features, limits) values
  ('free',  'FREE',  0,    '{"dashboard":"basic"}',        '{"ai_messages_per_day": 20, "voice": false, "memory": "limited", "analytics": false, "projects": false, "proactive": false}'),
  ('pro',   'PRO',   999,  '{"voice":true,"analytics":true,"projects":true,"proactive":true}', '{"ai_messages_per_day": 200, "voice": true, "memory": "advanced"}'),
  ('ultra', 'ULTRA', 1999, '{"integrations":true,"advanced_reports":true}', '{"ai_messages_per_day": 1000, "voice": true, "memory": "advanced"}');

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id text not null references public.plans(id) default 'free',
  status text not null default 'active' check (status in ('active','past_due','cancelled','expired')),
  provider text check (provider in ('stripe','google_play','app_store')),
  provider_sub_id text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.usage_counters (
  user_id uuid not null references auth.users(id) on delete cascade,
  period date not null,
  ai_messages int not null default 0,
  voice_seconds int not null default 0,
  primary key (user_id, period)
);

-- ============ ADMIN (spec 21) ============
create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin','support')),
  created_at timestamptz not null default now()
);

-- ============ ROW LEVEL SECURITY ============
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.user_devices enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.memories enable row level security;
alter table public.tasks enable row level security;
alter table public.goals enable row level security;
alter table public.goal_milestones enable row level security;
alter table public.projects enable row level security;
alter table public.project_phases enable row level security;
alter table public.project_notes enable row level security;
alter table public.events enable row level security;
alter table public.reminders enable row level security;
alter table public.notifications enable row level security;
alter table public.suggestions enable row level security;
alter table public.briefings enable row level security;
alter table public.ai_actions enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_counters enable row level security;
alter table public.admin_users enable row level security;

-- Owner-only policies (generated per table)
do $$
declare t text;
begin
  foreach t in array array[
    'user_settings','user_devices','conversations','messages','memories',
    'tasks','goals','goal_milestones','projects','project_phases','project_notes',
    'events','reminders','notifications','suggestions','briefings','ai_actions',
    'subscriptions','usage_counters'
  ] loop
    execute format('create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t||'_owner', t);
  end loop;
end $$;

-- profiles uses id as the user id
drop policy if exists profiles_owner on public.profiles;
create policy profiles_owner on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);

-- plans are readable by everyone signed in, writable by service role only
create policy plans_read on public.plans for select using (auth.role() = 'authenticated');

-- admin_users: only service role manages; an admin can read own row
create policy admin_self_read on public.admin_users for select using (auth.uid() = user_id);

-- Auto-create profile + settings on signup
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)));
  insert into public.user_settings (user_id) values (new.id);
  insert into public.subscriptions (user_id, plan_id) values (new.id, 'free');
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Storage buckets (created via dashboard or CLI): avatars, attachments, project-files
-- Bucket policies: owner folder per user id, same isolation model.

-- API role privileges (RLS still governs row-level access).
-- The anon role intentionally gets NO grants: unauthenticated reads are denied.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
