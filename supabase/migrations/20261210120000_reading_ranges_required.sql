-- M51 (owner, 2 Dec 2026 20:25): "Please be reminded that every test reading must be provided with a range. Hope this
-- will be the last time." A job checklist item or a Daily round item with a reading (a unit) can no longer be saved
-- without its Normal range (a low and/or a high limit). Tick-only items need none; switching an item off needs none.
-- Facility Readiness already flags Daily round readings without a range.
begin;

create or replace function public.save_checklist_item(p_requirement_id uuid, p_item_id uuid, p_section text, p_label text,
  p_unit text, p_min numeric, p_max numeric, p_guide text, p_position integer, p_active boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_actor uuid; v_fac uuid; v_item public.maintenance_checklist_items%rowtype;
  v_label text := pg_catalog.btrim(coalesce(p_label, ''));
begin
  if actor is null then return public.pm_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  v_actor := (actor ->> 'id')::uuid;
  v_fac := public.requirement_facility(p_requirement_id);
  if v_fac is null then return public.pm_result_error('NOT_FOUND', 'Planned maintenance task not found.'); end if;
  if not public.daily_round_editor(v_fac) then
    return public.pm_result_error('ACCESS_DENIED', 'The Facility Manager or a Supervisor of this facility keeps the job checklist.'); end if;
  if pg_catalog.length(v_label) < 2 then return public.pm_result_error('VALIDATION_ERROR', 'Write what is to be checked.'); end if;
  if p_min is not null and p_max is not null and p_min > p_max then return public.pm_result_error('VALIDATION_ERROR', 'The lowest normal value is above the highest.'); end if;
  -- M51 (owner, 2 Dec 2026): every reading has its Normal range.
  if nullif(pg_catalog.btrim(coalesce(p_unit, '')), '') is not null and coalesce(p_active, true) and p_min is null and p_max is null then
    return public.pm_result_error('RANGE_REQUIRED', 'Give the Normal range for this reading: the lowest and/or the highest normal value.'); end if;
  if p_item_id is null then
    insert into public.maintenance_checklist_items(requirement_id, position, section, label, reading_unit, reading_min, reading_max, guide, active, created_by, updated_by)
    values (p_requirement_id, coalesce(p_position, (select coalesce(pg_catalog.max(position), 0) + 10 from public.maintenance_checklist_items where requirement_id = p_requirement_id)),
      nullif(pg_catalog.btrim(coalesce(p_section, '')), ''), v_label, nullif(pg_catalog.btrim(coalesce(p_unit, '')), ''), p_min, p_max,
      nullif(pg_catalog.btrim(coalesce(p_guide, '')), ''), coalesce(p_active, true), v_actor, v_actor)
    returning * into v_item;
  else
    update public.maintenance_checklist_items set position = coalesce(p_position, position), section = nullif(pg_catalog.btrim(coalesce(p_section, '')), ''),
      label = v_label, reading_unit = nullif(pg_catalog.btrim(coalesce(p_unit, '')), ''), reading_min = p_min, reading_max = p_max,
      guide = nullif(pg_catalog.btrim(coalesce(p_guide, '')), ''), active = coalesce(p_active, active), updated_by = v_actor, updated_at = pg_catalog.now()
    where id = p_item_id and requirement_id = p_requirement_id returning * into v_item;
    if not found then return public.pm_result_error('NOT_FOUND', 'Checklist item not found.'); end if;
  end if;
  insert into public.activity_logs(user_id, maintenance_requirement_id, action, actor, note)
  values (v_actor, p_requirement_id, case when p_item_id is null then 'checklist_item_added' else 'checklist_item_changed' end,
    coalesce(actor ->> 'name', actor ->> 'display_name'), pg_catalog.to_jsonb(v_item)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'item', pg_catalog.to_jsonb(v_item));
end;
$function$;

revoke all on function public.save_checklist_item(uuid, uuid, text, text, text, numeric, numeric, text, integer, boolean) from public, anon, service_role;
grant execute on function public.save_checklist_item(uuid, uuid, text, text, text, numeric, numeric, text, integer, boolean) to authenticated;

create or replace function public.save_daily_round_item(p_item_id uuid, p_check_id uuid, p_label text, p_reading_unit text, p_position integer, p_active boolean,
  p_reading_min numeric default null, p_reading_max numeric default null, p_reading_guide text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_check uuid; v_facility uuid; v_id uuid;
  v_unit text := nullif(pg_catalog.btrim(coalesce(p_reading_unit, '')), '');
  v_guide text := nullif(pg_catalog.btrim(coalesce(p_reading_guide, '')), '');
  v_min numeric; v_max numeric;
begin
  v_check := coalesce((select check_id from public.daily_round_items where id = p_item_id), p_check_id);
  select facility_id into v_facility from public.daily_round_checks where id = v_check;
  if actor is null or v_facility is null or not public.daily_round_editor(v_facility) then return public.pm_result_error('ACCESS_DENIED', 'You cannot change this Daily round.'); end if;
  -- A range only applies to an item with a reading; a guide may go with any item.
  v_min := case when v_unit is not null then p_reading_min end;
  v_max := case when v_unit is not null then p_reading_max end;
  if v_min is not null and v_max is not null and v_min > v_max then return public.pm_result_error('VALIDATION_ERROR', 'The low limit must not be above the high limit.'); end if;
  -- M51 (owner, 2 Dec 2026): every reading has its Normal range.
  if v_unit is not null and coalesce(p_active, (select active from public.daily_round_items where id = p_item_id), true) and v_min is null and v_max is null then
    return public.pm_result_error('RANGE_REQUIRED', 'Give the Normal range for this reading: the low and/or the high limit.'); end if;
  if p_item_id is null then
    insert into public.daily_round_items(check_id, position, label, reading_unit, reading_min, reading_max, reading_guide, active, created_by)
    values (v_check, coalesce(p_position, 100), pg_catalog.btrim(p_label), v_unit, v_min, v_max, v_guide, coalesce(p_active, true), (actor ->> 'id')::uuid)
    returning id into v_id;
  else
    update public.daily_round_items set label = pg_catalog.btrim(p_label), reading_unit = v_unit, reading_min = v_min, reading_max = v_max, reading_guide = v_guide,
      position = coalesce(p_position, position), active = coalesce(p_active, active)
    where id = p_item_id returning id into v_id;
  end if;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor ->> 'id')::uuid, 'daily_round_item_saved', coalesce(actor ->> 'display_name', actor ->> 'name'),
    pg_catalog.jsonb_build_object('item_id', v_id, 'check_id', v_check, 'label', p_label, 'active', p_active, 'unit', v_unit, 'min', v_min, 'max', v_max, 'guide', v_guide)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id);
exception when check_violation then return public.pm_result_error('VALIDATION_ERROR', 'Give the item 2 to 300 characters, a unit of up to 20 and a guide of up to 160.');
end;
$function$;

revoke all on function public.save_daily_round_item(uuid, uuid, text, text, integer, boolean, numeric, numeric, text) from public, anon, service_role;
grant execute on function public.save_daily_round_item(uuid, uuid, text, text, integer, boolean, numeric, numeric, text) to authenticated;

commit;
