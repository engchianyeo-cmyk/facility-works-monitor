-- M45 (owner, Release 3 "Facility readiness", agreed 30 Nov 2026, started 1 Dec 2026 11:36): one call that counts what a
-- facility has set up — staff by role, rooms, drawings, equipment, maintenance tasks, O&M manuals, Daily round reading
-- ranges, duty roster, SLA, planned maintenance setting and approver — for the readiness page and Ollie's "Is my
-- facility ready?". Read-only; open to the facility's own staff and the Super-Administrator.
-- Also "Hide area": the Facility Manager or Facility Administrator of a facility (or the Super-Administrator) hides a room
-- from the Area / room lists, or shows it again, with a reason; nothing is deleted and each change is logged.
begin;

create or replace function public.facility_readiness(p_facility_id uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $function$
declare v_site record; v jsonb;
begin
  if not public.pilot_account_ready(auth.uid()) or not (public.current_user_role() = 'administrator' or public.facility_member(p_facility_id)) then
    return public.pm_result_error('ACCESS_DENIED', 'Only the facility''s own staff see its readiness.'); end if;
  select id, code, name into v_site from public.sites where id = p_facility_id and is_active;
  if not found then return public.pm_result_error('NOT_FOUND', 'Facility not found.'); end if;
  with members as (
    select m.membership_role, m.profile_id from public.facility_memberships m join public.profiles p on p.id = m.profile_id
    where m.facility_id = p_facility_id and m.active and m.effective_from <= pg_catalog.now() and (m.effective_to is null or m.effective_to > pg_catalog.now())
      and p.is_active and p.deleted_at is null
  ), live_assets as (
    select a.* from public.assets a where a.facility_id = p_facility_id and a.lifecycle_status <> 'decommissioned'
  ), active_tasks as (
    select r.* from public.maintenance_requirements r join live_assets a on a.id = r.asset_id where r.state = 'active'
  )
  select pg_catalog.jsonb_build_object(
    'ok', true, 'facility_id', v_site.id, 'code', v_site.code, 'name', v_site.name,
    'staff', (select coalesce(pg_catalog.jsonb_object_agg(membership_role, n), '{}'::jsonb) from (select membership_role, pg_catalog.count(distinct profile_id) n from members group by 1) s),
    'staff_without_mobile', (select pg_catalog.count(distinct m.profile_id) from members m join public.profiles p on p.id = m.profile_id
       where m.membership_role in ('technician','supervisor','facility_manager') and nullif(pg_catalog.btrim(coalesce(p.contact_number, '')), '') is null),
    'areas', (select pg_catalog.count(*) from public.facility_areas where facility_id = p_facility_id and active),
    'areas_hidden', (select pg_catalog.count(*) from public.facility_areas where facility_id = p_facility_id and not active),
    'areas_with_level', (select pg_catalog.count(*) from public.facility_areas where facility_id = p_facility_id and active and nullif(pg_catalog.btrim(coalesce(level, '')), '') is not null),
    'areas_placed', (select pg_catalog.count(*) from public.facility_areas where facility_id = p_facility_id and active and (map_x is not null or nullif(drawing_reference, '') is not null)),
    'drawings', (select pg_catalog.count(*) from public.facility_drawings where facility_id = p_facility_id and active),
    'assets', (select pg_catalog.count(*) from live_assets),
    'assets_critical', (select pg_catalog.count(*) from live_assets where criticality = 'critical'),
    -- Equipment whose location names none of the facility's rooms (so Ollie and the drawings cannot place it).
    'assets_without_room', (select pg_catalog.count(*) from live_assets a where not exists(select 1 from public.facility_areas f
       where f.facility_id = p_facility_id and f.active and (pg_catalog.strpos(pg_catalog.lower(a.location), pg_catalog.lower(f.name)) > 0
         or pg_catalog.lower(a.location) like pg_catalog.lower(pg_catalog.replace(f.area_code, '-', '.')) || ' %'
         or pg_catalog.lower(a.location) like pg_catalog.lower(f.area_code) || ' %'))),
    'assets_with_manual', (select pg_catalog.count(distinct d.asset_id) from public.asset_documents d join live_assets a on a.id = d.asset_id where d.active and d.kind = 'om_manual'),
    'critical_without_manual', (select pg_catalog.count(*) from live_assets a where a.criticality = 'critical'
       and not exists(select 1 from public.asset_documents d where d.asset_id = a.id and d.active and d.kind = 'om_manual')),
    'tasks', (select pg_catalog.count(*) from active_tasks),
    'critical_without_task', (select pg_catalog.count(*) from live_assets a where a.criticality = 'critical' and not exists(select 1 from active_tasks t where t.asset_id = a.id)),
    'tasks_with_checklist', (select pg_catalog.count(*) from active_tasks t where exists(select 1 from public.maintenance_checklist_items i where i.requirement_id = t.id and i.active)),
    'daily_round_enabled', coalesce((select daily_round_enabled from public.facility_settings where facility_id = p_facility_id), false),
    'round_items', (select pg_catalog.count(*) from public.daily_round_items i join public.daily_round_checks c on c.id = i.check_id where c.facility_id = p_facility_id and c.active and i.active),
    'round_readings_without_range', (select pg_catalog.count(*) from public.daily_round_items i join public.daily_round_checks c on c.id = i.check_id
       where c.facility_id = p_facility_id and c.active and i.active and i.reading_unit is not null and i.reading_min is null and i.reading_max is null),
    'roster', (select pg_catalog.jsonb_build_object('mode', r.mode, 'technicians', (select pg_catalog.count(*) from public.roster_technicians t where t.facility_id = p_facility_id))
       from public.facility_rosters r where r.facility_id = p_facility_id),
    'sla_agreements', (select pg_catalog.count(*) from public.sla_agreements where is_active and (facility_id = p_facility_id or facility_id is null)),
    'sla_own', (select pg_catalog.count(*) from public.sla_agreements where is_active and facility_id = p_facility_id),
    'pm_mode', public.facility_pm_mode(p_facility_id),
    'designated_approver', (select designated_approver_id is not null from public.facility_settings where facility_id = p_facility_id)
  ) into v;
  return v;
end;
$function$;
revoke all on function public.facility_readiness(uuid) from public, anon, service_role;
grant execute on function public.facility_readiness(uuid) to authenticated;

-- Who may hide or show a facility's rooms.
create or replace function public.facility_area_editor(p_facility_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $function$
  select public.pilot_account_ready(auth.uid()) and (public.current_user_role() = 'administrator'
    or public.active_facility_member(p_facility_id, 'facility_manager', auth.uid())
    or public.active_facility_member(p_facility_id, 'facility_administrator', auth.uid()))
$function$;
revoke all on function public.facility_area_editor(uuid) from public, anon;
grant execute on function public.facility_area_editor(uuid) to authenticated, service_role;

create or replace function public.set_facility_area_active(p_area_id uuid, p_active boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_area public.facility_areas%rowtype; v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if actor is null then return public.pm_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  select * into v_area from public.facility_areas where id = p_area_id for update;
  if not found then return public.pm_result_error('NOT_FOUND', 'Area not found.'); end if;
  if not public.facility_area_editor(v_area.facility_id) then
    return public.pm_result_error('ACCESS_DENIED', 'The Facility Manager or Facility Administrator of this facility hides or shows its rooms.'); end if;
  if p_active is null then return public.pm_result_error('VALIDATION_ERROR', 'Choose Hide or Show.'); end if;
  if v_area.active = p_active then return pg_catalog.jsonb_build_object('ok', true, 'code', 'NO_CHANGE'); end if;
  if pg_catalog.length(v_reason) < 5 then return public.pm_result_error('VALIDATION_ERROR', 'Give a reason of at least 5 characters.'); end if;
  update public.facility_areas set active = p_active where id = p_area_id;
  insert into public.activity_logs(user_id, action, actor, note)
  values ((actor ->> 'id')::uuid, case when p_active then 'facility_area_shown' else 'facility_area_hidden' end, coalesce(actor ->> 'name', actor ->> 'display_name'),
    pg_catalog.jsonb_build_object('facility_id', v_area.facility_id, 'area_id', v_area.id, 'area_code', v_area.area_code, 'name', v_area.name, 'reason', v_reason)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'active', p_active);
end;
$function$;
revoke all on function public.set_facility_area_active(uuid, boolean, text) from public, anon, service_role;
grant execute on function public.set_facility_area_active(uuid, boolean, text) to authenticated;

commit;
