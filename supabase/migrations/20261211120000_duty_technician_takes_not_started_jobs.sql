-- M52 (owner, 3 Dec 2026 12:50-12:53, on FW-2026-0012 held by Ahmad Rahim while Chandra Kumar is on duty): "can Chandra
-- who is the duty Technician take over?" Owner's choice: "Both".
-- 1. At each shift change, a job that has NOT STARTED and is held by a Technician who is not on the incoming shift moves
--    to the incoming duty Technician (as jobs in progress already do since M43). Logged as a handover; both are told.
-- 2. In between, the Technician on duty now may press "Take over this job" on a job that has not started, held by a
--    Technician who is not on duty now. Logged; the previous holder is told.
-- 3. An open job with a Lead Technician but no Checking Technician gets the Lead's roster partner when it is next
--    updated (e.g. approved or assigned), not only when the Lead changes; open jobs without one get it now.
begin;

create or replace function public.technician_on_duty_now(p_facility_id uuid, p_technician uuid)
returns boolean language plpgsql stable security definer set search_path = pg_catalog as $function$
declare s record; ids uuid[];
begin
  if p_facility_id is null or p_technician is null or not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then return false; end if;
  select * into s from public.roster_shift_of(p_facility_id, pg_catalog.now());
  select x.technician_ids into ids from public.roster_shift(p_facility_id, s.shift_date, s.kind) x;
  return p_technician = any(coalesce(ids, '{}'::uuid[]));
end;
$function$;
revoke all on function public.technician_on_duty_now(uuid, uuid) from public, anon;
grant execute on function public.technician_on_duty_now(uuid, uuid) to authenticated, service_role;

create or replace function public.accept_work_responsibility(p_work_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  actor jsonb:=public.work_order_actor();
  actor_id uuid;
  actor_name text;
  actor_role text;
  holder_role text;
  takeover boolean:=false;
  w public.work_orders%rowtype;
  result public.work_orders%rowtype;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED','An active authenticated profile is required.'); end if;
  actor_id:=(actor->>'id')::uuid;
  actor_name:=coalesce(actor->>'display_name',actor->>'name','Unknown user');
  actor_role:=actor->>'role';
  if actor_role not in ('technician','supervisor','facility_manager','administrator') then
    return public.work_order_result_error('ACCESS_DENIED','Field execution authority is required.');
  end if;
  select * into w from public.work_orders where id=p_work_order_id for update;
  if not found then return public.work_order_result_error('NOT_FOUND','Work order not found.'); end if;
  if w.status not in ('approved','assigned','in_progress') then return public.work_order_result_error('INVALID_TRANSITION','Responsibility may be accepted only for approved or active work.'); end if;
  if not public.field_work_facility_permitted(w.facility_id) then return public.work_order_result_error('ACCESS_DENIED','Active facility authority is required for this work order.'); end if;
  if w.assigned_technician_id is not null and w.assigned_technician_id<>actor_id then
    select p.role into holder_role from public.profiles p where p.id=w.assigned_technician_id;
    -- M48: the right Technician can always do the work.
    if actor_role='technician' and coalesce(holder_role,'')<>'technician' and w.assigned_vendor_id is null and w.assigned_team_id is null
       and w.second_technician_id is distinct from actor_id
       and public.active_facility_member(w.facility_id,'technician',actor_id) then
      takeover:=true;
    -- M52: the duty Technician may also take over a job that has not started, held by a Technician who is not on duty now.
    elsif actor_role='technician' and holder_role='technician' and w.started_at is null and w.status in ('approved','assigned')
       and w.assigned_vendor_id is null and w.assigned_team_id is null
       and public.active_facility_member(w.facility_id,'technician',actor_id)
       and public.technician_on_duty_now(w.facility_id,actor_id) and not public.technician_on_duty_now(w.facility_id,w.assigned_technician_id) then
      takeover:=true;
    else
      return public.work_order_result_error('ASSIGNMENT_CONFLICT','Another field-responsible person already owns this work order.');
    end if;
  end if;
  if w.assigned_technician_id=actor_id and w.accepted_at is not null then return pg_catalog.jsonb_build_object('ok',true,'code','NO_CHANGE','work_order',pg_catalog.to_jsonb(w)); end if;

  update public.work_orders
  set assigned_technician_id=actor_id,
      assigned_to=actor_name,
      assigned_at=case when takeover then pg_catalog.now() else coalesce(assigned_at,pg_catalog.now()) end,
      accepted_at=pg_catalog.now(),
      status=case when status='approved' then 'assigned' else status end,
      updated_at=pg_catalog.now()
  where id=w.id
  returning * into result;

  if takeover then
    insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note)
    values(actor_id,w.id,'work_order_taken_over',w.status,result.status,actor_name,
      pg_catalog.jsonb_build_object('from',w.assigned_technician_id,'from_role',holder_role,'to',actor_id,'facility_id',w.facility_id,
        'reason',case when holder_role='technician' then 'The duty Technician took over a job not yet started from a Technician not on duty (M52)' else 'A Technician of the facility took over the job to do the work himself (M48)' end)::text);
    perform public.work_order_notify_person(w.id,'work_order_taken_over',w.assigned_technician_id);
    return pg_catalog.jsonb_build_object('ok',true,'code','TAKEN_OVER','work_order',pg_catalog.to_jsonb(result));
  end if;

  insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note)
  values(actor_id,w.id,'work_order_responsibility_accepted',w.status,result.status,actor_name,
    pg_catalog.jsonb_build_object(
      'responsible_field_profile_id',actor_id,
      'responsible_field_role',actor_role,
      'facility_id',w.facility_id,
      'assigned_vendor_id',w.assigned_vendor_id,
      'accepted_at',pg_catalog.now()
    )::text);

  return pg_catalog.jsonb_build_object('ok',true,'work_order',pg_catalog.to_jsonb(result));
exception
  when check_violation or foreign_key_violation then return public.work_order_result_error('VALIDATION_ERROR','Responsibility could not be accepted.');
  when others then return public.work_order_result_error('INTERNAL_ERROR','Responsibility acceptance failed.');
end;
$function$;
revoke all on function public.accept_work_responsibility(uuid) from public,anon,authenticated,service_role;
grant execute on function public.accept_work_responsibility(uuid) to authenticated;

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
           where x.facility_id = p_facility_id and x.assigned_technician_id is not null
             and (x.status = 'in_progress' or (x.status in ('approved','assigned') and x.started_at is null))
             and x.assigned_vendor_id is null and x.assigned_team_id is null
             and exists(select 1 from public.profiles hp where hp.id = x.assigned_technician_id and hp.role = 'technician')
             and not (x.assigned_technician_id = any(v_techs)) and coalesce(x.assigned_at, x.created_at) < v_shift.starts_at
             and not exists(select 1 from public.work_order_handovers y where y.work_order_id = x.id and y.handed_at >= v_shift.starts_at)
           for update skip locked loop
    select t into v_to from unnest(v_techs) t where t is distinct from w.second_technician_id order by t = v_techs[1] desc limit 1;
    continue when v_to is null;
    update public.work_order_handovers set status = 'cancelled' where work_order_id = w.id and status = 'offered';
    insert into public.work_order_handovers(work_order_id, from_id, to_id, note, kind, status, accepted_at)
    values (w.id, w.assigned_technician_id, v_to, case when w.status = 'in_progress' then '' else 'Not started yet. ' end || 'Handed over automatically at the ' || v_shift.kind || ' shift change (' || pg_catalog.to_char(v_shift.starts_at at time zone 'Asia/Singapore', 'DD Mon HH24:MI') || ')',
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

create or replace function public.work_order_checking_partner()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_fac uuid; v_partner uuid;
begin
  if new.assigned_technician_id is null then return new; end if;
  -- M52: also when an open job with a Lead Technician still has no Checking Technician (e.g. assigned before M49).
  if tg_op = 'UPDATE' and new.assigned_technician_id is not distinct from old.assigned_technician_id
     and not (new.second_technician_id is null and new.status in ('approved','assigned','in_progress')) then return new; end if;
  if new.status in ('reviewed','closed','cancelled') then return new; end if;
  if new.second_technician_id is not null and new.second_technician_id <> new.assigned_technician_id and tg_op = 'UPDATE'
     and exists(select 1 from public.work_order_endorsements e where e.work_order_id = new.id and e.endorsed_by = new.second_technician_id) then
    return new; end if;
  v_fac := coalesce(new.facility_id, public.facility_of_asset(new.asset_id));
  v_partner := public.checking_partner(v_fac, new.assigned_technician_id, array_remove(array[new.requested_by], null));
  if v_partner is not null then
    new.second_technician_id := v_partner;
  elsif new.second_technician_id = new.assigned_technician_id then
    new.second_technician_id := null;
  end if;
  return new;
end;
$function$;
revoke all on function public.work_order_checking_partner() from public, anon, authenticated, service_role;
drop trigger if exists work_order_checking_partner on public.work_orders;
create trigger work_order_checking_partner before insert or update of assigned_technician_id, status on public.work_orders
  for each row execute function public.work_order_checking_partner();

create or replace function public.work_order_checking_partner_notify()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_by uuid := coalesce(auth.uid(), new.assigned_technician_id); lead_changed boolean; checker_changed boolean;
begin
  if new.assigned_technician_id is null then return null; end if;
  lead_changed := tg_op = 'INSERT' or new.assigned_technician_id is distinct from old.assigned_technician_id
    or (old.second_technician_id is null and new.second_technician_id is not null);
  if not lead_changed then return null; end if;
  checker_changed := (tg_op = 'INSERT' and new.second_technician_id is not null) or (tg_op = 'UPDATE' and new.second_technician_id is distinct from old.second_technician_id);
  if checker_changed then
    if tg_op = 'UPDATE' and old.second_technician_id is not null then
      delete from public.work_order_copied_parties c where c.work_order_id = new.id and c.profile_id = old.second_technician_id
        and not exists(select 1 from public.work_order_endorsements e where e.work_order_id = new.id and e.endorsed_by = old.second_technician_id);
    end if;
    if new.second_technician_id is not null then
      insert into public.work_order_copied_parties(work_order_id, profile_id, added_by) values (new.id, new.second_technician_id, v_by) on conflict do nothing;
      perform public.work_order_notify_person(new.id, 'work_order_second_technician_named', new.second_technician_id);
      -- The Lead Technician is told who checks his work.
      perform public.work_order_notify_person(new.id, 'work_order_checking_technician_for_you', new.assigned_technician_id);
    end if;
    insert into public.activity_logs(user_id, work_order_id, action, from_status, to_status, actor, note)
    values (v_by, new.id, 'work_order_second_technician_set', new.status, new.status, 'FMWorks (Duty roster partner)',
      pg_catalog.jsonb_build_object('previous_second_technician_id', case when tg_op = 'UPDATE' then old.second_technician_id end,
        'second_technician_id', new.second_technician_id, 'technician_1_id', new.assigned_technician_id, 'automatic', true,
        'reason', 'The Lead Technician''s partner on the Duty roster (M49)')::text);
  end if;
  return null;
end;
$function$;
revoke all on function public.work_order_checking_partner_notify() from public, anon, authenticated, service_role;
drop trigger if exists work_order_checking_partner_notify on public.work_orders;
create trigger work_order_checking_partner_notify after insert or update of assigned_technician_id, status on public.work_orders
  for each row execute function public.work_order_checking_partner_notify();

-- Open jobs with a Lead Technician and no Checking Technician get the roster partner now (logged, both told).
do $backfill$
declare w record; v_partner uuid;
begin
  for w in select x.* from public.work_orders x
           where x.status in ('approved','assigned','in_progress') and x.assigned_technician_id is not null and x.second_technician_id is null
           for update loop
    v_partner := public.checking_partner(w.facility_id, w.assigned_technician_id, array_remove(array[w.requested_by], null));
    continue when v_partner is null;
    update public.work_orders set second_technician_id = v_partner, updated_at = pg_catalog.now() where id = w.id;
    insert into public.work_order_copied_parties(work_order_id, profile_id, added_by) values (w.id, v_partner, w.assigned_technician_id) on conflict do nothing;
    insert into public.activity_logs(user_id, work_order_id, action, from_status, to_status, actor, note)
    values (w.assigned_technician_id, w.id, 'work_order_second_technician_set', w.status, w.status, 'FMWorks (Duty roster partner)',
      pg_catalog.jsonb_build_object('previous_second_technician_id', null, 'second_technician_id', v_partner, 'technician_1_id', w.assigned_technician_id,
        'automatic', true, 'reason', 'Open job without a Checking Technician: the Lead Technician''s partner on the Duty roster (M52)')::text);
    perform public.work_order_notify_person(w.id, 'work_order_second_technician_named', v_partner);
    perform public.work_order_notify_person(w.id, 'work_order_checking_technician_for_you', w.assigned_technician_id);
  end loop;
end
$backfill$;

commit;
