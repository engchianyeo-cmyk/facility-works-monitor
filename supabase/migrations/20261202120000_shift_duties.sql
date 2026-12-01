-- M43 (owner, 29-30 Nov 2026): shift duties on the Duty roster.
-- 1. Leave and swap requests: a Technician or Supervisor asks to change one of his own future shifts (at least 24 hours
--    ahead): leave (a replacement may be named) or a swap (a named colleague covers it). A named colleague must agree;
--    then the Facility Manager (or, for a Technician, a Supervisor of the facility; or the Facility Administrator or the
--    Super-Administrator) approves or rejects with a reason. Until approved the original roster stands; once approved
--    the shift is set by hand with the change. A swap that would make someone work two shifts back to back is flagged
--    for the approver. Every step is notified and kept.
-- 2. Shift handover of jobs in progress: the Lead Technician hands a Work Order over with a note; the receiver accepts
--    and becomes its Technician. A job still in progress with someone who is no longer on duty is handed to the incoming
--    duty Technician at the shift change (checked whenever the facility's staff open FMWorks), and the duty Supervisor is
--    told. Every handover is logged on the Work Order with its time.
-- 3. Emergency incidents call the duty crew first (create_incident restated).
begin;

-- 1. Requests --------------------------------------------------------------------------------------------------------
create table public.roster_change_requests (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.sites(id) on delete restrict,
  shift_date date not null,
  kind text not null check (kind in ('day','night')),
  request_type text not null check (request_type in ('leave','swap')),
  requester_id uuid not null references public.profiles(id) on delete restrict,
  requester_role text not null check (requester_role in ('technician','supervisor')),
  partner_id uuid references public.profiles(id) on delete restrict,
  note text not null check (pg_catalog.length(pg_catalog.btrim(note)) between 3 and 1000),
  status text not null check (status in ('awaiting_partner','awaiting_approval','approved','rejected','declined','withdrawn')),
  back_to_back boolean not null default false,
  partner_note text,
  partner_answered_at timestamptz,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  decision_reason text,
  created_at timestamptz not null default pg_catalog.now(),
  check (request_type = 'leave' or partner_id is not null),
  check (partner_id is null or partner_id <> requester_id)
);
create unique index roster_change_requests_open_idx on public.roster_change_requests(facility_id, shift_date, kind, requester_id)
  where status in ('awaiting_partner','awaiting_approval');
comment on table public.roster_change_requests is 'M43: leave and swap requests on the Duty roster, agreed by the named colleague and approved by the Facility Manager or a Supervisor.';
alter table public.roster_change_requests enable row level security;
revoke all on public.roster_change_requests from public, anon, authenticated, service_role;
grant select on public.roster_change_requests to authenticated;
create policy roster_change_requests_staff_read on public.roster_change_requests for select to authenticated using (public.facility_member(facility_id));

-- When a shift starts.
create or replace function public.roster_shift_start(p_facility_id uuid, p_date date, p_kind text)
returns timestamptz language sql stable security definer set search_path = pg_catalog as $function$
  select ((p_date + coalesce((select day_start from public.facility_rosters where facility_id = p_facility_id), time '07:00')
          + case when p_kind = 'night' then interval '12 hours' else interval '0' end) at time zone 'Asia/Singapore')
$function$;

-- Is this person on the shift before or after the given one (two shifts back to back)?
create or replace function public.roster_back_to_back(p_facility_id uuid, p_date date, p_kind text, p_person uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $function$
  select exists(
    select 1 from (
      select * from public.roster_shift(p_facility_id, case when p_kind = 'day' then p_date - 1 else p_date end, case when p_kind = 'day' then 'night' else 'day' end)
      union all
      select * from public.roster_shift(p_facility_id, case when p_kind = 'day' then p_date else p_date + 1 end, case when p_kind = 'day' then 'night' else 'day' end)
    ) n where p_person = any(array_append(n.technician_ids, n.supervisor_id)))
$function$;

-- Who decides a request: the Facility Manager, Facility Administrator or Super-Administrator; for a Technician's
-- request also a Supervisor of the facility.
create or replace function public.roster_request_approver(p_request public.roster_change_requests)
returns boolean language sql stable security definer set search_path = pg_catalog as $function$
  select public.roster_manager(p_request.facility_id)
      or (p_request.requester_role = 'technician' and public.current_user_role() = 'supervisor'
          and public.active_facility_member(p_request.facility_id, 'supervisor', auth.uid()) and auth.uid() <> p_request.requester_id)
$function$;

-- A facility notice (Notices) for one person.
create or replace function public.roster_notice(p_facility_id uuid, p_event text, p_key text, p_person uuid, p_payload jsonb)
returns void language sql security definer set search_path = pg_catalog as $function$
  insert into public.notification_outbox(facility_id, event_type, event_key, recipient_user_id, recipient_profile_id, recipient_email, channel, payload, delivery_status, provider, result_code)
  select p_facility_id, p_event, p_key, p.id, p.id, p.email, null, p_payload, 'pending', 'in_app', 'IN_APP_ONLY'
  from public.profiles p where p.id = p_person and p.is_active and p.deleted_at is null
  on conflict do nothing
$function$;

create or replace function public.request_shift_change(p_facility_id uuid, p_date date, p_kind text, p_type text, p_partner_id uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_me uuid; s record; v_role text; v_start timestamptz; v_b2b boolean := false; r public.roster_change_requests;
  v_name text; v_partner text; v_label text; m record;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  v_me := (actor ->> 'id')::uuid; v_name := coalesce(actor ->> 'display_name', actor ->> 'name');
  if not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then return public.work_order_result_error('NOT_FOUND', 'This facility has no duty roster.'); end if;
  if p_kind not in ('day','night') or p_date is null then return public.work_order_result_error('VALIDATION_ERROR', 'Choose the shift.'); end if;
  if p_type not in ('leave','swap') then return public.work_order_result_error('VALIDATION_ERROR', 'Choose leave or swap.'); end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_note, ''))) < 3 then return public.work_order_result_error('VALIDATION_ERROR', 'Give a short reason.'); end if;
  select * into s from public.roster_shift(p_facility_id, p_date, p_kind);
  if v_me = s.supervisor_id then v_role := 'supervisor';
  elsif v_me = any(s.technician_ids) then v_role := 'technician';
  else return public.work_order_result_error('ACCESS_DENIED', 'You can ask to change only your own shifts.'); end if;
  if not public.active_facility_member(p_facility_id, v_role, v_me) then return public.work_order_result_error('ACCESS_DENIED', 'You are not on this facility''s staff.'); end if;
  v_start := public.roster_shift_start(p_facility_id, p_date, p_kind);
  if v_start - pg_catalog.now() < interval '24 hours' then
    return public.work_order_result_error('TOO_LATE', 'Changes must be asked at least 24 hours before the shift. For a later change, call the Facility Manager.'); end if;
  if p_type = 'swap' and p_partner_id is null then return public.work_order_result_error('VALIDATION_ERROR', 'Name the colleague who will take the shift.'); end if;
  if p_partner_id is not null then
    if p_partner_id = v_me then return public.work_order_result_error('VALIDATION_ERROR', 'Name someone else.'); end if;
    if not public.active_facility_member(p_facility_id, v_role, p_partner_id) then
      return public.work_order_result_error('INVALID_REFERENCE', 'The colleague must be a ' || case when v_role = 'technician' then 'Technician' else 'Supervisor' end || ' of this facility.'); end if;
    if p_partner_id = s.supervisor_id or p_partner_id = any(s.technician_ids) then return public.work_order_result_error('VALIDATION_ERROR', 'That colleague is already on this shift.'); end if;
    v_b2b := public.roster_back_to_back(p_facility_id, p_date, p_kind, p_partner_id);
    select display_name into v_partner from public.profiles where id = p_partner_id;
  end if;
  if exists(select 1 from public.roster_change_requests x where x.facility_id = p_facility_id and x.shift_date = p_date and x.kind = p_kind and x.requester_id = v_me and x.status in ('awaiting_partner','awaiting_approval')) then
    return public.work_order_result_error('VALIDATION_ERROR', 'You already have a request open for this shift.'); end if;
  insert into public.roster_change_requests(facility_id, shift_date, kind, request_type, requester_id, requester_role, partner_id, note, status, back_to_back)
  values (p_facility_id, p_date, p_kind, p_type, v_me, v_role, p_partner_id, pg_catalog.btrim(p_note), case when p_partner_id is null then 'awaiting_approval' else 'awaiting_partner' end, v_b2b)
  returning * into r;
  v_label := pg_catalog.to_char(p_date, 'Dy DD Mon') || ' ' || p_kind || ' shift';
  if p_partner_id is not null then
    perform public.roster_notice(p_facility_id, 'roster_change_requested', 'roster_change:' || r.id || ':partner', p_partner_id, pg_catalog.jsonb_build_object('request_id', r.id,
      'message', v_name || ' asks you to take the ' || v_label || ' (' || case when p_type = 'leave' then 'leave' else 'swap' end || '): ' || r.note || '. Agree or decline on the Duty roster.'));
  else
    for m in select distinct p.id from public.profiles p where p.is_active and p.deleted_at is null and p.id <> v_me and (
      public.active_facility_member(p_facility_id, 'facility_manager', p.id) or (v_role = 'technician' and p.id = s.supervisor_id)) loop
      perform public.roster_notice(p_facility_id, 'roster_change_requested', 'roster_change:' || r.id || ':approver:' || m.id, m.id, pg_catalog.jsonb_build_object('request_id', r.id,
        'message', v_name || ' asks for leave on the ' || v_label || ': ' || r.note || '. Approve or reject on the Duty roster.'));
    end loop;
  end if;
  insert into public.activity_logs(user_id, action, actor, note) values (v_me, 'roster_change_requested', v_name, pg_catalog.to_jsonb(r)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'request_id', r.id, 'status', r.status, 'back_to_back', v_b2b);
end;
$function$;

create or replace function public.respond_shift_change(p_request_id uuid, p_agree boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.roster_change_requests; v_name text; m record; v_requester text; v_label text; s record;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  select * into r from public.roster_change_requests where id = p_request_id for update;
  if r.id is null then return public.work_order_result_error('NOT_FOUND', 'Request not found.'); end if;
  if r.partner_id is distinct from (actor ->> 'id')::uuid then return public.work_order_result_error('ACCESS_DENIED', 'Only the named colleague answers this request.'); end if;
  if r.status <> 'awaiting_partner' then return public.work_order_result_error('VALIDATION_ERROR', 'This request is no longer waiting for you.'); end if;
  if p_agree is null then return public.work_order_result_error('VALIDATION_ERROR', 'Agree or decline.'); end if;
  v_name := coalesce(actor ->> 'display_name', actor ->> 'name');
  select display_name into v_requester from public.profiles where id = r.requester_id;
  v_label := pg_catalog.to_char(r.shift_date, 'Dy DD Mon') || ' ' || r.kind || ' shift';
  update public.roster_change_requests set status = case when p_agree then 'awaiting_approval' else 'declined' end,
    partner_note = nullif(pg_catalog.btrim(coalesce(p_note, '')), ''), partner_answered_at = pg_catalog.now() where id = r.id returning * into r;
  perform public.roster_notice(r.facility_id, 'roster_change_answered', 'roster_change:' || r.id || ':answered', r.requester_id, pg_catalog.jsonb_build_object('request_id', r.id,
    'message', v_name || case when p_agree then ' agreed to take your ' || v_label || '; it now waits for approval.' else ' declined to take your ' || v_label || '.' end));
  if p_agree then
    select * into s from public.roster_shift(r.facility_id, r.shift_date, r.kind);
    for m in select distinct p.id from public.profiles p where p.is_active and p.deleted_at is null and p.id not in (r.requester_id, r.partner_id) and (
      public.active_facility_member(r.facility_id, 'facility_manager', p.id) or (r.requester_role = 'technician' and p.id = s.supervisor_id)) loop
      perform public.roster_notice(r.facility_id, 'roster_change_requested', 'roster_change:' || r.id || ':approver:' || m.id, m.id, pg_catalog.jsonb_build_object('request_id', r.id,
        'message', v_requester || ' and ' || v_name || ' ask to ' || case when r.request_type = 'swap' then 'swap' else 'cover leave on' end || ' the ' || v_label
          || case when r.back_to_back then ' (warning: ' || v_name || ' would work two shifts back to back)' else '' end || '. Approve or reject on the Duty roster.'));
    end loop;
  end if;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor ->> 'id')::uuid, 'roster_change_answered', v_name, pg_catalog.to_jsonb(r)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'status', r.status);
end;
$function$;

create or replace function public.decide_shift_change(p_request_id uuid, p_approve boolean, p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.roster_change_requests; s record; v_sup uuid; v_techs uuid[]; v_name text; v_label text; v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  select * into r from public.roster_change_requests where id = p_request_id for update;
  if r.id is null then return public.work_order_result_error('NOT_FOUND', 'Request not found.'); end if;
  if not public.roster_request_approver(r) then return public.work_order_result_error('ACCESS_DENIED', 'The Facility Manager (or, for a Technician, a Supervisor) decides this request.'); end if;
  if (actor ->> 'id')::uuid in (r.requester_id, coalesce(r.partner_id, r.requester_id)) then return public.work_order_result_error('ACCESS_DENIED', 'You cannot decide a request you are part of.'); end if;
  if r.status <> 'awaiting_approval' then return public.work_order_result_error('VALIDATION_ERROR', 'This request is not waiting for approval.'); end if;
  if p_approve is null then return public.work_order_result_error('VALIDATION_ERROR', 'Approve or reject.'); end if;
  if not p_approve and pg_catalog.length(v_reason) < 3 then return public.work_order_result_error('VALIDATION_ERROR', 'Give the reason for rejecting.'); end if;
  v_name := coalesce(actor ->> 'display_name', actor ->> 'name');
  v_label := pg_catalog.to_char(r.shift_date, 'Dy DD Mon') || ' ' || r.kind || ' shift';
  if p_approve then
    if public.roster_shift_start(r.facility_id, r.shift_date, r.kind) <= pg_catalog.now() then
      return public.work_order_result_error('TOO_LATE', 'The shift has already started; change it on the Duty roster instead.'); end if;
    select * into s from public.roster_shift(r.facility_id, r.shift_date, r.kind);
    v_sup := s.supervisor_id; v_techs := s.technician_ids;
    if r.requester_role = 'supervisor' then v_sup := r.partner_id;
    else v_techs := array_remove(v_techs, r.requester_id); if r.partner_id is not null then v_techs := array_append(v_techs, r.partner_id); end if; end if;
    update public.roster_shift_assignments set active = false, ended_by = (actor ->> 'id')::uuid, ended_at = pg_catalog.now(), ended_reason = 'Replaced by an approved request'
      where facility_id = r.facility_id and shift_date = r.shift_date and kind = r.kind and active;
    insert into public.roster_shift_assignments(facility_id, shift_date, kind, supervisor_id, technician_ids, reason, set_by)
    values (r.facility_id, r.shift_date, r.kind, v_sup, coalesce(v_techs, '{}'),
      'Approved ' || r.request_type || ' request: ' || r.note, (actor ->> 'id')::uuid);
  end if;
  update public.roster_change_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = (actor ->> 'id')::uuid,
    decided_at = pg_catalog.now(), decision_reason = nullif(v_reason, '') where id = r.id returning * into r;
  perform public.roster_notice(r.facility_id, 'roster_change_decided', 'roster_change:' || r.id || ':decided:' || r.requester_id, r.requester_id, pg_catalog.jsonb_build_object('request_id', r.id,
    'message', 'Your request for the ' || v_label || ' was ' || case when p_approve then 'approved' else 'rejected' end || ' by ' || v_name || coalesce(': ' || r.decision_reason, '') || '.'));
  if r.partner_id is not null then
    perform public.roster_notice(r.facility_id, 'roster_change_decided', 'roster_change:' || r.id || ':decided:' || r.partner_id, r.partner_id, pg_catalog.jsonb_build_object('request_id', r.id,
      'message', case when p_approve then 'You now work the ' || v_label || ' (approved by ' || v_name || ').' else 'The request for you to take the ' || v_label || ' was rejected by ' || v_name || coalesce(': ' || r.decision_reason, '') || '.' end));
  end if;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor ->> 'id')::uuid, 'roster_change_decided', v_name, pg_catalog.to_jsonb(r)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'status', r.status);
end;
$function$;

create or replace function public.withdraw_shift_change(p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); r public.roster_change_requests;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  select * into r from public.roster_change_requests where id = p_request_id for update;
  if r.id is null or r.requester_id <> (actor ->> 'id')::uuid then return public.work_order_result_error('ACCESS_DENIED', 'Only the person who asked can withdraw a request.'); end if;
  if r.status not in ('awaiting_partner','awaiting_approval') then return public.work_order_result_error('VALIDATION_ERROR', 'This request is already decided.'); end if;
  update public.roster_change_requests set status = 'withdrawn' where id = r.id;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor ->> 'id')::uuid, 'roster_change_withdrawn', coalesce(actor ->> 'display_name', actor ->> 'name'), pg_catalog.jsonb_build_object('request_id', r.id)::text);
  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

-- 2. Shift handover ----------------------------------------------------------------------------------------------------
create table public.work_order_handovers (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null references public.work_orders(id) on delete restrict,
  from_id uuid not null references public.profiles(id) on delete restrict,
  to_id uuid not null references public.profiles(id) on delete restrict,
  note text,
  kind text not null check (kind in ('manual','automatic')),
  status text not null check (status in ('offered','accepted','cancelled')),
  handed_at timestamptz not null default pg_catalog.now(),
  accepted_at timestamptz,
  check (from_id <> to_id),
  check ((status = 'accepted') = (accepted_at is not null))
);
create unique index work_order_handovers_offered_idx on public.work_order_handovers(work_order_id) where status = 'offered';
comment on table public.work_order_handovers is 'M43: a Work Order handed from one Technician to the next at a shift change, with the note and the times.';
alter table public.work_order_handovers enable row level security;
revoke all on public.work_order_handovers from public, anon, authenticated, service_role;
grant select on public.work_order_handovers to authenticated;
create policy work_order_handovers_read on public.work_order_handovers for select to authenticated using (
  exists(select 1 from public.work_orders w where w.id = work_order_id));

create or replace function public.handover_work_order(p_work_order_id uuid, p_to uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); w public.work_orders; v_to uuid := p_to; v_now record; v_next record; h public.work_order_handovers;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  select * into w from public.work_orders where id = p_work_order_id for update;
  if w.id is null then return public.work_order_result_error('NOT_FOUND', 'Work Order not found.'); end if;
  if w.assigned_technician_id is distinct from (actor ->> 'id')::uuid then return public.work_order_result_error('ACCESS_DENIED', 'Only the job''s Lead Technician hands it over.'); end if;
  if w.status not in ('approved','assigned','in_progress') then return public.work_order_result_error('VALIDATION_ERROR', 'Only a job not yet finished is handed over.'); end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_note, ''))) < 3 then return public.work_order_result_error('VALIDATION_ERROR', 'Write a short handover note: what is done, what is left, any hazard.'); end if;
  if v_to is null and w.facility_id is not null and exists(select 1 from public.facility_rosters where facility_id = w.facility_id) then
    select * into v_now from public.roster_shift_of(w.facility_id, pg_catalog.now());
    select * into v_next from public.roster_shift(w.facility_id, (select shift_date from public.roster_shift_of(w.facility_id, v_now.ends_at)), (select kind from public.roster_shift_of(w.facility_id, v_now.ends_at)));
    select t into v_to from unnest(v_next.technician_ids) t where t <> w.assigned_technician_id and t is distinct from w.second_technician_id limit 1;
  end if;
  if v_to is null then return public.work_order_result_error('VALIDATION_ERROR', 'Choose the Technician to hand over to.'); end if;
  if v_to = w.assigned_technician_id then return public.work_order_result_error('VALIDATION_ERROR', 'Choose someone else.'); end if;
  if v_to = w.second_technician_id then return public.work_order_result_error('VALIDATION_ERROR', 'That Technician checks this job (Checking Technician); choose someone else.'); end if;
  if not public.active_facility_member(w.facility_id, 'technician', v_to) then return public.work_order_result_error('INVALID_REFERENCE', 'Hand over to a Technician of this facility.'); end if;
  update public.work_order_handovers set status = 'cancelled' where work_order_id = w.id and status = 'offered';
  insert into public.work_order_handovers(work_order_id, from_id, to_id, note, kind, status) values (w.id, w.assigned_technician_id, v_to, pg_catalog.btrim(p_note), 'manual', 'offered') returning * into h;
  insert into public.activity_logs(user_id, work_order_id, action, actor, note) values ((actor ->> 'id')::uuid, w.id, 'work_order_handover_offered', coalesce(actor ->> 'display_name', actor ->> 'name'),
    pg_catalog.jsonb_build_object('handover_id', h.id, 'to', v_to, 'note', h.note)::text);
  insert into public.notification_outbox(work_order_id, event_type, event_key, recipient_user_id, recipient_profile_id, recipient_email, channel, payload, delivery_status)
  select w.id, 'work_order_handover_offered', 'handover:' || h.id, p.id, p.id, p.email, 'email', pg_catalog.jsonb_build_object('work_order_id', w.id, 'work_order_number', w.work_order_number, 'note', h.note), 'pending'
  from public.profiles p where p.id = v_to;
  return pg_catalog.jsonb_build_object('ok', true, 'handover_id', h.id, 'to', v_to, 'to_name', (select display_name from public.profiles where id = v_to));
end;
$function$;

create or replace function public.accept_work_order_handover(p_handover_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); h public.work_order_handovers; w public.work_orders;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  select * into h from public.work_order_handovers where id = p_handover_id for update;
  if h.id is null then return public.work_order_result_error('NOT_FOUND', 'Handover not found.'); end if;
  if h.to_id <> (actor ->> 'id')::uuid then return public.work_order_result_error('ACCESS_DENIED', 'Only the Technician it was handed to accepts it.'); end if;
  if h.status <> 'offered' then return public.work_order_result_error('VALIDATION_ERROR', 'This handover is no longer open.'); end if;
  select * into w from public.work_orders where id = h.work_order_id for update;
  if w.status not in ('approved','assigned','in_progress') then return public.work_order_result_error('VALIDATION_ERROR', 'The job is already finished.'); end if;
  update public.work_orders set assigned_technician_id = h.to_id, assigned_at = pg_catalog.now(), updated_at = pg_catalog.now() where id = w.id;
  update public.work_order_handovers set status = 'accepted', accepted_at = pg_catalog.now() where id = h.id;
  insert into public.activity_logs(user_id, work_order_id, action, actor, note) values (h.to_id, w.id, 'work_order_handed_over', coalesce(actor ->> 'display_name', actor ->> 'name'),
    pg_catalog.jsonb_build_object('handover_id', h.id, 'from', h.from_id, 'to', h.to_id, 'kind', 'manual', 'note', h.note)::text);
  return pg_catalog.jsonb_build_object('ok', true);
end;
$function$;

-- At the shift change: a job in progress with a Technician who is no longer on duty goes to the incoming duty
-- Technician (unless it was handed over this shift already), and the duty Supervisor is told. Run whenever the
-- facility's staff open FMWorks, so the change happens without a timer; safe to run again.
create or replace function public.roster_auto_handover(p_facility_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare v_shift record; d jsonb; v_techs uuid[]; v_sup uuid; w record; v_to uuid; n integer := 0; h public.work_order_handovers;
begin
  if not public.facility_member(p_facility_id) then return pg_catalog.jsonb_build_object('ok', false); end if;
  if not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then return pg_catalog.jsonb_build_object('ok', true, 'handed_over', 0); end if;
  select * into v_shift from public.roster_shift_of(p_facility_id, pg_catalog.now());
  select r.technician_ids, r.supervisor_id into v_techs, v_sup from public.roster_shift(p_facility_id, v_shift.shift_date, v_shift.kind) r;
  if coalesce(pg_catalog.cardinality(v_techs), 0) = 0 then return pg_catalog.jsonb_build_object('ok', true, 'handed_over', 0); end if;
  for w in select x.* from public.work_orders x
           where x.facility_id = p_facility_id and x.status = 'in_progress' and x.assigned_technician_id is not null
             and not (x.assigned_technician_id = any(v_techs)) and coalesce(x.assigned_at, x.created_at) < v_shift.starts_at
             and not exists(select 1 from public.work_order_handovers y where y.work_order_id = x.id and y.handed_at >= v_shift.starts_at)
           for update skip locked loop
    select t into v_to from unnest(v_techs) t where t is distinct from w.second_technician_id order by t = v_techs[1] desc limit 1;
    continue when v_to is null;
    update public.work_order_handovers set status = 'cancelled' where work_order_id = w.id and status = 'offered';
    insert into public.work_order_handovers(work_order_id, from_id, to_id, note, kind, status, accepted_at)
    values (w.id, w.assigned_technician_id, v_to, 'Handed over automatically at the ' || v_shift.kind || ' shift change (' || pg_catalog.to_char(v_shift.starts_at at time zone 'Asia/Singapore', 'DD Mon HH24:MI') || ')',
      'automatic', 'accepted', pg_catalog.now()) returning * into h;
    update public.work_orders set assigned_technician_id = v_to, assigned_at = pg_catalog.now(), updated_at = pg_catalog.now() where id = w.id;
    insert into public.activity_logs(user_id, work_order_id, action, actor, note) values (v_to, w.id, 'work_order_handed_over', 'FMWorks shift change',
      pg_catalog.jsonb_build_object('handover_id', h.id, 'from', h.from_id, 'to', v_to, 'kind', 'automatic')::text);
    insert into public.notification_outbox(work_order_id, event_type, event_key, recipient_user_id, recipient_profile_id, recipient_email, channel, payload, delivery_status)
    select w.id, 'work_order_handed_over', 'handover:' || h.id || ':' || p.id, p.id, p.id, p.email, 'email', pg_catalog.jsonb_build_object('work_order_id', w.id, 'work_order_number', w.work_order_number), 'pending'
    from public.profiles p where p.id in (v_to, v_sup) and p.is_active and p.deleted_at is null;
    n := n + 1;
  end loop;
  return pg_catalog.jsonb_build_object('ok', true, 'handed_over', n);
end;
$function$;

-- 3. Emergency incidents call the duty crew first ---------------------------------------------------------------------
create or replace function public.create_incident(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  actor_id uuid := auth.uid(); actor_role text := public.current_user_role();
  incident public.incidents; responder_profile uuid; responder_team uuid;
  roster_count integer; responder_sms boolean:=true; responder_whatsapp boolean:=true;
  v_facility uuid; v_choices integer; v_duty jsonb; v_duty_techs uuid[] := '{}'; v_duty_sup uuid;
begin
  if actor_id is null or actor_role is null then
    return public.incident_result_error('AUTHENTICATION_REQUIRED','Authentication is required.');
  end if;
  if actor_role = 'technician' then
    return public.incident_result_error('ACCESS_DENIED','Your role cannot report an incident.');
  end if;
  if pg_catalog.lower(coalesce(p_payload->>'incident_type','')) not in
    ('lift_entrapment','fire','flood','major_water_leak','electrical_failure','gas_leak','chemical_spill','medical_emergency','security','other') then
    return public.incident_result_error('VALIDATION_ERROR','Incident type is invalid.');
  end if;
  if pg_catalog.lower(coalesce(p_payload->>'severity','emergency')) not in ('emergency','critical','high','medium','low') then
    return public.incident_result_error('VALIDATION_ERROR','Incident severity is invalid.');
  end if;
  if pg_catalog.btrim(coalesce(p_payload->>'location','')) = '' or pg_catalog.btrim(coalesce(p_payload->>'description','')) = '' then
    return public.incident_result_error('VALIDATION_ERROR','Location and description are required.');
  end if;
  -- M39 (D-81): the incident belongs to a facility — the one chosen, else the reporter's only facility (or the only
  -- active facility for the Super-Administrator). Alerts go to that facility's on-call list.
  v_facility := nullif(p_payload->>'facility_id','')::uuid;
  if v_facility is null then
    if actor_role = 'administrator' then
      select count(*), (pg_catalog.array_agg(s.id))[1] into v_choices, v_facility from public.sites s where s.is_active;
    else
      select count(distinct m.facility_id), (pg_catalog.array_agg(m.facility_id))[1] into v_choices, v_facility
      from public.facility_memberships m where m.profile_id = actor_id and m.active
        and m.effective_from <= pg_catalog.now() and (m.effective_to is null or m.effective_to > pg_catalog.now());
    end if;
    -- Several to choose from and none chosen: the facility stays unknown, and the alert falls back to the on-call
    -- entries with no facility and every Supervisor (the screen asks for the facility, so this is rare).
    if v_choices > 1 then v_facility := null; end if;
  end if;
  if v_facility is not null and not exists(select 1 from public.sites s where s.id = v_facility and s.is_active) then
    return public.incident_result_error('VALIDATION_ERROR','Facility not found.'); end if;
  if v_facility is not null and actor_role <> 'administrator' and not public.facility_member(v_facility) then
    return public.incident_result_error('ACCESS_DENIED','You can report incidents only at your own facility.'); end if;

  with valid_roster as (
    select r.* from public.emergency_response_roster r
    left join public.profiles p on p.id=r.profile_id
    left join public.maintenance_teams t on t.id=r.team_id
    where r.active and r.receive_emergency_alerts
      and (r.active_from is null or r.active_from<=pg_catalog.now())
      and (r.active_to is null or r.active_to>pg_catalog.now())
      and (r.incident_type is null or r.incident_type=pg_catalog.lower(p_payload->>'incident_type'))
      and (r.facility_id is null or r.facility_id is not distinct from v_facility)
      and ((p.id is not null and p.role='technician' and p.is_active and p.deleted_at is null)
        or (t.id is not null and t.is_active and t.deleted_at is null))
  )
  select count(*), (pg_catalog.array_agg(r.profile_id))[1], (pg_catalog.array_agg(r.team_id))[1],
    (pg_catalog.array_agg(r.sms_enabled))[1],(pg_catalog.array_agg(r.whatsapp_enabled))[1]
    into roster_count, responder_profile, responder_team,responder_sms,responder_whatsapp
  from valid_roster r where r.escalation_order=(select min(escalation_order) from valid_roster);
  if roster_count <> 1 then responder_profile:=null; responder_team:=null; responder_sms:=false; responder_whatsapp:=false; end if;
  -- M43 (owner, 29-30 Nov 2026): the duty crew of the Duty roster is called first — the duty Technicians, then the duty
  -- Supervisor, then the Facility Manager. The hand-kept On-call Roster is used only when the facility has no roster or
  -- nobody is on duty (an override for special cases).
  if v_facility is not null and exists(select 1 from public.facility_rosters fr where fr.facility_id = v_facility) then
    v_duty := public.roster_on_duty(v_facility, pg_catalog.now());
    select coalesce(pg_catalog.array_agg((t ->> 'id')::uuid), '{}') into v_duty_techs
      from pg_catalog.jsonb_array_elements(coalesce(v_duty -> 'technicians', '[]'::jsonb)) t where t ->> 'id' is not null;
    v_duty_sup := nullif(v_duty #>> '{supervisor,id}', '')::uuid;
    if pg_catalog.cardinality(v_duty_techs) > 0 then
      responder_profile := v_duty_techs[1]; responder_team := null; responder_sms := true; responder_whatsapp := true;
    end if;
  end if;

  insert into public.incidents (
    incident_number, incident_type, severity, location, description, reported_by,
    incident_commander_id, assigned_technician_id, assigned_team_id,
    acknowledgement_deadline, facility_id
  ) values (
    null, pg_catalog.lower(p_payload->>'incident_type'),
    pg_catalog.lower(coalesce(p_payload->>'severity','emergency')),
    pg_catalog.btrim(p_payload->>'location'), pg_catalog.btrim(p_payload->>'description'), actor_id,
    case when actor_role in ('administrator','supervisor') then actor_id else null end,
    responder_profile, responder_team, pg_catalog.now() + interval '5 minutes', v_facility
  ) returning * into incident;

  insert into public.activity_logs (user_id, incident_id, action, from_status, to_status, actor, note)
  select actor_id, incident.id, 'incident_created', null, 'reported', p.display_name,
    pg_catalog.jsonb_build_object('severity',incident.severity,'incident_type',incident.incident_type,
      'assignment_state',case when responder_profile is null and responder_team is null then 'UNASSIGNED_EMERGENCY' else 'ASSIGNED' end)::text
  from public.profiles p where p.id = actor_id;

  insert into public.notification_outbox (
    incident_id,event_type,event_key,recipient_user_id,recipient_profile_id,
    recipient_email,channel,payload,delivery_status,provider,result_code
  )
  select incident.id,'emergency_incident_reported',incident.id::text||':emergency',recipient.id,recipient.id,
    recipient.email,channel.name,
    pg_catalog.jsonb_build_object('incident_number',incident.incident_number,'incident_path','/incidents/'||incident.id::text),
    'pending','none','PENDING'
  from (
    -- The Super-Administrator, and the Supervisors and Facility Manager of the incident's facility (all Supervisors
    -- when the facility is unknown).
    select p.id,p.email,true as sms_enabled,true as whatsapp_enabled from public.profiles p
      where p.is_active and p.deleted_at is null and (p.role = 'administrator' or (p.role in ('supervisor','facility_manager') and (
        (v_facility is null and p.role = 'supervisor') or exists(select 1 from public.facility_memberships m where m.profile_id = p.id and m.facility_id = v_facility and m.active
          and m.effective_from <= pg_catalog.now() and (m.effective_to is null or m.effective_to > pg_catalog.now())))))
    union
    select p.id,p.email,responder_sms,responder_whatsapp from public.profiles p where p.id=responder_profile
    union
    -- M43: both duty Technicians and the duty Supervisor.
    select p.id,p.email,true,true from public.profiles p where (p.id = any(v_duty_techs) or p.id = v_duty_sup) and p.is_active and p.deleted_at is null
    union
    select p.id,p.email,responder_sms,responder_whatsapp from public.maintenance_team_members m join public.profiles p on p.id=m.profile_id
      where m.team_id=responder_team and m.is_active and p.is_active and p.deleted_at is null
  ) recipient cross join (values ('sms'),('whatsapp')) channel(name)
  where (channel.name='sms' and recipient.sms_enabled) or (channel.name='whatsapp' and recipient.whatsapp_enabled)
  on conflict do nothing;

  insert into public.activity_logs (user_id, incident_id, action, actor, note)
  select actor_id, incident.id, 'incident_duty_crew_called', 'FMWorks', pg_catalog.jsonb_build_object('duty_technicians', to_jsonb(v_duty_techs), 'duty_supervisor', v_duty_sup)::text
  where pg_catalog.cardinality(v_duty_techs) > 0;
  return pg_catalog.jsonb_build_object('ok',true,'incident',pg_catalog.to_jsonb(incident),
    'assignment_state',case when responder_profile is null and responder_team is null then 'UNASSIGNED_EMERGENCY' else 'ASSIGNED' end);
exception when invalid_text_representation then
  return public.incident_result_error('VALIDATION_ERROR','Facility reference is invalid.');
when others then
  return public.incident_result_error('INTERNAL_ERROR','The emergency incident could not be created.');
end;
$fn$;
revoke all on function public.roster_shift_start(uuid, date, text), public.roster_back_to_back(uuid, date, text, uuid),
  public.roster_request_approver(public.roster_change_requests), public.roster_notice(uuid, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.roster_shift_start(uuid, date, text), public.roster_back_to_back(uuid, date, text, uuid),
  public.roster_request_approver(public.roster_change_requests), public.roster_notice(uuid, text, text, uuid, jsonb) to service_role;
revoke all on function public.request_shift_change(uuid, date, text, text, uuid, text), public.respond_shift_change(uuid, boolean, text),
  public.decide_shift_change(uuid, boolean, text), public.withdraw_shift_change(uuid), public.handover_work_order(uuid, uuid, text),
  public.accept_work_order_handover(uuid), public.roster_auto_handover(uuid) from public, anon, service_role;
grant execute on function public.request_shift_change(uuid, date, text, text, uuid, text), public.respond_shift_change(uuid, boolean, text),
  public.decide_shift_change(uuid, boolean, text), public.withdraw_shift_change(uuid), public.handover_work_order(uuid, uuid, text),
  public.accept_work_order_handover(uuid), public.roster_auto_handover(uuid) to authenticated;

-- 4. UAT 1 Dec 2026 (owner): assigning an approved Work Order. The manager assigns a Technician of the job's facility
--    (the duty Technician is recommended on screen; another may be chosen) and the assigned Technician is told, by
--    in-app notice and email, to carry out the Work Order. Otherwise as before (0033).
create or replace function public.assign_work_order(p_work_order_id uuid, p_assignment_type text, p_assignee_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare
  actor jsonb := public.work_order_actor(); actor_id uuid; actor_name text; actor_role text;
  previous public.work_orders%rowtype; result public.work_orders%rowtype; assignee_name text;
  mode text := pg_catalog.lower(coalesce(p_assignment_type, ''));
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'An active authenticated profile is required.'); end if;
  actor_id := (actor ->> 'id')::uuid; actor_name := actor ->> 'name'; actor_role := actor ->> 'role';
  if actor_role not in ('approver','supervisor','facility_manager','administrator') then return public.work_order_result_error('ACCESS_DENIED', 'Your role cannot assign work orders.'); end if;
  select * into previous from public.work_orders where id = p_work_order_id for update;
  if not found then return public.work_order_result_error('NOT_FOUND', 'Work order not found.'); end if;
  if not public.approval_facility_permitted(previous.facility_id) then return public.work_order_result_error('ACCESS_DENIED', 'Active same-facility approval membership is required.'); end if;
  if previous.status not in ('approved','assigned') then return public.work_order_result_error('INVALID_TRANSITION', 'Assignment is allowed only after approval.'); end if;
  if mode = 'technician' then
    select display_name into assignee_name from public.profiles where id = p_assignee_id and role = 'technician' and is_active = true and deleted_at is null;
    if assignee_name is not null and previous.facility_id is not null and not public.active_facility_member(previous.facility_id, 'technician', p_assignee_id) then
      return public.work_order_result_error('INACTIVE_REFERENCE', 'Choose a Technician of this Work Order''s facility.'); end if;
  elsif mode = 'vendor' then
    select name into assignee_name from public.vendors where id = p_assignee_id and active = true and deleted_at is null;
  elsif mode = 'team' then
    select name into assignee_name from public.maintenance_teams where id = p_assignee_id and is_active = true and deleted_at is null;
  else return public.work_order_result_error('INVALID_ASSIGNMENT', 'Assignment type is invalid.');
  end if;
  if assignee_name is null then return public.work_order_result_error('INACTIVE_REFERENCE', 'The selected assignee is unavailable.'); end if;
  if previous.status = 'assigned' and (
    (mode = 'technician' and previous.assigned_technician_id = p_assignee_id and previous.assigned_vendor_id is null and previous.assigned_team_id is null)
    or (mode = 'vendor' and previous.assigned_vendor_id = p_assignee_id and previous.assigned_technician_id is null and previous.assigned_team_id is null)
    or (mode = 'team' and previous.assigned_team_id = p_assignee_id and previous.assigned_technician_id is null and previous.assigned_vendor_id is null)
  ) then
    return pg_catalog.jsonb_build_object('ok', true, 'code', 'NO_CHANGE', 'message', 'The work order is already assigned to this assignee.', 'work_order', pg_catalog.to_jsonb(previous));
  end if;
  begin
    update public.work_orders set
      assigned_technician_id = case when mode = 'technician' then p_assignee_id else null end,
      assigned_vendor_id = case when mode = 'vendor' then p_assignee_id else null end,
      assigned_team_id = case when mode = 'team' then p_assignee_id else null end,
      assigned_to = assignee_name, assigned_by = actor_name, assigned_by_user_id = actor_id,
      assigned_at = pg_catalog.now(), accepted_at = null, status = 'assigned', updated_at = pg_catalog.now()
    where id = p_work_order_id returning * into result;
    insert into public.activity_logs (user_id, work_order_id, action, from_status, to_status, actor, note)
    values (actor_id, result.id, case when previous.status = 'assigned' then 'work_order_reassigned' else 'work_order_assigned' end,
      previous.status, result.status, actor_name,
      pg_catalog.jsonb_build_object('assignment_type', mode, 'assignee_id', p_assignee_id, 'assignee_name', assignee_name)::text);
    if mode = 'technician' then
      perform public.work_order_notify(result.id, 'work_order_technician_assigned', false, true, actor_id);
    end if;
    return pg_catalog.jsonb_build_object('ok', true, 'work_order', pg_catalog.to_jsonb(result));
  exception when others then return public.work_order_result_error('INTERNAL_ERROR', 'Work-order assignment failed.'); end;
end;
$function$;
revoke all on function public.assign_work_order(uuid, text, uuid) from public, anon, service_role;
grant execute on function public.assign_work_order(uuid, text, uuid) to authenticated;

commit;
