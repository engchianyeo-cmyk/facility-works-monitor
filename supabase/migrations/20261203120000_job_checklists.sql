-- M44 (owner, 1 Dec 2026 10:06-10:07): a job checklist for planned maintenance Work Orders, e.g. the annual transformer
-- service and oil/insulation tests. The checklist belongs to the planned maintenance task (maintenance requirement):
-- its Facility Manager, Supervisors (and the Facility Administrator, Approver or Super-Administrator) keep the items, each
-- with an optional reading unit and Normal range and a short guide. Every Work Order generated for the task shows the
-- checklist; the assigned Technician (or a Supervisor / Facility Manager of the facility) records each item OK or
-- Not OK (Not OK needs a note), with the reading where there is one. Physical completion cannot be submitted until every
-- item is recorded. Results are kept with the Work Order and logged.
begin;

create table public.maintenance_checklist_items(
  id uuid primary key default gen_random_uuid(),
  requirement_id uuid not null references public.maintenance_requirements(id) on delete restrict,
  position integer not null default 0,
  section text,
  label text not null check (pg_catalog.length(pg_catalog.btrim(label)) between 2 and 300),
  reading_unit text,
  reading_min numeric,
  reading_max numeric,
  guide text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default pg_catalog.now(),
  updated_by uuid references public.profiles(id) on delete restrict,
  updated_at timestamptz not null default pg_catalog.now(),
  check (reading_min is null or reading_max is null or reading_min <= reading_max)
);
create index maintenance_checklist_items_requirement_idx on public.maintenance_checklist_items(requirement_id, position);

create table public.work_order_checklist_results(
  work_order_id uuid not null references public.work_orders(id) on delete restrict,
  item_id uuid not null references public.maintenance_checklist_items(id) on delete restrict,
  ok boolean not null,
  reading numeric,
  note text,
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  recorded_at timestamptz not null default pg_catalog.now(),
  primary key (work_order_id, item_id)
);

-- The facility of a maintenance requirement (through its asset).
create or replace function public.requirement_facility(p_requirement_id uuid)
returns uuid language sql stable security definer set search_path = pg_catalog as $function$
  select a.facility_id from public.maintenance_requirements r join public.assets a on a.id = r.asset_id where r.id = p_requirement_id
$function$;
revoke all on function public.requirement_facility(uuid) from public, anon;
grant execute on function public.requirement_facility(uuid) to authenticated, service_role; -- used by the read policy

alter table public.maintenance_checklist_items enable row level security;
create policy maintenance_checklist_items_read on public.maintenance_checklist_items for select to authenticated
  using (public.current_user_role() = 'administrator' or public.facility_member(public.requirement_facility(requirement_id)));
alter table public.work_order_checklist_results enable row level security;
create policy work_order_checklist_results_read on public.work_order_checklist_results for select to authenticated
  using (exists(select 1 from public.work_orders w where w.id = work_order_id));
revoke all on public.maintenance_checklist_items, public.work_order_checklist_results from anon, authenticated;
grant select on public.maintenance_checklist_items, public.work_order_checklist_results to authenticated;

-- The requirement behind a Work Order (planned maintenance only).
create or replace function public.work_order_requirement(p_work_order_id uuid)
returns uuid language sql stable security definer set search_path = pg_catalog as $function$
  select o.requirement_id from public.work_orders w join public.pm_occurrences o on o.id = w.pm_occurrence_id where w.id = p_work_order_id
$function$;
revoke all on function public.work_order_requirement(uuid) from public, anon, authenticated;
grant execute on function public.work_order_requirement(uuid) to service_role;

-- How many active checklist items of a Work Order are not yet recorded (0 when it has no checklist).
create or replace function public.job_checklist_missing(p_work_order_id uuid)
returns integer language sql stable security definer set search_path = pg_catalog as $function$
  select pg_catalog.count(*)::integer from public.maintenance_checklist_items i
  where i.requirement_id = public.work_order_requirement(p_work_order_id) and i.active
    and not exists(select 1 from public.work_order_checklist_results r where r.work_order_id = p_work_order_id and r.item_id = i.id)
$function$;
revoke all on function public.job_checklist_missing(uuid) from public, anon;
grant execute on function public.job_checklist_missing(uuid) to authenticated, service_role;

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

create or replace function public.record_checklist_item(p_work_order_id uuid, p_item_id uuid, p_ok boolean, p_reading numeric, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_actor uuid; w public.work_orders%rowtype; v_item public.maintenance_checklist_items%rowtype;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), ''); v_result public.work_order_checklist_results%rowtype;
begin
  if actor is null then return public.pm_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  v_actor := (actor ->> 'id')::uuid;
  select * into w from public.work_orders where id = p_work_order_id;
  if not found then return public.pm_result_error('NOT_FOUND', 'Work Order not found.'); end if;
  if not (w.assigned_technician_id = v_actor or public.daily_round_editor(w.facility_id)) then
    return public.pm_result_error('ACCESS_DENIED', 'The assigned Technician (or a Supervisor or the Facility Manager of this facility) records the checklist.'); end if;
  if w.status not in ('assigned','in_progress') then
    return public.pm_result_error('INVALID_TRANSITION', 'The checklist is recorded while the work is being done (Assigned or In progress).'); end if;
  select * into v_item from public.maintenance_checklist_items where id = p_item_id and active and requirement_id = public.work_order_requirement(p_work_order_id);
  if not found then return public.pm_result_error('NOT_FOUND', 'This item is not on this Work Order''s checklist.'); end if;
  if p_ok is null then return public.pm_result_error('VALIDATION_ERROR', 'Choose OK or Not OK.'); end if;
  if not p_ok and (v_note is null or pg_catalog.length(v_note) < 3) then return public.pm_result_error('VALIDATION_ERROR', 'Say what is wrong (Not OK needs a note).'); end if;
  if v_item.reading_unit is not null and p_reading is null then return public.pm_result_error('VALIDATION_ERROR', 'Enter the reading.'); end if;
  insert into public.work_order_checklist_results(work_order_id, item_id, ok, reading, note, recorded_by, recorded_at)
  values (p_work_order_id, p_item_id, p_ok, p_reading, v_note, v_actor, pg_catalog.now())
  on conflict (work_order_id, item_id) do update set ok = excluded.ok, reading = excluded.reading, note = excluded.note,
    recorded_by = excluded.recorded_by, recorded_at = excluded.recorded_at
  returning * into v_result;
  insert into public.activity_logs(user_id, work_order_id, action, from_status, to_status, actor, note)
  values (v_actor, p_work_order_id, 'checklist_item_recorded', w.status, w.status, coalesce(actor ->> 'name', actor ->> 'display_name'),
    pg_catalog.jsonb_build_object('item', v_item.label, 'ok', p_ok, 'reading', p_reading, 'unit', v_item.reading_unit, 'note', v_note)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'result', pg_catalog.to_jsonb(v_result), 'missing', public.job_checklist_missing(p_work_order_id));
end;
$function$;
revoke all on function public.record_checklist_item(uuid, uuid, boolean, numeric, text) from public, anon, service_role;
grant execute on function public.record_checklist_item(uuid, uuid, boolean, numeric, text) to authenticated;

-- Backstop: a Work Order with a job checklist cannot reach Completed while items are not recorded.
create or replace function public.work_order_checklist_gate() returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.pm_occurrence_id is not null
     and public.job_checklist_missing(new.id) > 0 then
    raise exception 'CHECKLIST_INCOMPLETE: % job checklist item(s) not yet recorded', public.job_checklist_missing(new.id) using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
revoke all on function public.work_order_checklist_gate() from public, anon, authenticated, service_role;
create trigger work_order_checklist_gate before update of status on public.work_orders
for each row execute function public.work_order_checklist_gate();

commit;
