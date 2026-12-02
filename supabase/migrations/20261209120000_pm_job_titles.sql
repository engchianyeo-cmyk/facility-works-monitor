-- M50 (owner, 2 Dec 2026 15:50, on FW-2026-0012 "Run pump 30 min; check pressure, packing, alarms; log it"):
-- "This work order should indicate that it is a weekly work order and give a more detailed title on what equipment it
-- is carrying out for." A Work Order made from planned maintenance is titled
--   <How often> · <Equipment name> (<tag>) · <task>
-- e.g. "Weekly · Sprinkler pump — electric duty (F2-FP-01) · Run pump 30 min; check pressure, packing, alarms; log it".
-- Open planned-maintenance Work Orders are retitled the same way (logged); finished ones keep their title.
begin;

create or replace function public.pm_frequency_label(p_value integer, p_unit text)
returns text language sql immutable set search_path = pg_catalog as $function$
  select case
    when p_value = 1 and p_unit = 'day' then 'Daily'
    when p_value = 1 and p_unit = 'week' then 'Weekly'
    when p_value = 2 and p_unit = 'week' then 'Fortnightly'
    when p_value = 1 and p_unit = 'month' then 'Monthly'
    when p_value = 2 and p_unit = 'month' then 'Two-monthly'
    when p_value = 3 and p_unit = 'month' then 'Quarterly'
    when p_value = 6 and p_unit = 'month' then 'Six-monthly'
    when p_value = 12 and p_unit = 'month' then 'Annual'
    when p_value = 1 and p_unit = 'year' then 'Annual'
    when p_value is null or p_unit is null then 'Planned'
    else 'Every ' || p_value || ' ' || p_unit || 's'
  end
$function$;
revoke all on function public.pm_frequency_label(integer, text) from public, anon;
grant execute on function public.pm_frequency_label(integer, text) to authenticated, service_role;

-- The full title for a planned-maintenance Work Order (null when the occurrence is unknown).
create or replace function public.pm_work_order_title(p_occurrence_id uuid, p_task text)
returns text language sql stable security definer set search_path = pg_catalog as $function$
  select pg_catalog.left(
    public.pm_frequency_label(v.interval_value, v.interval_unit) || ' · ' || a.name || ' (' || a.asset_tag || ') · ' || pg_catalog.btrim(coalesce(p_task, v.title)), 200)
  from public.pm_occurrences o
  join public.maintenance_requirement_revisions v on v.id = o.requirement_revision_id
  join public.assets a on a.id = o.asset_id
  where o.id = p_occurrence_id
$function$;
revoke all on function public.pm_work_order_title(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.pm_work_order_title_trigger()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_title text;
begin
  if new.pm_occurrence_id is null then return new; end if;
  v_title := public.pm_work_order_title(new.pm_occurrence_id, new.title);
  if v_title is not null and new.title not like '% · % (%) · %' then new.title := v_title; end if;
  return new;
end;
$function$;
revoke all on function public.pm_work_order_title_trigger() from public, anon, authenticated, service_role;
drop trigger if exists pm_work_order_title on public.work_orders;
create trigger pm_work_order_title before insert on public.work_orders
  for each row execute function public.pm_work_order_title_trigger();

-- Open planned-maintenance Work Orders get the clearer title now.
do $retitle$
declare w record; v_title text;
begin
  for w in select x.id, x.title, x.status, x.pm_occurrence_id from public.work_orders x
           where x.pm_occurrence_id is not null and x.status in ('draft','submitted','approved','assigned','in_progress','completed')
             and x.title not like '% · % (%) · %' for update loop
    v_title := public.pm_work_order_title(w.pm_occurrence_id, w.title);
    continue when v_title is null or v_title = w.title;
    update public.work_orders set title = v_title, updated_at = pg_catalog.now() where id = w.id;
    insert into public.activity_logs(work_order_id, action, from_status, to_status, actor, note)
    values (w.id, 'work_order_title_clarified', w.status, w.status, 'FMWorks (planned maintenance title)',
      pg_catalog.jsonb_build_object('previous_title', w.title, 'title', v_title, 'reason', 'Planned maintenance titles show how often and the equipment (owner, 2 Dec 2026, M50)')::text);
  end loop;
end
$retitle$;

commit;
