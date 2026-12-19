-- M63 (owner, 19 Dec 2026, FW-2026-0620): "in case the Lead Technician goes on extended leave then the work order cannot
-- be closed even when someone is available ... that's why it is called shift handover." Completes the owner's 30 Nov
-- instruction ("work that runs over several shifts is followed up by the next duty Technician, who is given the rights on
-- the preceding Technician's Work Order"): the Technician on duty now may also take over a STARTED job (Work in Progress,
-- including an emergency record still waiting for its After photo) whose Lead Technician is not on duty now. The work
-- stays in progress; work already recorded stays credited to whoever did it; the take-over is logged and the previous Lead
-- is told. If the new Lead was the job's Checking Technician, that name is cleared and the roster partner is named again
-- (Lead and Checking are never the same person). The automatic shift-change handover still moves only jobs not yet started.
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
  -- M62 (owner, 13 Dec 2026): a Draft may be taken over by the duty Technician (below), nothing else on a Draft.
  if w.status not in ('draft','approved','assigned','in_progress') then return public.work_order_result_error('INVALID_TRANSITION','Responsibility may be accepted only for approved or active work.'); end if;
  if w.status='draft' and (w.assigned_technician_id is null or w.assigned_technician_id=actor_id) then
    return public.work_order_result_error('INVALID_TRANSITION','Responsibility may be accepted only for approved or active work.');
  end if;
  if not public.field_work_facility_permitted(w.facility_id) then return public.work_order_result_error('ACCESS_DENIED','Active facility authority is required for this work order.'); end if;
  if w.assigned_technician_id is not null and w.assigned_technician_id<>actor_id then
    select p.role into holder_role from public.profiles p where p.id=w.assigned_technician_id;
    -- M48: the right Technician can always do the work.
    if actor_role='technician' and coalesce(holder_role,'')<>'technician' and w.assigned_vendor_id is null and w.assigned_team_id is null
       and w.second_technician_id is distinct from actor_id
       and public.active_facility_member(w.facility_id,'technician',actor_id) then
      takeover:=true;
    -- M52: the duty Technician may also take over a job that has not started, held by a Technician who is not on duty now.
    -- M62 (owner, 13 Dec 2026): ... and a Draft, so the duty Technician can finish and submit it.
    -- M63 (owner, 19 Dec 2026): ... and a started job (Work in Progress), so it can be finished while its Lead is away.
    elsif actor_role='technician' and holder_role='technician' and w.status in ('draft','approved','assigned','in_progress')
       and w.assigned_vendor_id is null and w.assigned_team_id is null
       and public.active_facility_member(w.facility_id,'technician',actor_id)
       and public.technician_on_duty_now(w.facility_id,actor_id) and not public.technician_on_duty_now(w.facility_id,w.assigned_technician_id) then
      takeover:=true;
    else
      return public.work_order_result_error('ASSIGNMENT_CONFLICT','Another field-responsible person already owns this work order.');
    end if;
  end if;
  if w.status='draft' and not takeover then
    return public.work_order_result_error('ASSIGNMENT_CONFLICT','Another field-responsible person already owns this work order.');
  end if;
  if w.assigned_technician_id=actor_id and w.accepted_at is not null then return pg_catalog.jsonb_build_object('ok',true,'code','NO_CHANGE','work_order',pg_catalog.to_jsonb(w)); end if;

  update public.work_orders
  set assigned_technician_id=actor_id,
      assigned_to=actor_name,
      assigned_at=case when takeover then pg_catalog.now() else coalesce(assigned_at,pg_catalog.now()) end,
      -- M63: Lead and Checking are never the same person; the roster partner is named again when this is cleared.
      second_technician_id=case when takeover and second_technician_id=actor_id then null else second_technician_id end,
      accepted_at=case when w.status='draft' then accepted_at else pg_catalog.now() end,
      status=case when status='approved' then 'assigned' else status end,
      updated_at=pg_catalog.now()
  where id=w.id
  returning * into result;

  if takeover then
    insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note)
    values(actor_id,w.id,'work_order_taken_over',w.status,result.status,actor_name,
      pg_catalog.jsonb_build_object('from',w.assigned_technician_id,'from_role',holder_role,'to',actor_id,'facility_id',w.facility_id,
        'reason',case when holder_role='technician' and w.status='in_progress' then 'The duty Technician took over a started job from a Technician not on duty (M63); work already recorded stays credited to whoever did it' when holder_role='technician' and w.status='draft' then 'The duty Technician took over a Draft from a Technician not on duty (M62)' when holder_role='technician' then 'The duty Technician took over a job not yet started from a Technician not on duty (M52)' else 'A Technician of the facility took over the job to do the work himself (M48)' end)::text);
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

commit;
