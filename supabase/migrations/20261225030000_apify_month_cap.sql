-- Hard monthly ceiling for outreach Apify spend (settings.apify_month_budget, dollars, real run cost), enforced at reservation time,
-- plus an optional second search day (settings.search_weekday2, -1 = none). Casting keeps its own ceiling.
create or replace function public.reserve_apify_run(p_run_id uuid, p_cents integer, p_automatic boolean)
 returns boolean language plpgsql set search_path to '' as $function$
declare
  local_now timestamp := clock_timestamp() at time zone 'America/New_York';
  weekly boolean := exists (select 1 from public.settings where key = 'search_mode' and value = '"weekly"'::jsonb);
  dow int := extract(dow from local_now)::int;
  search_day boolean;
  cap integer;
  month_cap integer := coalesce((select round((value #>> '{}')::numeric * 100)::int from public.settings where key = 'apify_month_budget'), 0);
  month_used integer;
  accepted boolean;
begin
  search_day := weekly and (dow = coalesce((select (value #>> '{}')::int from public.settings where key = 'search_weekday'), 1)
                         or dow = coalesce((select (value #>> '{}')::int from public.settings where key = 'search_weekday2'), -1));
  cap := case when search_day
    then coalesce((select round((value #>> '{}')::numeric * 100)::int from public.settings where key = 'apify_search_day_cap'), 4000)
    else coalesce((select round((value #>> '{}')::numeric * 100)::int from public.settings where key = 'apify_daily_cap'), 200) end;
  if p_run_id is null or p_cents is null or p_cents not between 1 and 1000 or p_automatic is null
    or local_now::time >= time '23:45'
    or month_cap <= 0
    or (p_automatic and not exists (select 1 from public.settings where key = 'search_mode'
                                    and value in ('"auto"'::jsonb, '"weekly"'::jsonb)))
    or p_cents > cap then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtext('apify_month_cap'));
  -- Real cost of this month's outreach runs; a run still going counts at $3 until Apify reports its cost.
  -- (Day reservations are never released, so they overstate spend and are not used for the month.)
  select coalesce(round(sum(case when status = 'running' then greatest(coalesce(cost_usd, 0), 3) else coalesce(cost_usd, 0) end) * 100), 0)::int
    into month_used from public.runs
    where started_at >= date_trunc('month', clock_timestamp()) and id <> p_run_id;
  if month_used + p_cents > month_cap then return false; end if;

  insert into public.apify_daily_budget as budget (budget_day, reserved_cents, auto_reserved, run_ids)
    values (local_now::date, p_cents, p_automatic, array[p_run_id])
  on conflict (budget_day) do update set
    reserved_cents = budget.reserved_cents + excluded.reserved_cents,
    auto_reserved = budget.auto_reserved or excluded.auto_reserved,
    run_ids = budget.run_ids || excluded.run_ids
  where budget.reserved_cents + excluded.reserved_cents <= cap
    and (search_day or not (budget.auto_reserved and excluded.auto_reserved))
    and not (p_run_id = any(budget.run_ids))
  returning true into accepted;
  return coalesce(accepted, false);
end;
$function$;
