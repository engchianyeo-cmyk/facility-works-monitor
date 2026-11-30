-- M42 (owner, 30 Nov 2026): daily and weekly checks are checklists kept as their own records, not Work Orders.
-- "The checklist is required for daily checks and should be kept and stored when done. The new work order created
-- should be a separate document." Daily round: one record per facility per day (number DR-<facility code>-YYYYMMDD).
-- Weekly checks: one record per facility per week (WC-<facility code>-<ISO week>), listing that week's weekly
-- maintenance tasks; weekly tasks no longer become Work Orders. Each item is OK or Not OK; a Not OK item (or a reading
-- outside its Normal range) may be reported as a fault: a Draft Work Order, created from inside the checklist and linked
-- both ways (the result row names the Work Order; the Work Order names the record). Any Technician of the facility (the
-- duty Technicians rotate), its Supervisors, Approver, Facility Manager, Facility Administrator or the
-- Super-Administrator may record. A completed record is kept read-only. Old Daily round Work Orders stay as history.
begin;

-- 1. Records ---------------------------------------------------------------------------------------------------------
create table public.round_records (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.sites(id) on delete restrict,
  kind text not null check (kind in ('daily','weekly')),
  period_start date not null,
  number text not null unique,
  status text not null default 'open' check (status in ('open','completed','cancelled')),
  ready_at timestamptz not null,
  due_at timestamptz not null,
  technician_id uuid references public.profiles(id) on delete set null,
  cover_id uuid references public.profiles(id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references public.profiles(id) on delete set null,
  completion_note text check (completion_note is null or pg_catalog.length(completion_note) <= 1000),
  cancelled_reason text,
  legacy_work_order_id uuid references public.work_orders(id) on delete restrict,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default pg_catalog.now(),
  unique (facility_id, kind, period_start),
  check ((status = 'completed') = (completed_at is not null)),
  check (due_at > ready_at)
);
comment on table public.round_records is 'M42: a daily round or weekly check record (the checklist itself, kept when completed). Faults found become separate Work Orders.';

alter table public.daily_round_results alter column work_order_id drop not null;
alter table public.daily_round_results add column record_id uuid references public.round_records(id) on delete restrict,
  add column fault_work_order_id uuid references public.work_orders(id) on delete set null,
  add constraint daily_round_results_parent_check check (work_order_id is not null or record_id is not null);
create unique index daily_round_results_record_item_idx on public.daily_round_results(record_id, item_id) where record_id is not null;

create table public.weekly_check_results (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.round_records(id) on delete restrict,
  occurrence_id uuid not null references public.pm_occurrences(id) on delete restrict,
  ok boolean not null,
  note text check (note is null or pg_catalog.length(note) <= 1000),
  recorded_by uuid not null references public.profiles(id) on delete restrict,
  recorded_at timestamptz not null default pg_catalog.now(),
  fault_work_order_id uuid references public.work_orders(id) on delete set null,
  unique (record_id, occurrence_id)
);
comment on table public.weekly_check_results is 'M42: what was found for each weekly task on a weekly check record.';

-- A weekly task checked on a record counts as done (compliance), without a Work Order.
alter table public.pm_occurrences add column checked_at timestamptz,
  add column checked_by uuid references public.profiles(id) on delete restrict,
  add column check_record_id uuid references public.round_records(id) on delete restrict;
alter table public.pm_occurrences drop constraint pm_occurrences_generation_status_check;
alter table public.pm_occurrences add constraint pm_occurrences_generation_status_check
  check (generation_status = any (array['pending','generated','generation_failed','cancelled','checked']));
alter table public.pm_occurrences add constraint pm_occurrence_checked_check
  check ((generation_status = 'checked') = (checked_at is not null and check_record_id is not null));

alter table public.work_orders add column raised_from_round_id uuid references public.round_records(id) on delete set null;
create index work_orders_raised_from_round_idx on public.work_orders(raised_from_round_id) where raised_from_round_id is not null;

alter table public.round_records enable row level security;
alter table public.weekly_check_results enable row level security;
revoke all on public.round_records, public.weekly_check_results from public, anon, authenticated, service_role;
grant select on public.round_records, public.weekly_check_results to authenticated;
create policy round_records_staff_read on public.round_records for select to authenticated using (public.facility_member(facility_id));
create policy weekly_check_results_read on public.weekly_check_results for select to authenticated using (
  exists(select 1 from public.round_records r where r.id = record_id));
drop policy daily_round_results_read on public.daily_round_results;
create policy daily_round_results_read on public.daily_round_results for select to authenticated using (
  (work_order_id is not null and exists(select 1 from public.work_orders w where w.id = work_order_id))
  or (record_id is not null and exists(select 1 from public.round_records r where r.id = record_id)));

create or replace view public.pm_occurrence_compliance with (security_invoker = true) as
select o.id, o.requirement_id, o.requirement_revision_id, o.asset_id, o.original_due_date, o.current_due_date, o.generation_status,
  w.id as work_order_id, w.status as work_order_status, w.reviewed_at,
  count(d.id)::integer as deferral_count, count(d.id) > 0 as deferred, count(d.id) > 1 as repeatedly_deferred,
  case
    when o.generation_status = 'cancelled' then 'cancelled'
    when o.generation_status = 'checked' and (o.checked_at at time zone 'Asia/Singapore')::date <= o.current_due_date then 'completed_on_time'
    when o.generation_status = 'checked' then 'completed_late'
    when o.generation_status = 'generation_failed' and w.id is null then 'generation_failed'
    when w.reviewed_at is not null and (w.reviewed_at at time zone 'Asia/Singapore')::date <= o.current_due_date then 'completed_on_time'
    when w.reviewed_at is not null then 'completed_late'
    when o.current_due_date < public.pm_business_date() then 'overdue'
    when o.current_due_date = public.pm_business_date() then 'due'
    else 'scheduled'
  end as compliance_state
from public.pm_occurrences o
left join public.work_orders w on w.pm_occurrence_id = o.id
left join public.pm_occurrence_deferrals d on d.occurrence_id = o.id
group by o.id, w.id;

-- 2. Helpers -----------------------------------------------------------------------------------------------------------
-- A weekly task: a maintenance requirement repeated every week.
create or replace function public.round_weekly_occurrences(p_facility_id uuid, p_week date)
returns table(occurrence_id uuid, asset_id uuid, due date, title text, scope text, asset_tag text, asset_name text, location text, generation_status text)
language sql stable security definer set search_path = pg_catalog as $function$
  select x.id, x.asset_id, x.current_due_date, v.title, v.scope, a.asset_tag, a.name, a.location, x.generation_status
  from public.pm_occurrences x
  join public.maintenance_requirement_revisions v on v.id = x.requirement_revision_id
  join public.maintenance_requirements q on q.id = x.requirement_id
  join public.assets a on a.id = x.asset_id
  where public.facility_member(p_facility_id) and a.facility_id = p_facility_id and v.interval_unit = 'week' and v.interval_value = 1 and q.state = 'active'
    and x.current_due_date between p_week and p_week + 6 and x.generation_status in ('pending','checked','generation_failed')
  order by a.asset_tag, v.title
$function$;

-- Who records a round or weekly check: any Technician of the facility (the duty Technicians rotate), or its editors.
create or replace function public.round_recorder(p_record_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $function$
  select exists(select 1 from public.round_records r where r.id = p_record_id and public.pilot_account_ready(auth.uid())
    and (public.current_user_role() = 'administrator' or public.daily_round_editor(r.facility_id)
         or (public.current_user_role() = 'technician' and public.active_facility_member(r.facility_id, 'technician', auth.uid()))))
$function$;

-- 3. Create a record (the daily run, or a person of the facility when today's is missing) ------------------------------
create or replace function public.create_round_record(p_facility_id uuid, p_kind text, p_date date)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); s public.facility_settings; v_code text; v_start date; v_ready timestamptz; v_due timestamptz;
  v_number text; v_existing public.round_records; r public.round_records; v_today date := public.pm_business_date();
begin
  if actor is null then return public.pm_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  if not (actor ->> 'role' = 'administrator' or public.daily_round_editor(p_facility_id)
          or (actor ->> 'role' = 'technician' and public.active_facility_member(p_facility_id, 'technician', (actor ->> 'id')::uuid))) then
    return public.pm_result_error('ACCESS_DENIED', 'The facility''s Technicians, Supervisors or managers start its checks.'); end if;
  if p_kind not in ('daily','weekly') or p_date is null then return public.pm_result_error('VALIDATION_ERROR', 'Daily or weekly, and a date.'); end if;
  if actor ->> 'role' <> 'administrator' and (p_date < v_today - 1 or p_date > v_today + 1) then return public.pm_result_error('VALIDATION_ERROR', 'A check is for today.'); end if;
  select * into s from public.facility_settings where facility_id = p_facility_id;
  select coalesce(nullif(pg_catalog.btrim(code), ''), 'F') into v_code from public.sites where id = p_facility_id and is_active;
  if v_code is null then return public.pm_result_error('NOT_FOUND', 'Facility not found.'); end if;
  if coalesce(s.pm_mode, 'plan_only') = 'off' then return public.pm_result_error('NOT_ENABLED', 'Planned maintenance is switched Off for this facility.'); end if;
  if p_kind = 'daily' then
    if s.facility_id is null or not s.daily_round_enabled then return public.pm_result_error('NOT_ENABLED', 'The Daily round is not switched on for this facility.'); end if;
    if not exists(select 1 from public.daily_round_items i join public.daily_round_checks c on c.id = i.check_id where c.facility_id = p_facility_id and c.active and i.active) then
      return public.pm_result_error('EMPTY_CHECKLIST', 'Add checks to the Daily round first.'); end if;
    v_start := p_date;
    v_ready := (v_start + s.daily_round_ready) at time zone 'Asia/Singapore';
    v_due := (v_start + s.daily_round_due) at time zone 'Asia/Singapore';
    v_number := 'DR-' || v_code || '-' || pg_catalog.to_char(v_start, 'YYYYMMDD');
  else
    v_start := pg_catalog.date_trunc('week', p_date)::date;
    if not exists(select 1 from public.round_weekly_occurrences(p_facility_id, v_start)) then
      return pg_catalog.jsonb_build_object('ok', true, 'code', 'NOTHING_DUE'); end if;
    v_ready := (v_start + time '07:00') at time zone 'Asia/Singapore';
    v_due := (v_start + 6 + time '23:59') at time zone 'Asia/Singapore';
    v_number := 'WC-' || v_code || '-' || pg_catalog.to_char(v_start, 'IYYY-"W"IW');
  end if;
  select * into v_existing from public.round_records where facility_id = p_facility_id and kind = p_kind and period_start = v_start;
  if v_existing.id is not null then return pg_catalog.jsonb_build_object('ok', true, 'code', 'NO_CHANGE', 'record_id', v_existing.id, 'number', v_existing.number); end if;
  insert into public.round_records(facility_id, kind, period_start, number, ready_at, due_at, technician_id, cover_id, created_by)
  values (p_facility_id, p_kind, v_start, v_number, v_ready, v_due,
    case when p_kind = 'daily' then s.daily_round_technician_id end, case when p_kind = 'daily' then s.daily_round_cover_id end, (actor ->> 'id')::uuid)
  returning * into r;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor ->> 'id')::uuid, 'round_record_created', coalesce(actor ->> 'display_name', actor ->> 'name'),
    pg_catalog.jsonb_build_object('record_id', r.id, 'number', r.number, 'facility_id', p_facility_id, 'kind', p_kind, 'period_start', v_start)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'record_id', r.id, 'number', r.number);
end;
$function$;

-- 4. Record an item ----------------------------------------------------------------------------------------------------
create or replace function public.record_round_item(p_record_id uuid, p_item_id uuid, p_ok boolean, p_reading text, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.round_records; i public.daily_round_items; v_num numeric; v_out boolean;
begin
  select * into r from public.round_records where id = p_record_id for update;
  if r.id is null or r.kind <> 'daily' then return public.pm_result_error('NOT_FOUND', 'Daily round not found.'); end if;
  if actor is null or not public.round_recorder(r.id) then return public.pm_result_error('ACCESS_DENIED', 'The facility''s Technicians record the round.'); end if;
  if r.status <> 'open' then return public.pm_result_error('ROUND_CLOSED', 'This round is already completed.'); end if;
  select it.* into i from public.daily_round_items it join public.daily_round_checks c on c.id = it.check_id where it.id = p_item_id and c.facility_id = r.facility_id;
  if i.id is null then return public.pm_result_error('NOT_FOUND', 'Item not found in this round.'); end if;
  if p_ok is null then return public.pm_result_error('VALIDATION_ERROR', 'Choose OK or Not OK.'); end if;
  if i.reading_unit is not null and pg_catalog.length(pg_catalog.btrim(coalesce(p_reading, ''))) = 0 then return public.pm_result_error('VALIDATION_ERROR', 'Enter the reading.'); end if;
  if i.reading_min is not null or i.reading_max is not null then
    v_num := public.daily_round_number(p_reading);
    if v_num is null then return public.pm_result_error('VALIDATION_ERROR', 'Enter the reading as a number, e.g. 7.5.'); end if;
    v_out := (i.reading_min is not null and v_num < i.reading_min) or (i.reading_max is not null and v_num > i.reading_max);
    if v_out and p_ok and pg_catalog.length(pg_catalog.btrim(coalesce(p_note, ''))) < 3 then
      return public.pm_result_error('OUT_OF_RANGE', 'The reading is outside the normal range (' || public.daily_round_range_text(i.reading_min, i.reading_max, i.reading_unit)
        || '). Choose Not OK, or say why it is still OK.'); end if;
  end if;
  if not p_ok and pg_catalog.length(pg_catalog.btrim(coalesce(p_note, ''))) < 3 then return public.pm_result_error('VALIDATION_ERROR', 'Say what is wrong.'); end if;
  insert into public.daily_round_results(record_id, item_id, ok, reading, note, recorded_by, reading_min, reading_max, out_of_range)
  values (r.id, p_item_id, p_ok, nullif(pg_catalog.btrim(coalesce(p_reading, '')), ''), nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), (actor ->> 'id')::uuid, i.reading_min, i.reading_max, v_out)
  on conflict (record_id, item_id) where record_id is not null do update set ok = excluded.ok, reading = excluded.reading, note = excluded.note, recorded_by = excluded.recorded_by,
    recorded_at = pg_catalog.now(), reading_min = excluded.reading_min, reading_max = excluded.reading_max, out_of_range = excluded.out_of_range;
  return pg_catalog.jsonb_build_object('ok', true, 'out_of_range', coalesce(v_out, false), 'fault', (not p_ok) or coalesce(v_out, false));
end;
$function$;

create or replace function public.record_weekly_check(p_record_id uuid, p_occurrence_id uuid, p_ok boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.round_records;
begin
  select * into r from public.round_records where id = p_record_id for update;
  if r.id is null or r.kind <> 'weekly' then return public.pm_result_error('NOT_FOUND', 'Weekly check not found.'); end if;
  if actor is null or not public.round_recorder(r.id) then return public.pm_result_error('ACCESS_DENIED', 'The facility''s Technicians record the weekly checks.'); end if;
  if r.status <> 'open' then return public.pm_result_error('ROUND_CLOSED', 'These weekly checks are already completed.'); end if;
  if not exists(select 1 from public.round_weekly_occurrences(r.facility_id, r.period_start) w where w.occurrence_id = p_occurrence_id) then
    return public.pm_result_error('NOT_FOUND', 'That task is not on this week''s checks.'); end if;
  if p_ok is null then return public.pm_result_error('VALIDATION_ERROR', 'Choose OK or Not OK.'); end if;
  if not p_ok and pg_catalog.length(pg_catalog.btrim(coalesce(p_note, ''))) < 3 then return public.pm_result_error('VALIDATION_ERROR', 'Say what is wrong.'); end if;
  insert into public.weekly_check_results(record_id, occurrence_id, ok, note, recorded_by)
  values (r.id, p_occurrence_id, p_ok, nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), (actor ->> 'id')::uuid)
  on conflict (record_id, occurrence_id) do update set ok = excluded.ok, note = excluded.note, recorded_by = excluded.recorded_by, recorded_at = pg_catalog.now();
  update public.pm_occurrences set generation_status = 'checked', checked_at = pg_catalog.now(), checked_by = (actor ->> 'id')::uuid, check_record_id = r.id,
    generated_at = null where id = p_occurrence_id;
  return pg_catalog.jsonb_build_object('ok', true, 'fault', not p_ok);
end;
$function$;

-- 5. Complete ----------------------------------------------------------------------------------------------------------
create or replace function public.complete_round_record(p_record_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.round_records; v_missing integer; v_faults integer;
begin
  select * into r from public.round_records where id = p_record_id for update;
  if r.id is null then return public.pm_result_error('NOT_FOUND', 'Check not found.'); end if;
  if actor is null or not public.round_recorder(r.id) then return public.pm_result_error('ACCESS_DENIED', 'The facility''s Technicians complete the checks.'); end if;
  if r.status = 'completed' then return pg_catalog.jsonb_build_object('ok', true, 'code', 'NO_CHANGE'); end if;
  if r.status = 'cancelled' then return public.pm_result_error('ROUND_CLOSED', 'This check was cancelled.'); end if;
  if r.kind = 'daily' then
    select count(*) into v_missing from public.daily_round_items i join public.daily_round_checks c on c.id = i.check_id
      where c.facility_id = r.facility_id and c.active and i.active and not exists(select 1 from public.daily_round_results x where x.record_id = r.id and x.item_id = i.id);
    select count(*) into v_faults from public.daily_round_results where record_id = r.id and (not ok or coalesce(out_of_range, false));
  else
    select count(*) into v_missing from public.round_weekly_occurrences(r.facility_id, r.period_start) w
      where not exists(select 1 from public.weekly_check_results x where x.record_id = r.id and x.occurrence_id = w.occurrence_id);
    select count(*) into v_faults from public.weekly_check_results where record_id = r.id and not ok;
  end if;
  if v_missing > 0 then return public.pm_result_error('INCOMPLETE', v_missing || ' item(s) still to record.'); end if;
  update public.round_records set status = 'completed', completed_at = pg_catalog.now(), completed_by = (actor ->> 'id')::uuid,
    completion_note = nullif(pg_catalog.btrim(coalesce(p_note, '')), '') where id = r.id;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor ->> 'id')::uuid, 'round_record_completed', coalesce(actor ->> 'display_name', actor ->> 'name'),
    pg_catalog.jsonb_build_object('record_id', r.id, 'number', r.number, 'faults', v_faults)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'faults', v_faults);
end;
$function$;

-- 6. Report a fault from the checklist: a Draft Work Order, linked both ways --------------------------------------------
create or replace function public.report_round_fault(p_record_id uuid, p_item_id uuid, p_occurrence_id uuid, p_title text, p_description text, p_priority text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.round_records; v_result_id uuid; v_existing uuid; v_asset uuid; v_location text; res jsonb; v_wo uuid;
  v_duty jsonb; v_copies jsonb;
begin
  select * into r from public.round_records where id = p_record_id for update;
  if r.id is null then return public.pm_result_error('NOT_FOUND', 'Check not found.'); end if;
  if actor is null or not public.round_recorder(r.id) then return public.pm_result_error('ACCESS_DENIED', 'The facility''s Technicians report faults from the checks.'); end if;
  if r.kind = 'daily' then
    select x.id, x.fault_work_order_id, c.asset_id, coalesce(a.location, nullif(c.equipment, ''), c.title) into v_result_id, v_existing, v_asset, v_location
    from public.daily_round_results x join public.daily_round_items i on i.id = x.item_id join public.daily_round_checks c on c.id = i.check_id
    left join public.assets a on a.id = c.asset_id
    where x.record_id = r.id and x.item_id = p_item_id and (not x.ok or coalesce(x.out_of_range, false));
  else
    select x.id, x.fault_work_order_id, o.asset_id, a.location into v_result_id, v_existing, v_asset, v_location
    from public.weekly_check_results x join public.pm_occurrences o on o.id = x.occurrence_id join public.assets a on a.id = o.asset_id
    where x.record_id = r.id and x.occurrence_id = p_occurrence_id and not x.ok;
  end if;
  if v_result_id is null then return public.pm_result_error('VALIDATION_ERROR', 'Record the item as Not OK first (with what is wrong), then report it.'); end if;
  if v_existing is not null then
    return pg_catalog.jsonb_build_object('ok', true, 'code', 'NO_CHANGE', 'work_order_id', v_existing,
      'work_order_number', (select work_order_number from public.work_orders where id = v_existing)); end if;
  -- Copy to: the duty Supervisor and duty Technicians of the facility, from the Duty roster (owner, 30 Nov 2026).
  v_duty := case when to_regprocedure('public.roster_on_duty(uuid,timestamptz)') is not null then public.roster_on_duty(r.facility_id, null) end;
  select coalesce(pg_catalog.jsonb_agg(distinct x), '[]'::jsonb) into v_copies from (
    select v_duty #>> '{supervisor,id}' x where v_duty #>> '{supervisor,id}' is not null
    union all select t ->> 'id' from pg_catalog.jsonb_array_elements(coalesce(v_duty -> 'technicians', '[]'::jsonb)) t) y
  where x is not null and x <> (actor ->> 'id');
  res := public.create_work_order(pg_catalog.jsonb_build_object('copied_party_ids', v_copies,
    'title', pg_catalog.left(pg_catalog.btrim(coalesce(p_title, '')), 200), 'description', p_description, 'location', coalesce(nullif(pg_catalog.btrim(v_location), ''), 'See ' || r.number),
    'facility_id', r.facility_id, 'asset_id', v_asset, 'priority', pg_catalog.lower(coalesce(nullif(p_priority, ''), 'medium')), 'source', 'inspection',
    'source_reference', r.number, 'status', 'draft'));
  if coalesce((res ->> 'ok')::boolean, false) is not true then return res; end if;
  v_wo := (res #>> '{work_order,id}')::uuid;
  if v_wo is null then return public.pm_result_error('UNEXPECTED', 'The Work Order was created but could not be linked.'); end if;
  update public.work_orders set raised_from_round_id = r.id where id = v_wo;
  if r.kind = 'daily' then update public.daily_round_results set fault_work_order_id = v_wo where id = v_result_id;
  else update public.weekly_check_results set fault_work_order_id = v_wo where id = v_result_id; end if;
  insert into public.activity_logs(user_id, work_order_id, action, actor, note) values ((actor ->> 'id')::uuid, v_wo, 'fault_reported_from_round', coalesce(actor ->> 'display_name', actor ->> 'name'),
    pg_catalog.jsonb_build_object('record_id', r.id, 'number', r.number, 'item_id', p_item_id, 'occurrence_id', p_occurrence_id)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'work_order_id', v_wo, 'work_order_number', (select work_order_number from public.work_orders where id = v_wo));
end;
$function$;

-- 7. The daily run: Daily round and weekly check records; weekly tasks no longer become Work Orders --------------------
create or replace function public.pm_daily_run(p_today date default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare v_today date := coalesce(p_today, public.pm_business_date()); v_actor uuid; mat jsonb; o record; r jsonb;
  v_window integer; v_fri date; v_mon date; v_pick date; v_fri_load integer; v_mon_load integer;
  moved integer := 0; generated integer := 0; failed integer := 0; rounds integer := 0; weeklies integer := 0;
begin
  select p.id into v_actor from public.profiles p where p.role = 'administrator' and p.is_active and p.deleted_at is null
    and public.pilot_account_ready(p.id) order by p.created_at limit 1;
  if v_actor is null then return public.pm_result_error('NO_ACTOR', 'No ready Super-Administrator to act for the daily run.'); end if;
  perform pg_catalog.set_config('request.jwt.claim.sub', v_actor::text, true),
          pg_catalog.set_config('request.jwt.claims', pg_catalog.jsonb_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  -- a. List the next 31 days.
  mat := public.materialize_pm_occurrences(v_today + 31);
  if coalesce((mat ->> 'ok')::boolean, false) is not true then return mat; end if;
  -- b. Weekend dates move to Friday or Monday inside the window, to the day with fewer tasks (owner D-67 C).
  for o in
    select x.id, x.current_due_date d, x.asset_id, a.facility_id, v.interval_value, v.interval_unit
    from public.pm_occurrences x join public.assets a on a.id = x.asset_id join public.maintenance_requirement_revisions v on v.id = x.requirement_revision_id
    where x.generation_status = 'pending' and x.current_due_date between v_today and v_today + 31 and x.current_due_date = x.original_due_date
      and pg_catalog.date_part('isodow', x.current_due_date) in (6, 7) and v.interval_unit <> 'day'
      and public.facility_pm_mode(a.facility_id) <> 'off'
      and not exists(select 1 from public.pm_occurrence_reschedules s where s.occurrence_id = x.id)
    order by x.current_due_date, x.id
  loop
    v_window := public.pm_window_days(o.interval_value, o.interval_unit);
    v_fri := o.d - case when pg_catalog.date_part('isodow', o.d) = 6 then 1 else 2 end;
    v_mon := o.d + case when pg_catalog.date_part('isodow', o.d) = 6 then 2 else 1 end;
    if o.d - v_fri > v_window or v_fri < v_today then v_fri := null; end if;
    if v_mon - o.d > v_window then v_mon := null; end if;
    if v_fri is null and v_mon is null then continue; end if;
    select count(*) into v_fri_load from public.pm_occurrences y join public.assets b on b.id = y.asset_id where b.facility_id = o.facility_id and y.current_due_date = v_fri and y.generation_status <> 'cancelled';
    select count(*) into v_mon_load from public.pm_occurrences y join public.assets b on b.id = y.asset_id where b.facility_id = o.facility_id and y.current_due_date = v_mon and y.generation_status <> 'cancelled';
    v_pick := case when v_fri is null then v_mon when v_mon is null then v_fri when v_mon_load < v_fri_load then v_mon else v_fri end;
    update public.pm_occurrences set current_due_date = v_pick where id = o.id;
    insert into public.pm_occurrence_reschedules(occurrence_id, previous_due_date, revised_due_date, reason, automatic, rescheduled_by)
    values (o.id, o.d, v_pick, 'Weekend date moved to ' || case when v_pick < o.d then 'Friday' else 'Monday' end || ' (fewer tasks that day)', true, v_actor);
    moved := moved + 1;
  end loop;
  -- c. Create the Work Orders that are due, where the facility's setting allows; weekly tasks are on the weekly check (M42).
  for o in
    select x.id from public.pm_occurrences x join public.assets a on a.id = x.asset_id join public.maintenance_requirement_revisions v on v.id = x.requirement_revision_id
    where x.generation_status in ('pending','generation_failed') and x.current_due_date - coalesce(v.lead_time_days, 0) <= v_today
      and public.pm_creates_work(a.facility_id, a.criticality) and not (v.interval_unit = 'week' and v.interval_value = 1)
    order by x.current_due_date, x.id
  loop
    r := public.generate_pm_work_order(o.id);
    if coalesce((r ->> 'ok')::boolean, false) then generated := generated + 1; else failed := failed + 1; end if;
  end loop;
  -- d. The Daily round record of each facility that has it switched on (also on Plan only; only Off stops it).
  for o in select fs.facility_id from public.facility_settings fs join public.sites s on s.id = fs.facility_id and s.is_active
    where fs.daily_round_enabled and fs.pm_mode <> 'off' loop
    r := public.create_round_record(o.facility_id, 'daily', v_today);
    if coalesce((r ->> 'ok')::boolean, false) and r ->> 'code' is null then rounds := rounds + 1; end if;
  end loop;
  -- e. The weekly check record of each facility with weekly tasks this week.
  for o in select s.id facility_id from public.sites s left join public.facility_settings fs on fs.facility_id = s.id
    where s.is_active and coalesce(fs.pm_mode, 'plan_only') <> 'off' loop
    r := public.create_round_record(o.facility_id, 'weekly', v_today);
    if coalesce((r ->> 'ok')::boolean, false) and r ->> 'code' is null then weeklies := weeklies + 1; end if;
  end loop;
  insert into public.activity_logs(user_id, action, actor, note)
  values (v_actor, 'pm_daily_run', 'FMWorks daily run', pg_catalog.jsonb_build_object('date', v_today, 'listed', coalesce((mat ->> 'created_occurrences')::integer, 0),
    'weekend_moves', moved, 'work_orders', generated, 'failed', failed, 'daily_rounds', rounds, 'weekly_checks', weeklies)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'date', v_today, 'listed', coalesce((mat ->> 'created_occurrences')::integer, 0), 'weekend_moves', moved,
    'work_orders', generated, 'failed', failed, 'daily_rounds', rounds, 'weekly_checks', weeklies);
end;
$function$;

-- The old Work Order round functions no longer start new rounds (history stays readable).
create or replace function public.create_daily_round(p_facility_id uuid, p_date date)
returns jsonb language sql security definer set search_path = pg_catalog as $function$
  select public.create_round_record(p_facility_id, 'daily', p_date)
$function$;

revoke all on function public.round_weekly_occurrences(uuid, date), public.round_recorder(uuid) from public, anon, authenticated;
grant execute on function public.round_weekly_occurrences(uuid, date), public.round_recorder(uuid) to authenticated, service_role;
revoke all on function public.create_round_record(uuid, text, date), public.record_round_item(uuid, uuid, boolean, text, text),
  public.record_weekly_check(uuid, uuid, boolean, text), public.complete_round_record(uuid, text),
  public.report_round_fault(uuid, uuid, uuid, text, text, text) from public, anon, service_role;
grant execute on function public.create_round_record(uuid, text, date), public.record_round_item(uuid, uuid, boolean, text, text),
  public.record_weekly_check(uuid, uuid, boolean, text), public.complete_round_record(uuid, text),
  public.report_round_fault(uuid, uuid, uuid, text, text, text) to authenticated;
revoke all on function public.pm_daily_run(date) from public, anon, authenticated;
grant execute on function public.pm_daily_run(date) to service_role;

commit;
