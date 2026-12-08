begin;
-- F2-77 (owner, 8 Dec 2026): "How to ensure that all these blockage and miscommunication between the technicians and
-- superiors are properly communicated will largely depend on the app to inform each individual."
--
-- On FW-2026-0619 Farid Ismail's endorsement stopped counting when the final cost changed after it, and nobody told
-- him; Siti Rahman was refused and could not tell him either. This migration:
--   * work_order_blocker(id): the database itself says who must act next and what they must do (the quotation still a
--     Draft, the Checking Technician's endorsement, the Draft, or "an Approver");
--   * nudge_work_order_blocker(id): an Approver, Supervisor, Facility Manager or Administrator of the facility presses
--     "Tell him" on the Work Order and that person gets a notice straight away (at most one every 30 minutes);
--   * a trigger tells the named Checking Technician when a saved final cost makes his endorsement stop counting, so he
--     never assumes it was accepted.

create or replace function public.work_order_blocker(p_work_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $function$
declare w public.work_orders%rowtype; q public.contractor_quotations%rowtype; other uuid;
begin
  if public.work_order_actor() is null then return public.work_order_result_error('ACCESS_DENIED','An active authenticated profile is required.'); end if;
  select * into w from public.work_orders where id = p_work_order_id;
  if not found then return public.work_order_result_error('NOT_FOUND','Work order not found.'); end if;
  -- An emergency job whose after-the-fact quotation is still a Draft: the assigned Technician submits it.
  if w.status = 'completed' and not w.in_house_work then
    select * into q from public.contractor_quotations where work_order_id = w.id and status in ('draft','returned')
      order by created_at limit 1;
    if found then
      return pg_catalog.jsonb_build_object('ok',true,'role','Lead Technician','profile_id',w.assigned_technician_id,
        'action','submit the after-the-fact quotation for approval (Submit for Approval in the Proposal / Quotation box)','href','#proposal-heading');
    end if;
  end if;
  -- The Checking Technician's review endorsement is due: the named one, or any other Technician of the facility.
  if w.status = 'completed' and public.work_order_endorsement_missing(w.id,'review') then
    other := w.second_technician_id;
    if other is null then
      select p.id into other from public.profiles p
        where p.role = 'technician' and p.is_active and p.deleted_at is null
          and p.id is distinct from w.assigned_technician_id and p.id is distinct from w.requested_by
          and public.technician_facility_read_permitted(w.facility_id)
        order by p.display_name limit 1;
    end if;
    return pg_catalog.jsonb_build_object('ok',true,'role','Checking Technician','profile_id',other,
      'action','check the work and final cost, then endorse','href','#technician-endorsement');
  end if;
  -- A Draft that has not been submitted: the assigned Technician, or the person who raised it.
  if w.status = 'draft' then
    return pg_catalog.jsonb_build_object('ok',true,'role','Lead Technician','profile_id',coalesce(w.assigned_technician_id,w.requested_by),
      'action','finish the Draft and submit it for approval','href','#execution-title');
  end if;
  return pg_catalog.jsonb_build_object('ok',true,'role',null,'profile_id',null,'action','an Approver reviews it','href','#verification-readiness');
end;$function$;
revoke all on function public.work_order_blocker(uuid) from public, anon, service_role;
grant execute on function public.work_order_blocker(uuid) to authenticated;

create or replace function public.nudge_work_order_blocker(p_work_order_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); actor_id uuid; w public.work_orders%rowtype; b jsonb; pid uuid; nm text; sent integer;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED','An active authenticated profile is required.'); end if;
  actor_id := (actor->>'id')::uuid;
  if actor->>'role' not in ('approver','supervisor','facility_manager','administrator') then
    return public.work_order_result_error('ACCESS_DENIED','Only an Approver, Supervisor, Facility Manager or Administrator may tell the person who is blocking a Work Order.'); end if;
  select * into w from public.work_orders where id = p_work_order_id for update;
  if not found then return public.work_order_result_error('NOT_FOUND','Work order not found.'); end if;
  if not public.approval_facility_permitted(w.facility_id) then
    return public.work_order_result_error('ACCESS_DENIED','This Work Order is outside your permitted scope.'); end if;
  b := public.work_order_blocker(p_work_order_id);
  if b->>'profile_id' is null then
    return pg_catalog.jsonb_build_object('ok',true,'person',null,'code','NO_PERSON','already',false,
      'message','Nobody is blocking this Work Order: it is waiting for an Approver to review it.'); end if;
  pid := (b->>'profile_id')::uuid;
  select display_name into nm from public.profiles where id = pid;
  if exists(select 1 from public.notification_outbox o where o.work_order_id = w.id and o.event_type = 'work_order_nudge'
      and o.recipient_profile_id = pid and o.created_at > pg_catalog.now() - interval '30 minutes') then
    return pg_catalog.jsonb_build_object('ok',true,'person',nm,'role',b->>'role','action',b->>'action','already',true,
      'message',pg_catalog.format('%s was already told in the last 30 minutes.', coalesce(nm,'The person'))); end if;
  sent := public.work_order_notify_person(w.id,'work_order_nudge',pid);
  insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note)
  values (actor_id,w.id,'work_order_blocker_nudged',w.status,w.status,coalesce(actor->>'display_name',actor->>'name','Unknown user'),
    pg_catalog.jsonb_build_object('profile_id',pid,'display_name',nm,'role',b->>'role','action',b->>'action','notices',sent)::text);
  return pg_catalog.jsonb_build_object('ok',true,'person',nm,'role',b->>'role','action',b->>'action','already',false,
    'message',pg_catalog.format('%s was told: %s.', coalesce(nm,'The person'), b->>'action'));
end;$function$;
revoke all on function public.nudge_work_order_blocker(uuid) from public, anon, service_role;
grant execute on function public.nudge_work_order_blocker(uuid) to authenticated;

-- F2-76/F2-77: when a saved final cost (or its quotation document) makes the Checking Technician's endorsement stop
-- counting, tell him at once, so he does not assume it was accepted.
create or replace function public.notify_checker_endorsement_superseded()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare w public.work_orders%rowtype; e public.work_order_endorsements%rowtype;
begin
  select * into w from public.work_orders where id = new.work_order_id;
  if not found or w.status <> 'completed' or w.second_technician_id is null then return null; end if;
  if not public.work_order_endorsement_missing(w.id,'review') then return null; end if;
  select * into e from public.work_order_endorsements where work_order_id = w.id and stage = 'review'
    order by endorsed_at desc limit 1;
  if not found then return null; end if;
  if e.final_cost_fingerprint is not distinct from public.work_order_final_cost_fingerprint(w.id) then return null; end if;
  perform public.work_order_notify_person(w.id,'work_order_endorsement_due',w.second_technician_id);
  return null;
end;$function$;
revoke all on function public.notify_checker_endorsement_superseded() from public, anon, authenticated, service_role;
drop trigger if exists notify_checker_endorsement_superseded on public.work_order_final_cost_submissions;
create trigger notify_checker_endorsement_superseded after insert or update on public.work_order_final_cost_submissions
  for each row execute function public.notify_checker_endorsement_superseded();
drop trigger if exists notify_checker_endorsement_superseded_docs on public.work_order_final_cost_documents;
create trigger notify_checker_endorsement_superseded_docs after insert or update on public.work_order_final_cost_documents
  for each row execute function public.notify_checker_endorsement_superseded();

do $postcheck$
begin
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.nudge_work_order_blocker(uuid)'::regprocedure), 'approval_facility_permitted') = 0 then
    raise exception 'F2-77 postcheck failed: the facility check is missing from nudge_work_order_blocker';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.work_order_blocker(uuid)'::regprocedure), 'work_order_endorsement_missing') = 0 then
    raise exception 'F2-77 postcheck failed: work_order_blocker does not read the endorsement rule';
  end if;
  if not exists(select 1 from pg_catalog.pg_trigger where tgname = 'notify_checker_endorsement_superseded' and not tgisinternal) then
    raise exception 'F2-77 postcheck failed: the superseded-endorsement notice trigger was not installed';
  end if;
end
$postcheck$;
commit;
