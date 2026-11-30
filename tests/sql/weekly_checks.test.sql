\set ON_ERROR_STOP on
-- M42 (owner, 30 Nov 2026): weekly tasks are a weekly checklist record, not Work Orders; a fault is reported from it. Rolls back.
-- Dates use public.pm_business_date() (Singapore).
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Weekly check regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d420000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 super-administrator, 2 supervisor F2, 3 technician F2, 4 technician F1
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m42.'||n||'@example.test',jsonb_build_object('display_name','M42 '||role||' '||n)
from (values ('administrator',1),('supervisor',2),('technician',3),('technician',4)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('supervisor',2),('technician',3),('technician',4)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M42-F1','M42 Facility One',true),(pg_temp.u(102),'M42-F2','M42 Facility 2',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
 (pg_temp.u(102),pg_temp.u(2),'supervisor',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(3),'technician',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(4),'technician',pg_temp.u(1));
insert into public.assets(id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,facility_id,created_by,updated_by) values
 (pg_temp.u(201),'M42-FP-01','M42 sprinkler pump','Pump','critical','active','M42 Facility 2','Fire pump room',pg_temp.u(102),pg_temp.u(1),pg_temp.u(1)),
 (pg_temp.u(202),'M42-EW-01','M42 eyewash','Safety','high','active','M42 Facility 2','Lab corridor',pg_temp.u(102),pg_temp.u(1),pg_temp.u(1));

-- Two weekly tasks due today (moved to a weekday if today is a weekend) and a monthly one.
select pg_temp.act(pg_temp.u(1));
select public.create_pm_requirement(jsonb_build_object('asset_id',pg_temp.u(201),'title','Run pump 30 min','scope','Pressure, packing, alarms','maintenance_type','inspection','interval_value',1,'interval_unit','week','first_due_date',public.pm_business_date()::text)) as w1 \gset
select public.create_pm_requirement(jsonb_build_object('asset_id',pg_temp.u(202),'title','Flush eyewash 3 min','scope','Water clear, area unobstructed','maintenance_type','inspection','interval_value',1,'interval_unit','week','first_due_date',public.pm_business_date()::text)) as w2 \gset
select public.activate_pm_requirement(((:'w1')::jsonb->'requirement'->>'id')::uuid) as a1 \gset
select public.activate_pm_requirement(((:'w2')::jsonb->'requirement'->>'id')::uuid) as a2 \gset
select public.admin_set_pm_mode(pg_temp.u(102),'full','M42 test: full, yet weekly tasks are checklists') as m \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run() as run \gset
-- The weekend move may shift a task out of this week; bring both back to today for the test.
update public.pm_occurrences set current_due_date=public.pm_business_date() where asset_id in (pg_temp.u(201),pg_temp.u(202)) and original_due_date=public.pm_business_date();
select public.pm_daily_run() as run2 \gset
select pg_temp.assert_true(not exists(select 1 from public.work_orders w join public.pm_occurrences o on o.id=w.pm_occurrence_id where o.asset_id in (pg_temp.u(201),pg_temp.u(202))),'no Work Order for a weekly task, even on Full: '||:'run2');
select id as rec, number from public.round_records where facility_id=pg_temp.u(102) and kind='weekly' \gset
select set_config('m42.rec',:'rec',true);
select pg_temp.assert_true(:'number' like 'WC-M42-F2-%-W%','one weekly check record: '||:'number');
select pg_temp.assert_true(not exists(select 1 from public.round_records where facility_id=pg_temp.u(101)),'a facility without weekly tasks gets none');
select o.id as o1 from public.pm_occurrences o where o.asset_id=pg_temp.u(201) and o.current_due_date=public.pm_business_date() \gset
select o.id as o2 from public.pm_occurrences o where o.asset_id=pg_temp.u(202) and o.current_due_date=public.pm_business_date() \gset
select set_config('m42.o1',:'o1',true), set_config('m42.o2',:'o2',true);

-- Recording: another facility's Technician cannot; this facility's Technician can; Not OK needs a reason.
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((public.record_weekly_check(current_setting('m42.rec')::uuid,current_setting('m42.o1')::uuid,true,null)->>'code')='ACCESS_DENIED','another facility''s Technician cannot record');
select pg_temp.act(pg_temp.u(3));
select pg_temp.assert_true((public.record_weekly_check(current_setting('m42.rec')::uuid,current_setting('m42.o1')::uuid,true,null)->>'ok')::boolean,'the pump run is OK');
select pg_temp.assert_true((select generation_status='checked' and check_record_id=current_setting('m42.rec')::uuid from public.pm_occurrences where id=current_setting('m42.o1')::uuid),'the task counts as done');
select pg_temp.assert_true((select compliance_state from public.pm_occurrence_compliance where id=current_setting('m42.o1')::uuid)='completed_on_time','compliance: completed on time');
select pg_temp.assert_true((public.complete_round_record(current_setting('m42.rec')::uuid,null)->>'code')='INCOMPLETE','not complete with a task left');
select pg_temp.assert_true((public.record_weekly_check(current_setting('m42.rec')::uuid,current_setting('m42.o2')::uuid,false,'')->>'code')='VALIDATION_ERROR','Not OK needs a reason');
select pg_temp.assert_true((public.record_weekly_check(current_setting('m42.rec')::uuid,current_setting('m42.o2')::uuid,false,'Water brown after 3 min')->>'ok')::boolean,'the eyewash is Not OK');
select public.report_round_fault(current_setting('m42.rec')::uuid,null,current_setting('m42.o2')::uuid,'EW-01 eyewash water brown','Found on the weekly check','high') as f \gset
select pg_temp.assert_true(((:'f')::jsonb->>'ok')::boolean,'the fault is reported: '||:'f');
select pg_temp.assert_true((select status='draft' and asset_id=pg_temp.u(202) and location='Lab corridor' and raised_from_round_id=current_setting('m42.rec')::uuid from public.work_orders where id=((:'f')::jsonb->>'work_order_id')::uuid),'a Draft fault Work Order for the eyewash, linked to the check');
select pg_temp.assert_true((public.report_round_fault(current_setting('m42.rec')::uuid,null,current_setting('m42.o1')::uuid,'Pump','x','low')->>'code')='VALIDATION_ERROR','an OK task is not reported');
select public.complete_round_record(current_setting('m42.rec')::uuid,'One fault reported') as done \gset
select pg_temp.assert_true(((:'done')::jsonb->>'faults')::int=1,'completed with one fault');
select pg_temp.assert_true((public.record_weekly_check(current_setting('m42.rec')::uuid,current_setting('m42.o1')::uuid,false,'late change')->>'code')='ROUND_CLOSED','a completed check is kept as it is');

-- Reading: the facility's staff see the record and results; another facility's Technician does not.
set local role authenticated;
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((select count(*) from public.weekly_check_results)=2 and (select count(*) from public.round_records)=1,'the Supervisor reads the weekly check');
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((select count(*) from public.round_records)=0 and (select count(*) from public.weekly_check_results)=0,'another facility does not');
select pg_temp.assert_true(not exists(select 1 from public.round_weekly_occurrences(pg_temp.u(102), public.pm_business_date())),'nor its weekly tasks');
reset role;
select 'weekly_checks tests passed' as result;
rollback;
