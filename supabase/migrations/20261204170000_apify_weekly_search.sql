-- Weekly search: on the search day the daily Apify cap is apify_search_day_cap (default $40), other days apify_daily_cap (default $2).
-- The reservation ledger stays: every run still reserves its full cap before it starts.
alter table public.apify_daily_budget drop constraint if exists apify_daily_budget_reserved_cents_check;
alter table public.apify_daily_budget add constraint apify_daily_budget_reserved_cents_check check (reserved_cents between 1 and 20000);

create or replace function public.reserve_apify_run(p_run_id uuid, p_cents integer, p_automatic boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  local_now timestamp := clock_timestamp() at time zone 'America/New_York';
  weekly boolean := exists (select 1 from public.settings where key = 'search_mode' and value = '"weekly"'::jsonb);
  search_day boolean;
  cap integer;
  accepted boolean;
begin
  search_day := weekly and extract(dow from local_now)::int = coalesce((select (value #>> '{}')::int from public.settings where key = 'search_weekday'), 1);
  cap := case when search_day
    then coalesce((select round((value #>> '{}')::numeric * 100)::int from public.settings where key = 'apify_search_day_cap'), 4000)
    else coalesce((select round((value #>> '{}')::numeric * 100)::int from public.settings where key = 'apify_daily_cap'), 200) end;
  if p_run_id is null or p_cents is null or p_cents not between 1 and 1000 or p_automatic is null
    or local_now::time >= time '23:45'
    or not exists (select 1 from public.settings where key = 'apify_month_budget'
                   and jsonb_typeof(value) = 'number' and value > '0'::jsonb)
    or (p_automatic and not exists (select 1 from public.settings where key = 'search_mode'
                                    and value in ('"auto"'::jsonb, '"weekly"'::jsonb)))
    or p_cents > cap then
    return false;
  end if;

  insert into public.apify_daily_budget as budget (budget_day, reserved_cents, auto_reserved, run_ids)
    values (local_now::date, p_cents, p_automatic, array[p_run_id])
  on conflict (budget_day) do update set
    reserved_cents = budget.reserved_cents + excluded.reserved_cents,
    auto_reserved = budget.auto_reserved or excluded.auto_reserved,
    run_ids = budget.run_ids || excluded.run_ids
  -- "one automatic run a day" applies to the small daily mode; the weekly search day runs as many as the cap allows.
  where budget.reserved_cents + excluded.reserved_cents <= cap
    and (search_day or not (budget.auto_reserved and excluded.auto_reserved))
    and not (p_run_id = any(budget.run_ids))
  returning true into accepted;

  return coalesce(accepted, false);
end;
$$;
revoke all on function public.reserve_apify_run(uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.reserve_apify_run(uuid,integer,boolean) to service_role;
