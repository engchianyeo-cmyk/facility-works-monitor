-- M48 (owner, 1 Dec 2026 17:13-17:18): "Should it be the assigned Technician who has to perform this task?" ...
-- "the FM can also do the job but it must always allow the right Technician to do the necessary work too."
-- 1. A Technician of the facility may take over a job held by someone who is not a Technician (a Facility Manager,
--    Supervisor or Administrator who pressed Accept). He becomes the Lead Technician straight away (photos, checklist,
--    completion); the take-over is logged and the previous holder is told. A job held by another Technician is not taken:
--    that still goes through the Facility Manager (reassign) or a handover.
-- 2. A planned maintenance Work Order arrives with a Technician: the task's named Technician (M34), else the first
--    Technician rostered on the day shift of the due date (or on duty now when the due date has passed).
begin;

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
        'reason','A Technician of the facility took over the job to do the work himself (M48)')::text);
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

-- 2. Planned maintenance Work Orders arrive with a Technician.
create or replace function public.assign_pm_work_order_technician()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_tech uuid; v_fac uuid; v_due date; v_today date := (pg_catalog.now() at time zone 'Asia/Singapore')::date; v_shift record; v_ids uuid[];
begin
  if new.pm_occurrence_id is null or new.assigned_technician_id is not null then return new; end if;
  -- This trigger runs before the one that fills in the facility, so take the facility from the asset.
  v_fac := coalesce(new.facility_id, public.facility_of_asset(new.asset_id));
  select r.assigned_technician_id into v_tech from public.pm_occurrences o join public.maintenance_requirements r on r.id = o.requirement_id
   where o.id = new.pm_occurrence_id;
  if v_tech is not null and not (public.pilot_account_ready(v_tech) and public.active_facility_member(v_fac, 'technician', v_tech)) then v_tech := null; end if;
  -- M48: no named Technician, so the Technician rostered for the work (day shift of the due date, else on duty now).
  if v_tech is null and v_fac is not null and exists(select 1 from public.facility_rosters where facility_id = v_fac) then
    v_due := new.due_date;
    if v_due is not null and v_due >= v_today then
      select x.technician_ids into v_ids from public.roster_shift(v_fac, v_due, 'day') x;
    else
      select * into v_shift from public.roster_shift_of(v_fac, pg_catalog.now());
      select x.technician_ids into v_ids from public.roster_shift(v_fac, v_shift.shift_date, v_shift.kind) x;
    end if;
    select t into v_tech from unnest(coalesce(v_ids, '{}'::uuid[])) with ordinality u(t, n)
     where public.pilot_account_ready(t) and public.active_facility_member(v_fac, 'technician', t) order by n limit 1;
  end if;
  if v_tech is not null then
    new.assigned_technician_id := v_tech;
    new.assigned_at := coalesce(new.assigned_at, pg_catalog.now());
  end if;
  return new;
end;
$function$;
revoke all on function public.assign_pm_work_order_technician() from public, anon, authenticated, service_role;

commit;
