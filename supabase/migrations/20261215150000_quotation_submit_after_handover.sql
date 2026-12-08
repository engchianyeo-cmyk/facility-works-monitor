-- F2-74: the assigned Technician can submit a quotation draft prepared before a shift handover.
--
-- On 8 Dec 2026 Ahmad Rahim prepared the after-the-fact quotation for FW-2026-0619 as a
-- draft at 18:50. At 19:00 the shift handover gave the job to Hari Nair. Hari saw the
-- Submit for Approval form (he is the assigned Technician), but submit_work_order_proposal
-- also required q.prepared_by = the person pressing it, so it refused: only Ahmad had
-- prepared it, and Ahmad was no longer assigned. The quotation could not be submitted by
-- anyone, so the Approver could not approve the work as Completed.
--
-- The rule now: the assigned Technician of the facility submits the quotation. Who prepared
-- the draft is still recorded (prepared_by) and also logged with the submission, so the
-- record still shows what happened. No one else can submit it.
--
-- IMPORTANT: submit_work_order_proposal is only a small wrapper created by
-- 20261003043000_release1_commercial_scope_isolation.sql; it first checks
-- release1_work_order_visible() and then calls submit_work_order_proposal_r1_scope_core.
-- That visibility check must stay in front, or a stranger gets NOT_FOUND instead of
-- ACCESS_DENIED (release:verify checks every function in the family for this). So this
-- migration replaces ONLY the core function defined in
-- 20261020070000_lifecycle_v2_creation_approval.sql; the wrapper is left untouched.

create or replace function public.submit_work_order_proposal_r1_scope_core(p_work_order_id uuid, p_quotation_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare actor jsonb:=public.work_order_actor(); actor_id uuid; w public.work_orders%rowtype; q public.contractor_quotations%rowtype; control public.work_order_financial_controls%rowtype;
  required_count integer; collected_count integer; note_text text;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED','An active authenticated profile is required.'); end if; actor_id:=(actor->>'id')::uuid;
  select * into w from public.work_orders where id=p_work_order_id; select * into q from public.contractor_quotations where id=p_quotation_id and work_order_id=p_work_order_id for update;
  if w.id is null or q.id is null then return public.work_order_result_error('NOT_FOUND','Draft proposal was not found.'); end if;
  if not public.work_order_preparer_permitted(w.id) then return public.work_order_result_error('ACCESS_DENIED','Only the assigned same-facility Technician may submit the quotation.'); end if;
  if q.status not in ('draft','returned') then return public.work_order_result_error('INVALID_TRANSITION','Only a draft or returned proposal may be submitted.'); end if;
  if not exists(select 1 from public.work_order_commercial_documents d where d.quotation_id=q.id and d.document_type='quotation' and d.deleted_at is null) then return public.work_order_result_error('QUOTATION_DOCUMENT_REQUIRED','Attach the authentic contractor quotation before submission.'); end if;
  select * into control from public.work_order_financial_controls where work_order_id=w.id for update;
  select minimum_quotations into required_count from public.commercial_approval_rules where id=control.rule_id and active;
  update public.contractor_quotations set status='submitted',submitted_by=actor_id,submitted_at=pg_catalog.now(),submission_note=nullif(pg_catalog.btrim(coalesce(p_note,'')),''),updated_at=pg_catalog.now() where id=q.id returning * into q;
  select count(distinct vendor_id) into collected_count from public.contractor_quotations where work_order_id=w.id and status in ('submitted','approved');
  note_text:=coalesce(nullif(pg_catalog.btrim(coalesce(p_note,'')),''),'Authentic quotation submitted for governed comparison.');
  if coalesce(required_count,1)=1 then
    update public.work_orders set recommended_vendor_id=q.vendor_id,updated_at=pg_catalog.now() where id=w.id;
    update public.work_order_financial_controls set quoted_cost=q.total_amount,cost_status='recommended',recommended_by=actor_id,recommended_at=pg_catalog.now(),recommendation_note=note_text,financial_approved_by=null,financial_approved_at=null,financial_approval_note=null,approved_budget=null,updated_at=pg_catalog.now() where work_order_id=w.id;
  else
    update public.work_order_financial_controls set cost_status='quotation_recorded',quoted_cost=null,recommended_by=null,recommended_at=null,recommendation_note=null,updated_at=pg_catalog.now() where work_order_id=w.id;
  end if;
  insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note) values(actor_id,w.id,'work_order_quotation_submitted',w.status,w.status,actor->>'name',pg_catalog.jsonb_build_object('quotation_id',q.id,'prepared_by',q.prepared_by,'vendor_id',q.vendor_id,'quoted_amount',q.total_amount,'required_quotations',required_count,'distinct_quotations_collected',collected_count,'ready_for_selection',collected_count>=coalesce(required_count,1))::text);
  return pg_catalog.jsonb_build_object('ok',true,'quotation',pg_catalog.to_jsonb(q),'required_quotations',required_count,'collected_quotations',collected_count,'ready_for_selection',collected_count>=coalesce(required_count,1));
end;$function$;

revoke all on function public.submit_work_order_proposal_r1_scope_core(uuid,uuid,text) from public, anon, authenticated, service_role;

do $postcheck$
declare core_def text:=pg_catalog.pg_get_functiondef('public.submit_work_order_proposal_r1_scope_core(uuid,uuid,text)'::regprocedure);
        wrapper_def text:=pg_catalog.pg_get_functiondef('public.submit_work_order_proposal(uuid,uuid,text)'::regprocedure);
begin
  if position('q.prepared_by is distinct from actor_id' in core_def)>0 then
    raise exception 'F2-74 postcheck failed: the prepared_by restriction is still in submit_work_order_proposal_r1_scope_core';
  end if;
  if position('work_order_preparer_permitted' in core_def)=0 then
    raise exception 'F2-74 postcheck failed: the assigned Technician check is missing';
  end if;
  if position('release1_work_order_visible' in wrapper_def)=0 then
    raise exception 'F2-74 postcheck failed: submit_work_order_proposal is no longer the scope wrapper';
  end if;
  if position('submit_work_order_proposal_r1_scope_core' in wrapper_def)=0 then
    raise exception 'F2-74 postcheck failed: submit_work_order_proposal no longer calls the scope core';
  end if;
  if position('contractor_quotations' in wrapper_def)>0 then
    raise exception 'F2-74 postcheck failed: the wrapper contains the implementation again';
  end if;
end
$postcheck$;
