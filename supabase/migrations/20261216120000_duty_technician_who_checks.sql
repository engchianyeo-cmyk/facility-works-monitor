begin;
-- F2-82 (owner, 10 Dec 2026, found by release:verify at 22:12 SGT): "a job not yet started goes to the duty
-- Technician" failed with {"ok": true, "handed_over": 0}.
-- At the shift change, a job that has not started moves to the incoming duty Technician. The function never gave it to
-- the job's own Checking Technician (Lead and Checking must be different people), so when the only Technician on the
-- incoming shift WAS the Checking Technician, the job did not move at all and stayed with someone who had gone off
-- duty. Now it moves to that Technician, and the Checking Technician is named again (he cannot check his own work);
-- the job never sits with an off-duty Technician while someone is on duty.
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
             and x.status in ('approved','assigned') and x.started_at is null
             and x.assigned_vendor_id is null and x.assigned_team_id is null
             and exists(select 1 from public.profiles hp where hp.id = x.assigned_technician_id and hp.role = 'technician')
             and not (x.assigned_technician_id = any(v_techs)) and coalesce(x.assigned_at, x.created_at) < v_shift.starts_at
             and not exists(select 1 from public.work_order_handovers y where y.work_order_id = x.id and y.handed_at >= v_shift.starts_at)
           for update skip locked loop
    -- Prefer a duty Technician who is not this job's Checking Technician (Lead and Checking stay different people).
    select t into v_to from unnest(v_techs) t where t is distinct from w.second_technician_id order by t = v_techs[1] desc limit 1;
    -- F2-82: the only Technician on duty is this job's Checking Technician. Hand it over anyway and let the
    -- Checking Technician be named again below, so the job never waits with someone who has gone off duty.
    if v_to is null then select t into v_to from unnest(v_techs) t order by t = v_techs[1] desc limit 1; end if;
    continue when v_to is null;
    update public.work_order_handovers set status = 'cancelled' where work_order_id = w.id and status = 'offered';
    insert into public.work_order_handovers(work_order_id, from_id, to_id, note, kind, status, accepted_at)
    values (w.id, w.assigned_technician_id, v_to, 'Not started yet. Handed over automatically at the ' || v_shift.kind || ' shift change (' || pg_catalog.to_char(v_shift.starts_at at time zone 'Asia/Singapore', 'DD Mon HH24:MI') || ')',
      'automatic', 'accepted', pg_catalog.now()) returning * into h;
    -- When the new Lead was the Checking Technician, clear that name; the trigger names a new one (never the Lead).
    update public.work_orders
       set assigned_technician_id = v_to,
           second_technician_id = case when second_technician_id = v_to then null else second_technician_id end,
           assigned_at = pg_catalog.now(), updated_at = pg_catalog.now()
     where id = w.id;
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
revoke all on function public.roster_auto_handover(uuid) from public, anon, authenticated, service_role;
grant execute on function public.roster_auto_handover(uuid) to authenticated;

do $postcheck$
begin
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.roster_auto_handover(uuid)'::regprocedure), 'F2-82: the only Technician on duty is this job''s Checking Technician') = 0
    or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.roster_auto_handover(uuid)'::regprocedure), 'second_technician_id = case when second_technician_id = v_to then null else second_technician_id end') = 0
    or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.roster_auto_handover(uuid)'::regprocedure), 'x.status in (''approved'',''assigned'') and x.started_at is null') = 0
    or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.roster_auto_handover(uuid)'::regprocedure), '''in_progress''') > 0 then
    raise exception 'F2-82 the handover would still leave a not-started job with an off-duty Technician';
  end if;
end;$postcheck$;
commit;
