-- F2-71: a Supervisor can authorise a final-cost variance for their own facility.
--
-- The Final Cost Reconciliation box is shown to Approvers, Supervisors, Facility
-- Managers and Administrators (components/work-orders/release-one-workspace.tsx,
-- "approver" includes "supervisor"), but approve_work_order_final_cost_variance
-- only accepted approver, facility_manager and administrator. A Supervisor saw
-- "ACTION NEEDED - YOUR APPROVAL" and the button, then the database refused with
-- "Independent expenditure authority is required."
--
-- Every other approval in the app (completed work review, no-payment decision,
-- contractor approval) already accepts the Supervisor for their own facility.
-- This migration aligns the variance approval with that rule: the Supervisor is
-- accepted only through an active Supervisor membership of the Work Order's
-- facility (approval_facility_permitted). The Technician still cannot approve
-- their own variance (SELF_APPROVAL_DENIED), and an approval note is still
-- required.
--
-- IMPORTANT: approve_work_order_final_cost_variance is only a small wrapper
-- created by 20261003043000_release1_commercial_scope_isolation.sql; it first
-- checks release1_work_order_visible() and then calls
-- approve_work_order_final_cost_variance_r1_scope_core. That visibility check
-- must stay in front, or a stranger gets INVALID_TRANSITION/NOT_FOUND instead of
-- ACCESS_DENIED (release:verify checks every function in the family for this).
-- So this migration replaces ONLY the core function, whose body is the 21 Sep
-- body from 20260921122902_evidence_final_cost_completion_controls.sql with the
-- Supervisor added and the facility check; the wrapper is left untouched. The
-- older migration is not edited.

create or replace function public.approve_work_order_final_cost_variance_r1_scope_core(p_work_order_id uuid,p_note text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare actor jsonb:=public.work_order_actor(); actor_id uuid; w public.work_orders%rowtype; result public.work_order_final_cost_submissions%rowtype; note text:=nullif(pg_catalog.btrim(coalesce(p_note,'')),'');
begin
 if actor is null then return public.work_order_result_error('ACCESS_DENIED','An active authenticated profile is required.'); end if; actor_id:=(actor->>'id')::uuid;
 if actor->>'role' not in ('approver','supervisor','facility_manager','administrator') then return public.work_order_result_error('ACCESS_DENIED','Independent expenditure authority is required.'); end if;
 select * into w from public.work_orders where id=p_work_order_id;
 if actor->>'role'='supervisor' and not public.approval_facility_permitted(w.facility_id) then return public.work_order_result_error('ACCESS_DENIED','Independent expenditure authority is required for this facility.'); end if;
 select * into result from public.work_order_final_cost_submissions where work_order_id=p_work_order_id for update;
 if result.id is null or result.status<>'variance_pending' then return public.work_order_result_error('INVALID_TRANSITION','A pending final-cost variance was not found.'); end if;
 if result.submitted_by=actor_id then return public.work_order_result_error('SELF_APPROVAL_DENIED','The Technician cannot approve their own final-cost variance.'); end if;
 if note is null then return public.work_order_result_error('VALIDATION_ERROR','An approval note is required.'); end if;
 update public.work_order_final_cost_submissions set status='variance_approved',variance_approved_by=actor_id,variance_approved_at=pg_catalog.now(),variance_approval_note=note,updated_at=pg_catalog.now() where id=result.id returning * into result;
 insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note) values(actor_id,w.id,'work_order_final_cost_variance_approved',w.status,w.status,actor->>'name',pg_catalog.jsonb_build_object('submission_id',result.id,'confirmed_actual_cost',result.confirmed_actual_cost,'approval_note',note)::text);
 return pg_catalog.jsonb_build_object('ok',true,'final_cost',pg_catalog.to_jsonb(result));
end;$function$;

revoke all on function public.approve_work_order_final_cost_variance_r1_scope_core(uuid,text) from public, anon, authenticated, service_role;

do $postcheck$
declare core_def text:=pg_catalog.pg_get_functiondef('public.approve_work_order_final_cost_variance_r1_scope_core(uuid,text)'::regprocedure);
        wrapper_def text:=pg_catalog.pg_get_functiondef('public.approve_work_order_final_cost_variance(uuid,text)'::regprocedure);
begin
  if position('''supervisor''' in core_def)=0 then
    raise exception 'F2-71 postcheck failed: the Supervisor is not accepted by approve_work_order_final_cost_variance_r1_scope_core';
  end if;
  if position('approval_facility_permitted' in core_def)=0 then
    raise exception 'F2-71 postcheck failed: the Supervisor facility check is missing';
  end if;
  if position('release1_work_order_visible' in wrapper_def)=0 then
    raise exception 'F2-71 postcheck failed: approve_work_order_final_cost_variance is no longer the scope wrapper';
  end if;
  if position('approve_work_order_final_cost_variance_r1_scope_core' in wrapper_def)=0 then
    raise exception 'F2-71 postcheck failed: approve_work_order_final_cost_variance no longer calls the scope core';
  end if;
  if position('variance_pending' in wrapper_def)>0 then
    raise exception 'F2-71 postcheck failed: the wrapper contains the implementation again';
  end if;
end
$postcheck$;
