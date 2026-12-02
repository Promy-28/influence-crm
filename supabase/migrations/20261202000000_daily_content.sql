create table public.content_batches (
  day date primary key,
  state text not null check (state in ('collecting','writing','submitting','done')),
  lease_until timestamptz,
  apify_run_id text,
  queries text[],
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.content_sources (
  id uuid primary key default gen_random_uuid(),
  day date,
  origin text not null check (origin in ('threads_search','sheet')),
  query text,
  author text,
  posted_at timestamptz,
  url text not null unique,
  text text,
  metrics jsonb,
  collected_at timestamptz not null default now()
);

create table public.content_posts (
  external_id text primary key,
  day date not null,
  account_id text not null,
  handle text,
  source_id uuid references public.content_sources(id),
  text text not null,
  form text,
  state text not null check (state in ('prepared','sending','awaiting_approval','uncertain','skipped',
    'draft','approved','queued','running','delivered','failed_before_publish','missed','not_published','cancelled')),
  error text,
  farm_state text,
  updated_at timestamptz not null default now()
);
create index content_posts_account_day_idx on public.content_posts (account_id, day);
create index content_posts_source_idx on public.content_posts (source_id);

alter table public.content_batches enable row level security;
alter table public.content_sources enable row level security;
alter table public.content_posts enable row level security;
revoke all on public.content_batches, public.content_sources, public.content_posts from public, anon, authenticated;
grant select, insert, update, delete on public.content_batches, public.content_sources, public.content_posts to service_role;

alter table public.apify_daily_budget add column content_reserved boolean not null default false;

create function public.reserve_content_apify_run(p_run_id uuid, p_cents integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  local_now timestamp := clock_timestamp() at time zone 'America/New_York';
  accepted boolean;
begin
  if p_run_id is null or p_cents is null or p_cents not between 1 and 200
    or local_now::time >= time '23:45'
    or not exists (select 1 from public.settings where key = 'content_batch_enabled' and value = 'true'::jsonb)
    or not exists (select 1 from public.settings where key = 'apify_month_budget'
                   and jsonb_typeof(value) = 'number' and value > '0'::jsonb) then
    return false;
  end if;

  insert into public.apify_daily_budget as budget (budget_day, reserved_cents, auto_reserved, content_reserved, run_ids)
    values (local_now::date, p_cents, false, true, array[p_run_id])
  on conflict (budget_day) do update set
    reserved_cents = budget.reserved_cents + excluded.reserved_cents,
    content_reserved = true,
    run_ids = budget.run_ids || excluded.run_ids
  where budget.reserved_cents + excluded.reserved_cents <= 200
    and not budget.content_reserved
    and not (p_run_id = any(budget.run_ids))
  returning true into accepted;

  return coalesce(accepted, false);
end;
$$;
revoke all on function public.reserve_content_apify_run(uuid,integer) from public, anon, authenticated;
grant execute on function public.reserve_content_apify_run(uuid,integer) to service_role;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.content_batch_wake() returns void language plpgsql security definer set search_path = public as $$
declare u text;
begin
  if not exists (select 1 from settings where key = 'content_batch_enabled' and value = 'true'::jsonb) then return; end if;
  select value #>> '{}' into u from settings where key = 'content_cron_url';
  if u is null or u = '' then return; end if;
  perform net.http_post(url := u, body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 5000);
end $$;
revoke all on function public.content_batch_wake() from public, anon, authenticated;

select cron.schedule('content-batch', '*/5 * * * *', 'select public.content_batch_wake()');
