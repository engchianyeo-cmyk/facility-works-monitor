-- M46 (owner, Release 3 part 2, agreed 30 Nov 2026): upload sheets (CSV, e.g. saved from Excel) for a facility's rooms,
-- equipment, planned maintenance tasks and Daily round readings. Every row goes through the app's own functions as the
-- person importing, so the usual rules apply (who may add what, required fields, logging):
--   rooms     - admin_add_facility_area     (Facility Administrator / Super-Administrator)
--   equipment - create_asset                (Supervisor / Super-Administrator)
--   tasks     - create_pm_requirement (+ activate_pm_requirement)   (Supervisor / Super-Administrator)
--   readings  - save_daily_round_check / save_daily_round_item      (Facility Manager, Supervisors, Facility Administrator)
-- "Check" runs every row and then undoes everything, so the person sees what would happen; "Import" keeps the rows that
-- pass. A row already there is skipped (readings: its range is updated). At most 500 rows a time.
begin;

-- New equipment from a sheet belongs to the facility being imported into (only for its staff or the Super-Administrator).
create or replace function public.assign_asset_facility() returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_import uuid := nullif(pg_catalog.current_setting('fmworks.import_facility', true), '')::uuid;
begin
  if new.facility_id is null and v_import is not null
     and (public.current_user_role() = 'administrator' or public.facility_member(v_import)) then
    new.facility_id := v_import;
  end if;
  new.facility_id:=coalesce(new.facility_id,public.resolve_facility_for_write(auth.uid()));
  if new.facility_id is null then raise exception using errcode='23514',message='FACILITY_REQUIRED'; end if;
  if not exists(select 1 from public.sites s where s.id=new.facility_id and s.is_active) then
    raise exception using errcode='23514',message='FACILITY_INVALID';
  end if;
  return new;
end;
$function$;

create or replace function public.import_sheet(p_facility_id uuid, p_kind text, p_rows jsonb, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare
  actor jsonb := public.work_order_actor(); v_site record; r jsonb; i integer := 0; res jsonb; v_status text; v_msg text;
  results jsonb := '[]'::jsonb; added integer := 0; updated integer := 0; skipped integer := 0; failed integer := 0;
  v_asset uuid; v_check uuid; v_item uuid; v_req uuid; v_min numeric; v_max numeric; v_pos integer;
  g text;  -- shorthand for a trimmed field
begin
  if actor is null then return public.pm_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  if not (actor ->> 'role' = 'administrator' or public.facility_member(p_facility_id)) then
    return public.pm_result_error('ACCESS_DENIED', 'You can import only into a facility you are on the staff of.'); end if;
  select id, name into v_site from public.sites where id = p_facility_id and is_active;
  if not found then return public.pm_result_error('NOT_FOUND', 'Facility not found.'); end if;
  if p_kind not in ('rooms','equipment','tasks','readings') then return public.pm_result_error('VALIDATION_ERROR', 'Choose rooms, equipment, tasks or readings.'); end if;
  if pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) = 0 then return public.pm_result_error('VALIDATION_ERROR', 'The sheet has no rows.'); end if;
  if pg_catalog.jsonb_array_length(p_rows) > 500 then return public.pm_result_error('VALIDATION_ERROR', 'At most 500 rows at a time; split the sheet.'); end if;
  perform pg_catalog.set_config('fmworks.import_facility', p_facility_id::text, true);

  begin  -- everything below is undone at the end of a Check (dry run)
    for r in select value from pg_catalog.jsonb_array_elements(p_rows) loop
      i := i + 1; v_status := null; v_msg := null;
      begin
        if p_kind = 'rooms' then
          g := pg_catalog.upper(pg_catalog.btrim(coalesce(r ->> 'area_code', '')));
          if exists(select 1 from public.facility_areas where facility_id = p_facility_id and area_code = g) then
            v_status := 'skipped'; v_msg := 'Already there.';
          else
            res := public.admin_add_facility_area(p_facility_id, g, r ->> 'name', r ->> 'level');
            if coalesce((res ->> 'ok')::boolean, false) then v_status := 'added'; v_msg := 'Room added.'; else v_status := 'failed'; v_msg := res ->> 'message'; end if;
          end if;

        elsif p_kind = 'equipment' then
          g := pg_catalog.upper(pg_catalog.btrim(coalesce(r ->> 'asset_tag', '')));
          if exists(select 1 from public.assets where pg_catalog.upper(asset_tag) = g) then
            v_status := 'skipped'; v_msg := 'Asset tag already there.';
          else
            res := public.create_asset(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
              'asset_tag', g, 'name', r ->> 'name', 'asset_type', r ->> 'asset_type', 'criticality', coalesce(nullif(pg_catalog.lower(r ->> 'criticality'), ''), 'medium'),
              'lifecycle_status', 'active', 'site', v_site.name, 'location', r ->> 'location', 'description', nullif(r ->> 'description', ''),
              'manufacturer', nullif(r ->> 'manufacturer', ''), 'model', nullif(r ->> 'model', ''), 'serial_number', nullif(r ->> 'serial_number', ''))));
            if coalesce((res ->> 'ok')::boolean, false) then v_status := 'added'; v_msg := 'Equipment added.'; else v_status := 'failed'; v_msg := res ->> 'message'; end if;
          end if;

        elsif p_kind = 'tasks' then
          select a.id into v_asset from public.assets a where a.facility_id = p_facility_id and pg_catalog.upper(a.asset_tag) = pg_catalog.upper(pg_catalog.btrim(coalesce(r ->> 'asset_tag', '')));
          if v_asset is null then v_status := 'failed'; v_msg := 'No equipment with that asset tag at this facility.';
          elsif exists(select 1 from public.maintenance_requirements q join public.maintenance_requirement_revisions v on v.id = q.current_revision_id
                       where q.asset_id = v_asset and q.state <> 'inactive' and pg_catalog.lower(v.title) = pg_catalog.lower(pg_catalog.btrim(coalesce(r ->> 'title', '')))) then
            v_status := 'skipped'; v_msg := 'This equipment already has a task with that title.';
          else
            res := public.create_pm_requirement(pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
              'asset_id', v_asset, 'title', r ->> 'title', 'scope', coalesce(nullif(r ->> 'scope', ''), r ->> 'title'),
              'maintenance_type', coalesce(nullif(pg_catalog.lower(r ->> 'maintenance_type'), ''), 'preventive'),
              'interval_value', nullif(r ->> 'interval_value', ''), 'interval_unit', pg_catalog.lower(r ->> 'interval_unit'),
              'first_due_date', nullif(r ->> 'first_due_date', ''), 'default_priority', coalesce(nullif(pg_catalog.lower(r ->> 'priority'), ''), 'medium'))));
            if not coalesce((res ->> 'ok')::boolean, false) then v_status := 'failed'; v_msg := res ->> 'message';
            else
              v_req := (res -> 'requirement' ->> 'id')::uuid; v_status := 'added'; v_msg := 'Task added (Draft).';
              if pg_catalog.lower(coalesce(r ->> 'activate', 'yes')) in ('yes','y','true','1') then
                res := public.activate_pm_requirement(v_req, 'Imported from a sheet');
                if coalesce((res ->> 'ok')::boolean, false) then v_msg := 'Task added and active.'; else v_msg := 'Task added as Draft; not activated: ' || coalesce(res ->> 'message', ''); end if;
              end if;
            end if;
          end if;

        else -- readings
          g := pg_catalog.btrim(coalesce(r ->> 'check', ''));
          v_min := nullif(pg_catalog.btrim(coalesce(r ->> 'min', '')), '')::numeric; v_max := nullif(pg_catalog.btrim(coalesce(r ->> 'max', '')), '')::numeric;
          select id into v_check from public.daily_round_checks where facility_id = p_facility_id and active and pg_catalog.lower(title) = pg_catalog.lower(g) limit 1;
          if v_check is null then
            v_pos := (select coalesce(pg_catalog.max(position), 0) + 10 from public.daily_round_checks where facility_id = p_facility_id);
            res := public.save_daily_round_check(null, p_facility_id, g, nullif(r ->> 'equipment', ''), v_pos, true);
            if not coalesce((res ->> 'ok')::boolean, false) then raise exception using errcode = 'P0098', message = coalesce(res ->> 'message', 'The check could not be added.'); end if;
            v_check := (res ->> 'id')::uuid;
          end if;
          select id, position into v_item, v_pos from public.daily_round_items where check_id = v_check and active and pg_catalog.lower(label) = pg_catalog.lower(pg_catalog.btrim(coalesce(r ->> 'item', ''))) limit 1;
          if v_item is null then v_pos := (select coalesce(pg_catalog.max(position), 0) + 10 from public.daily_round_items where check_id = v_check); end if;
          res := public.save_daily_round_item(v_item, v_check, pg_catalog.btrim(coalesce(r ->> 'item', '')), nullif(pg_catalog.btrim(coalesce(r ->> 'unit', '')), ''), v_pos, true, v_min, v_max, nullif(r ->> 'guide', ''));
          if coalesce((res ->> 'ok')::boolean, false) then
            if v_item is null then v_status := 'added'; v_msg := 'Reading added.'; else v_status := 'updated'; v_msg := 'Existing reading: range and guide updated.'; end if;
          else v_status := 'failed'; v_msg := res ->> 'message'; end if;
        end if;
      exception when others then
        v_status := 'failed'; v_msg := case when sqlstate = 'P0098' then sqlerrm when sqlstate = '22P02' then 'A number or date is not valid.' when sqlerrm like 'FACILITY_%' then 'The facility could not be set.' else 'This row could not be imported.' end;
      end;
      if v_status = 'added' then added := added + 1; elsif v_status = 'updated' then updated := updated + 1; elsif v_status = 'skipped' then skipped := skipped + 1; else failed := failed + 1; end if;
      results := results || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('row', i + 1, 'status', v_status, 'message', v_msg));
    end loop;
    if not p_apply then raise exception using errcode = 'P0099', message = 'CHECK_ONLY'; end if;
  exception when sqlstate 'P0099' then null;  -- Check: undo every change, keep the results
  end;
  perform pg_catalog.set_config('fmworks.import_facility', '', true);
  if p_apply and (added + updated) > 0 then
    insert into public.activity_logs(user_id, action, actor, note)
    values ((actor ->> 'id')::uuid, 'sheet_imported', coalesce(actor ->> 'name', actor ->> 'display_name'),
      pg_catalog.jsonb_build_object('facility_id', p_facility_id, 'kind', p_kind, 'rows', i, 'added', added, 'updated', updated, 'skipped', skipped, 'failed', failed)::text);
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'applied', p_apply, 'kind', p_kind, 'rows', i,
    'added', added, 'updated', updated, 'skipped', skipped, 'failed', failed, 'results', results);
end;
$function$;
revoke all on function public.import_sheet(uuid, text, jsonb, boolean) from public, anon, service_role;
grant execute on function public.import_sheet(uuid, text, jsonb, boolean) to authenticated;

commit;
