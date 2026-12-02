\set ON_ERROR_STOP on
-- M36/M42: the Daily round (owner D-67 D-G), a checklist record since M42. Rolls back. Dates use public.pm_business_date() (Singapore).
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Daily round regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d360000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 super-administrator, 2 supervisor F2, 3 technician 2 (F2), 4 technician 1 (F2), 5 technician F1, 6 approver F2
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m36.'||n||'@example.test',jsonb_build_object('display_name','M36 '||role||' '||n)
from (values ('administrator',1),('supervisor',2),('technician',3),('technician',4),('technician',5),('approver',6)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('supervisor',2),('technician',3),('technician',4),('technician',5),('approver',6)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M36-F1','M36 Facility One',true),(pg_temp.u(102),'M36-F2','M36 Facility 2',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
 (pg_temp.u(102),pg_temp.u(2),'supervisor',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(3),'technician',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(4),'technician',pg_temp.u(1)),
 (pg_temp.u(101),pg_temp.u(5),'technician',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(6),'approver',pg_temp.u(1));

-- Setting up: the Approver of the facility may; a Technician may not; Technicians must be staff of the facility.
select pg_temp.act(pg_temp.u(3));
select pg_temp.assert_true((public.save_daily_round_check(null,pg_temp.u(102),'Cold room 1','RU-CR1-A/B',10,true)->>'code')='ACCESS_DENIED','a Technician cannot change the checklist');
select pg_temp.act(pg_temp.u(6));
select public.save_daily_round_check(null,pg_temp.u(102),'Cold room 1','RU-CR1-A/B',10,true) as c1 \gset
select pg_temp.assert_true(((:'c1')::jsonb->>'ok')::boolean,'the Approver adds a check');
select set_config('m36.c1',(:'c1')::jsonb->>'id',true);
select public.save_daily_round_item(null,current_setting('m36.c1')::uuid,'Room temperature on the EMS','°C',10,true,2,8,null) as i1 \gset
select public.save_daily_round_item(null,current_setting('m36.c1')::uuid,'Units running, alarms clear',null,20,true) as i2 \gset
select pg_temp.assert_true((public.save_daily_round_item(null,current_setting('m36.c1')::uuid,'Supply temperature','°C',30,true)->>'code')='RANGE_REQUIRED','M51: a reading without a Normal range is refused');
select set_config('m36.i1',(:'i1')::jsonb->>'id',true), set_config('m36.i2',(:'i2')::jsonb->>'id',true);
select pg_temp.assert_true((public.set_daily_round_settings(pg_temp.u(102),true,pg_temp.u(5),null,'07:00','10:00','Start')->>'code')='INVALID_REFERENCE','a Technician of another facility is refused');
select pg_temp.assert_true((public.set_daily_round_settings(pg_temp.u(102),true,pg_temp.u(3),pg_temp.u(4),'10:00','07:00','Start')->>'code')='VALIDATION_ERROR','due must be after ready');
select pg_temp.assert_true((public.set_daily_round_settings(pg_temp.u(102),true,pg_temp.u(3),pg_temp.u(4),'07:00','10:00','Owner D-67: Technician 2 does it, Technician 1 covers')->>'ok')::boolean,'the round is switched on');

-- The daily run creates one round per day, only where the setting creates Work Orders; none twice.
select pg_temp.act(pg_temp.u(1));
select public.admin_set_pm_mode(pg_temp.u(102),'full_critical','Trial: critical only') as m \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run() as run1 \gset
select pg_temp.assert_true(((:'run1')::jsonb->>'daily_rounds')::int=1,'the daily run creates the round: '||:'run1');
select public.pm_daily_run() as run2 \gset
select pg_temp.assert_true(((:'run2')::jsonb->>'daily_rounds')::int=0,'not twice on the same day');
-- M42: the round is its own record (DR-...), not a Work Order.
select id as rec, number, status, technician_id from public.round_records where facility_id=pg_temp.u(102) and kind='daily' and period_start=public.pm_business_date() \gset
select set_config('m36.rec',:'rec',true);
select pg_temp.assert_true(:'status'='open' and :'technician_id'::uuid=pg_temp.u(3) and :'number' like 'DR-M36-F2-%','an open record, Technician 2 named: '||:'number');
select pg_temp.assert_true(not exists(select 1 from public.work_orders where facility_id=pg_temp.u(102)),'no Work Order is made for the round');

-- Recording: another facility's Technician cannot; Technician 2 can; a reading and a reason for Not OK are required.
select pg_temp.act(pg_temp.u(5));
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i2')::uuid,true,null,null)->>'code')='ACCESS_DENIED','another facility''s Technician cannot record');
select pg_temp.act(pg_temp.u(3));
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'',null)->>'code')='VALIDATION_ERROR','the reading is required');
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'5.1',null)->>'ok')::boolean,'Technician 2 records a reading');
-- M38: a normal range (2–8 °C) helps the Technician decide; outside it, OK needs a reason; the range is kept with the result.
select pg_temp.act(pg_temp.u(6));
select pg_temp.assert_true((public.save_daily_round_item(current_setting('m36.i1')::uuid,null,'Room temperature on the EMS','°C',10,true,8,2,null)->>'code')='VALIDATION_ERROR','low above high is refused');
select pg_temp.assert_true((public.save_daily_round_item(current_setting('m36.i1')::uuid,null,'Room temperature on the EMS','°C',10,true,2,8,'Product cold room')->>'ok')::boolean,'the Approver sets the normal range');
select pg_temp.assert_true((public.save_daily_round_item(current_setting('m36.i2')::uuid,null,'Units running, alarms clear',null,20,true,1,2,'x y')->>'ok')::boolean,'a tick-only item saves');
select pg_temp.assert_true((select reading_min is null and reading_max is null and reading_guide='x y' from public.daily_round_items where id=current_setting('m36.i2')::uuid),'a tick-only item keeps no range but may have a guide');
select pg_temp.assert_true(public.daily_round_range_text(2,8,'°C')='2 – 8 °C' and public.daily_round_range_text(null,500,'ppb')='at most 500 ppb' and public.daily_round_number('−20')=-20 and public.daily_round_number('7,5')=7.5 and public.daily_round_number('abc') is null,'range text and number reading');
select pg_temp.act(pg_temp.u(3));
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'cold',null)->>'code')='VALIDATION_ERROR','a ranged reading must be a number');
select public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'9.5',null) as oor \gset
select pg_temp.assert_true((:'oor')::jsonb->>'code'='OUT_OF_RANGE' and (:'oor')::jsonb->>'message' like '%2 – 8 °C%','OK outside the range needs a reason: '||:'oor');
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'9.5','Door open for loading; back to 6 °C in 10 min')->>'ok')::boolean,'OK outside the range with a reason');
select pg_temp.assert_true((select out_of_range and reading_min=2 and reading_max=8 from public.daily_round_results where record_id=current_setting('m36.rec')::uuid and item_id=current_setting('m36.i1')::uuid),'the result keeps the range and the out-of-range flag');
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'5.1',null)->>'ok')::boolean,'within the range, OK needs no reason');
select pg_temp.assert_true((select not out_of_range from public.daily_round_results where record_id=current_setting('m36.rec')::uuid and item_id=current_setting('m36.i1')::uuid),'and is not flagged');
select pg_temp.assert_true((public.complete_round_record(current_setting('m36.rec')::uuid,null)->>'code')='INCOMPLETE','it cannot complete with items missing');
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i2')::uuid,false,null,'')->>'code')='VALIDATION_ERROR','Not OK needs a reason');
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i2')::uuid,false,null,'Unit B high-pressure alarm')->>'ok')::boolean,'another Technician of the facility can record too');
-- Report the fault from inside the round: a Draft Work Order, linked both ways; only for a Not OK item; once.
select pg_temp.assert_true((public.report_round_fault(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,null,'Cold room fine','x','medium')->>'code')='VALIDATION_ERROR','an OK item is not reported');
select public.report_round_fault(current_setting('m36.rec')::uuid,current_setting('m36.i2')::uuid,null,'Cold room 1 unit B high-pressure alarm','Found on the Daily round','high') as f \gset
select pg_temp.assert_true(((:'f')::jsonb->>'ok')::boolean,'the fault is reported: '||:'f');
select set_config('m36.f',(:'f')::jsonb->>'work_order_id',true);
select pg_temp.assert_true((select status='draft' and priority='high' and source='inspection' and raised_from_round_id=current_setting('m36.rec')::uuid and facility_id=pg_temp.u(102) and assigned_technician_id=pg_temp.u(4)
  from public.work_orders where id=current_setting('m36.f')::uuid),'a Draft Work Order of the facility, raised by the Technician, linked to the round');
select pg_temp.assert_true((select fault_work_order_id=current_setting('m36.f')::uuid from public.daily_round_results where record_id=current_setting('m36.rec')::uuid and item_id=current_setting('m36.i2')::uuid),'the round names the Work Order');
select pg_temp.assert_true((public.report_round_fault(current_setting('m36.rec')::uuid,current_setting('m36.i2')::uuid,null,'Again','x','high')->>'code')='NO_CHANGE','reported once');
select public.complete_round_record(current_setting('m36.rec')::uuid,'Unit B alarm reported') as done \gset
select pg_temp.assert_true(((:'done')::jsonb->>'ok')::boolean and ((:'done')::jsonb->>'faults')::int=1,'completed, one fault counted');
select pg_temp.assert_true((select status='completed' and completed_by=pg_temp.u(4) from public.round_records where id=current_setting('m36.rec')::uuid),'the record is kept as completed');
select pg_temp.assert_true((public.record_round_item(current_setting('m36.rec')::uuid,current_setting('m36.i1')::uuid,true,'6',null)->>'code')='ROUND_CLOSED','a completed round cannot change');

-- Reading: staff of the facility see the checklist and results; another facility does not.
set local role authenticated;
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((select count(*) from public.daily_round_items)=2,'facility staff read the checklist');
select pg_temp.act(pg_temp.u(5));
select pg_temp.assert_true((select count(*) from public.daily_round_checks)=0,'another facility does not');
reset role;

-- M37: on Plan only the daily run still creates the round; Off stops it.
select pg_temp.act(pg_temp.u(1));
select public.admin_set_pm_mode(pg_temp.u(102),'plan_only','Back to plan only') as m2 \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run(public.pm_business_date()+1) as run3 \gset
select pg_temp.assert_true(((:'run3')::jsonb->>'daily_rounds')::int=1,'plan only: the daily run still creates the round');
select pg_temp.act(pg_temp.u(1));
select public.admin_set_pm_mode(pg_temp.u(102),'off','Pause everything') as m3 \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run(public.pm_business_date()-1) as run4 \gset
select pg_temp.assert_true(((:'run4')::jsonb->>'daily_rounds')::int=0,'off: no round');

select 'daily_round tests passed' as result;
rollback;
