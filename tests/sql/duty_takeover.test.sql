\set ON_ERROR_STOP on
-- M52 (owner, 3 Dec 2026): jobs not yet started reach the duty Technician. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Duty takeover regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d520000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 facility manager, 3 supervisor, 4-8 technicians
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m52.'||n||'@example.test',jsonb_build_object('display_name','M52 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M52-F','M52 Facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101),pg_temp.u(n),case when n=2 then 'facility_manager' when n=3 then 'supervisor' else 'technician' end,pg_temp.u(1) from generate_series(2,8) n;

-- The Duty roster: now Technicians 4 and 5; the next shift Technicians 6 and 7. Technician 8 is not rostered.
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),current_date,'manual');
select s.shift_date as d1, s.kind as k1 from public.roster_shift_of(pg_temp.u(101), now()) s \gset
select case when :'k1'='day' then :'d1'::date else :'d1'::date + 1 end as d2, case when :'k1'='day' then 'night' else 'day' end as k2 \gset
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by) values
 (pg_temp.u(101),:'d1'::date,:'k1',pg_temp.u(3),array[pg_temp.u(4),pg_temp.u(5)],'M52 test',pg_temp.u(1)),
 (pg_temp.u(101),:'d2'::date,:'k2',pg_temp.u(3),array[pg_temp.u(6),pg_temp.u(7)],'M52 test',pg_temp.u(1));

-- A job not yet started, held by Technician 6 (next shift), assigned two days ago.
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M52 job','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m52.w', (:'wo')::jsonb->'work_order'->>'id', true);
reset role;
set local session_replication_role = replica;
update public.work_orders set status='assigned', assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(7), assigned_at=now()-interval '2 days', accepted_at=null, started_at=null where id=current_setting('m52.w')::uuid;
set local session_replication_role = origin;
select pg_temp.assert_true(public.technician_on_duty_now(pg_temp.u(101),pg_temp.u(4)) and not public.technician_on_duty_now(pg_temp.u(101),pg_temp.u(6)),'Technician 4 is on duty now, 6 is not');

-- 1. Someone not on duty cannot take it; the duty Technician can, and his shift partner becomes the Checking Technician.
select pg_temp.act(pg_temp.u(8));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m52.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','a Technician not on duty cannot take it');
select pg_temp.act(pg_temp.u(4));
select public.accept_work_responsibility(current_setting('m52.w')::uuid) as t \gset
select pg_temp.assert_true((:'t')::jsonb->>'code'='TAKEN_OVER','the duty Technician takes over a job not yet started: '||:'t');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(4) and second_technician_id=pg_temp.u(5) from public.work_orders where id=current_setting('m52.w')::uuid),'he leads it and his partner checks it');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m52.w')::uuid and event_type='work_order_taken_over' and recipient_profile_id=pg_temp.u(6)),'the previous holder is told');

-- 2. M63 (owner, 19 Dec 2026): a job already started, whose Lead is not on duty now, is taken over by the duty
--    Technician too; it stays in progress, the take-over is logged with M63 and the previous Lead is told.
--    A started job whose Lead IS on duty stays with him, and a Technician not on duty cannot take it.
reset role;
set local session_replication_role = replica;
update public.work_orders set status='in_progress', assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(7), started_at=now()-interval '1 hour' where id=current_setting('m52.w')::uuid;
-- The test runs in one transaction and a person gets one notice of each kind per transaction, so clear case 1's notice.
delete from public.notification_outbox where work_order_id=current_setting('m52.w')::uuid and event_type='work_order_taken_over';
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(8));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m52.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','a Technician not on duty cannot take a started job');
select pg_temp.act(pg_temp.u(4));
select public.accept_work_responsibility(current_setting('m52.w')::uuid) as ts \gset
select pg_temp.assert_true((:'ts')::jsonb->>'code'='TAKEN_OVER','the duty Technician takes over a started job whose Lead is off duty: '||:'ts');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(4) and status='in_progress' and started_at is not null and second_technician_id is distinct from pg_temp.u(4) from public.work_orders where id=current_setting('m52.w')::uuid),'he leads it, it stays in progress, and he is not also its Checking Technician');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where work_order_id=current_setting('m52.w')::uuid and action='work_order_taken_over' and note like '%M63%'),'the take-over of a started job is logged');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m52.w')::uuid and event_type='work_order_taken_over' and recipient_profile_id=pg_temp.u(6)),'the previous Lead is told of the take-over of the started job');
reset role;
set local session_replication_role = replica;
update public.work_orders set assigned_technician_id=pg_temp.u(5), second_technician_id=pg_temp.u(7) where id=current_setting('m52.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m52.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','a started job whose Lead is on duty stays with him');
-- The duty Technician who is the job's Checking Technician may take it over; he is then no longer its Checking Technician.
reset role;
set local session_replication_role = replica;
update public.work_orders set assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(5) where id=current_setting('m52.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(5));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m52.w')::uuid)->>'code'='TAKEN_OVER','the Checking Technician on duty may take over a started job');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(5) and second_technician_id is distinct from pg_temp.u(5) from public.work_orders where id=current_setting('m52.w')::uuid),'Lead and Checking Technician are never the same person');

-- 3. At the shift change a job not yet started moves to the incoming duty Technician.
reset role;
set local session_replication_role = replica;
update public.work_orders set status='assigned', assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(7), started_at=null, assigned_at=now()-interval '2 days' where id=current_setting('m52.w')::uuid;
delete from public.work_order_handovers where work_order_id=current_setting('m52.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(4));
select public.roster_auto_handover(pg_temp.u(101)) as h \gset
select pg_temp.assert_true(((:'h')::jsonb->>'handed_over')::int>=1,'handed over: '||:'h');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(4) and second_technician_id=pg_temp.u(5) from public.work_orders where id=current_setting('m52.w')::uuid),'the incoming duty Technician leads it, his partner checks it');
select pg_temp.assert_true(exists(select 1 from public.work_order_handovers where work_order_id=current_setting('m52.w')::uuid and note like 'Not started yet.%'),'the handover says it had not started');

-- 4. A job with a Lead but no Checking Technician gets one when it is next updated.
reset role;
set local session_replication_role = replica;
update public.work_orders set status='approved', assigned_technician_id=pg_temp.u(4), second_technician_id=null where id=current_setting('m52.w')::uuid;
set local session_replication_role = origin;
update public.work_orders set status='assigned' where id=current_setting('m52.w')::uuid;
select pg_temp.assert_true((select second_technician_id=pg_temp.u(5) from public.work_orders where id=current_setting('m52.w')::uuid),'the missing Checking Technician is filled in');

select 'duty_takeover tests passed' as result;
rollback;
