create table public.apify_daily_budget (
  budget_day date primary key,
  reserved_cents integer not null check (reserved_cents between 1 and 200),
  auto_reserved boolean not null,
  run_ids uuid[] not null
);
alter table public.apify_daily_budget enable row level security;
revoke all on public.apify_daily_budget from public, anon, authenticated;
grant select, insert, update on public.apify_daily_budget to service_role;

create function public.reserve_apify_run(p_run_id uuid, p_cents integer, p_automatic boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  local_now timestamp := clock_timestamp() at time zone 'America/New_York';
  accepted boolean;
begin
  if p_run_id is null or p_cents is null or p_cents not between 1 and 200 or p_automatic is null
    or local_now::time >= time '23:45'
    or not exists (select 1 from public.settings where key = 'apify_month_budget'
                   and jsonb_typeof(value) = 'number' and value > '0'::jsonb)
    or (p_automatic and not exists (select 1 from public.settings where key = 'search_mode'
                                    and value in ('"auto"'::jsonb, '"weekly"'::jsonb))) then
    return false;
  end if;

  insert into public.apify_daily_budget as budget (budget_day, reserved_cents, auto_reserved, run_ids)
    values (local_now::date, p_cents, p_automatic, array[p_run_id])
  on conflict (budget_day) do update set
    reserved_cents = budget.reserved_cents + excluded.reserved_cents,
    auto_reserved = budget.auto_reserved or excluded.auto_reserved,
    run_ids = budget.run_ids || excluded.run_ids
  where budget.reserved_cents + excluded.reserved_cents <= 200
    and not (budget.auto_reserved and excluded.auto_reserved)
    and not (p_run_id = any(budget.run_ids))
  returning true into accepted;

  return coalesce(accepted, false);
end;
$$;
revoke all on function public.reserve_apify_run(uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.reserve_apify_run(uuid,integer,boolean) to service_role;
