-- Casting: a look-based creator collection kept apart from outreach (first brief: joi).
-- Nothing here is ever pushed to Instantly.
create table if not exists casting_runs (
  id uuid primary key default gen_random_uuid(),
  casting text not null,
  platform text not null check (platform in ('tiktok','instagram')),
  stage text not null check (stage in ('discover','profile')),
  segment text,
  query text,
  actor text not null,
  input jsonb not null default '{}',
  apify_run_id text,
  status text not null default 'running' check (status in ('running','done','failed')),
  reserved_cents int not null default 0,
  cost_usd numeric not null default 0,
  items int not null default 0,
  candidates int not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists casting_runs_status on casting_runs (casting, status, started_at desc);

create table if not exists casting_creators (
  id uuid primary key default gen_random_uuid(),
  casting text not null,
  platform text not null check (platform in ('tiktok','instagram')),
  handle text not null,
  name text, bio text, email text, followers int, avg_views int, region text,
  avatar_url text, profile_url text,
  images jsonb not null default '[]',      -- stored copies: [{"key":..., "post":...}]
  last_post_at timestamptz,
  query text,
  segment_hint text,                         -- which search found it
  status text not null default 'queued' check (status in ('queued','new','match','no_match','rules','shortlist','rejected')),
  reject_reason text,
  segment text check (segment in ('blonde_woman','rugged_man')),
  look_score int,
  look jsonb,
  run_id uuid references casting_runs(id) on delete set null,
  checked_at timestamptz,
  decided_by text,
  created_at timestamptz not null default now(),
  unique (casting, platform, handle)
);
create index if not exists casting_creators_status on casting_creators (casting, status, look_score desc);
alter table casting_runs enable row level security;
alter table casting_creators enable row level security;

-- Own spend ceiling per casting, separate from the outreach day caps.
-- Budget = settings.casting_budget_usd (dollars, whole campaign). Running runs count by reservation, finished ones by real cost.
create or replace function reserve_casting_apify_run(p_run_id uuid, p_cents int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_casting text; v_budget int; v_used int;
begin
  if p_cents < 1 or p_cents > 2000 then return false; end if;
  perform pg_advisory_xact_lock(hashtext('casting_budget'));
  select casting into v_casting from casting_runs where id = p_run_id;
  if v_casting is null then return false; end if;
  select coalesce((select (value #>> '{}')::numeric from settings where key = 'casting_budget_usd'), 250) * 100 into v_budget;
  select coalesce(sum(case when status = 'running' then reserved_cents else round(cost_usd * 100) end), 0)
    into v_used from casting_runs where casting = v_casting and id <> p_run_id;
  if v_used + p_cents > v_budget then return false; end if;
  update casting_runs set reserved_cents = p_cents where id = p_run_id;
  return true;
end $$;
revoke all on function reserve_casting_apify_run(uuid, int) from public, anon, authenticated;

insert into storage.buckets (id, name, public) values ('casting', 'casting', false) on conflict (id) do nothing;
