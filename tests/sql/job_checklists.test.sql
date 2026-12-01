\set ON_ERROR_STOP on
-- M44 (owner, 1 Dec 2026): a job checklist on planned maintenance Work Orders (e.g. the annual transformer service). Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Job checklist regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d440000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 super-administrator, 2 facility manager, 3 supervisor, 4 technician (assigned), 5 another technician, 6 technician of another facility
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m44.'||n||'@example.test',jsonb_build_object('display_name','M44 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M44-F','M44 Facility',true),(pg_temp.u(102),'M44-G','M44 Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
 (pg_temp.u(101),pg_temp.u(2),'facility_manager',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(3),'supervisor',pg_temp.u(1)),
 (pg_temp.u(101),pg_temp.u(4),'technician',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(5),'technician',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(6),'technician',pg_temp.u(1));
insert into public.assets(id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,facility_id,created_by,updated_by) values
 (pg_temp.u(201),'M44-TX-01','M44 HT/LT transformer','Transformer','critical','active','M44 Facility','Substation',pg_temp.u(101),pg_temp.u(1),pg_temp.u(1));

select pg_temp.act(pg_temp.u(1));
select public.create_pm_requirement(jsonb_build_object('asset_id',pg_temp.u(201),'title','Annual service and oil/insulation tests','scope','Annual service','maintenance_type','preventive','interval_value',1,'interval_unit','year','first_due_date',(public.pm_business_date()+7)::text)) as req \gset
select set_config('m44.req', (:'req')::jsonb->'requirement'->>'id', true);
select public.activate_pm_requirement(current_setting('m44.req')::uuid) as act \gset
select public.admin_set_pm_mode(pg_temp.u(101),'plan_only','M44 test: the Work Order is made by the test') as m \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run() as run \gset

-- 1. Keeping the checklist: a Technician cannot; the Facility Manager and a Supervisor can; another facility's staff cannot.
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((public.save_checklist_item(current_setting('m44.req')::uuid,null,'Checks','Oil level',null,null,null,null,10,true)->>'code')='ACCESS_DENIED','a Technician does not edit the checklist');
select pg_temp.act(pg_temp.u(2));
select public.save_checklist_item(current_setting('m44.req')::uuid,null,'C. Visual checks','Oil level correct in the conservator gauge',null,null,null,null,10,true) as i1 \gset
select pg_temp.assert_true(((:'i1')::jsonb->>'ok')::boolean,'the Facility Manager adds an item: '||:'i1');
select set_config('m44.i1',(:'i1')::jsonb->'item'->>'id',true);
select pg_temp.act(pg_temp.u(3));
select public.save_checklist_item(current_setting('m44.req')::uuid,null,'D. Electrical tests','Polarisation Index (10 min / 1 min)','PI',2,null,'2 or more is good; below 1.5 investigate',20,true) as i2 \gset
select set_config('m44.i2',(:'i2')::jsonb->'item'->>'id',true);
select pg_temp.assert_true((public.save_checklist_item(current_setting('m44.req')::uuid,null,null,'Bad range','kV',50,40,null,30,true)->>'code')='VALIDATION_ERROR','a low above the high is refused');
select pg_temp.act(pg_temp.u(6));
select pg_temp.assert_true((public.save_checklist_item(current_setting('m44.req')::uuid,null,null,'Other','',null,null,null,30,true)->>'code')='ACCESS_DENIED','another facility''s staff cannot');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where maintenance_requirement_id=current_setting('m44.req')::uuid and action='checklist_item_added'),'the change is logged');

-- 2. The Work Order for the visit shows the checklist; only its Technician (or the facility's managers) records it.
select o.id as occ from public.pm_occurrences o where o.requirement_id=current_setting('m44.req')::uuid order by o.current_due_date limit 1 \gset
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M44 annual transformer service','location','Substation','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m44.w', (:'wo')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set pm_occurrence_id=:'occ'::uuid, status='assigned', assigned_technician_id=pg_temp.u(4), assigned_at=now() where id=current_setting('m44.w')::uuid;
set local session_replication_role = origin;
select pg_temp.assert_true(public.job_checklist_missing(current_setting('m44.w')::uuid)=2,'two items to record');
select pg_temp.act(pg_temp.u(5));
select pg_temp.assert_true((public.record_checklist_item(current_setting('m44.w')::uuid,current_setting('m44.i1')::uuid,true,null,null)->>'code')='ACCESS_DENIED','another Technician does not record it');
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((public.record_checklist_item(current_setting('m44.w')::uuid,current_setting('m44.i2')::uuid,true,null,null)->>'code')='VALIDATION_ERROR','a reading item needs its reading');
select pg_temp.assert_true((public.record_checklist_item(current_setting('m44.w')::uuid,current_setting('m44.i1')::uuid,false,null,'')->>'code')='VALIDATION_ERROR','Not OK needs a note');
select pg_temp.assert_true((public.record_checklist_item(current_setting('m44.w')::uuid,current_setting('m44.i1')::uuid,false,null,'Level below minimum mark')->>'ok')::boolean,'Not OK with a note is recorded');
select pg_temp.assert_true((public.record_checklist_item(current_setting('m44.w')::uuid,current_setting('m44.i1')::uuid,true,null,'Topped up')->>'ok')::boolean,'and corrected later');
select pg_temp.assert_true((select ok and note='Topped up' from public.work_order_checklist_results where work_order_id=current_setting('m44.w')::uuid and item_id=current_setting('m44.i1')::uuid),'the latest result is kept');

-- 3. Completion waits for the whole checklist.
set local session_replication_role = origin;
select pg_temp.assert_true(public.job_checklist_missing(current_setting('m44.w')::uuid)=1,'one item left');
do $$ begin
  begin
    update public.work_orders set status='completed' where id=current_setting('m44.w')::uuid;
    raise exception 'Job checklist regression: completed with an item left';
  exception when others then
    if sqlerrm not like 'CHECKLIST_INCOMPLETE%' then raise; end if;
  end;
end $$;
select pg_temp.act(pg_temp.u(3));
select pg_temp.assert_true((public.record_checklist_item(current_setting('m44.w')::uuid,current_setting('m44.i2')::uuid,true,2.4,null)->>'ok')::boolean,'a Supervisor of the facility may record');
select pg_temp.assert_true(public.job_checklist_missing(current_setting('m44.w')::uuid)=0,'nothing left');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where work_order_id=current_setting('m44.w')::uuid and action='checklist_item_recorded'),'each result is logged');

-- 4. Read access follows the facility.
set local role authenticated;
select pg_temp.act(pg_temp.u(6));
select pg_temp.assert_true(not exists(select 1 from public.maintenance_checklist_items where requirement_id=current_setting('m44.req')::uuid),'another facility does not see the checklist');
select pg_temp.act(pg_temp.u(5));
select pg_temp.assert_true((select count(*) from public.maintenance_checklist_items where requirement_id=current_setting('m44.req')::uuid)=2,'the facility''s Technicians see it');
reset role;

select 'job_checklists tests passed' as result;
rollback;
