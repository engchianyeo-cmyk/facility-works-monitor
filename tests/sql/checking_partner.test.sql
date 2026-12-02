\set ON_ERROR_STOP on
-- M49 (owner, 2 Dec 2026): the Checking Technician follows the Lead Technician's partner on the Duty roster. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Checking partner regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d490000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 facility manager, 3 supervisor, 4-8 technicians
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m49.'||n||'@example.test',jsonb_build_object('display_name','M49 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M49-F','M49 Facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101),pg_temp.u(n),case when n=2 then 'facility_manager' when n=3 then 'supervisor' else 'technician' end,pg_temp.u(1) from generate_series(2,8) n;

-- The Duty roster: now Technicians 4 and 5; the next shift Technicians 6 and 7. Technician 8 is not rostered.
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),current_date,'manual');
select s.shift_date as d1, s.kind as k1 from public.roster_shift_of(pg_temp.u(101), now()) s \gset
select case when :'k1'='day' then :'d1'::date else :'d1'::date + 1 end as d2, case when :'k1'='day' then 'night' else 'day' end as k2 \gset
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by) values
 (pg_temp.u(101),:'d1'::date,:'k1',pg_temp.u(3),array[pg_temp.u(4),pg_temp.u(5)],'M49 test',pg_temp.u(1)),
 (pg_temp.u(101),:'d2'::date,:'k2',pg_temp.u(3),array[pg_temp.u(6),pg_temp.u(7)],'M49 test',pg_temp.u(1));

-- 1. A Technician raises a job: he is the Lead Technician and his shift partner is named Checking Technician; both told.
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M49 job','location','Plant room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m49.w', (:'wo')::jsonb->'work_order'->>'id', true);
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(4) and second_technician_id=pg_temp.u(5) from public.work_orders where id=current_setting('m49.w')::uuid),'the shift partner is the Checking Technician: '||:'wo');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m49.w')::uuid and event_type='work_order_second_technician_named' and recipient_profile_id=pg_temp.u(5)),'the Checking Technician is told');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m49.w')::uuid and event_type='work_order_checking_technician_for_you' and recipient_profile_id=pg_temp.u(4)),'the Lead Technician is told');
select pg_temp.assert_true(exists(select 1 from public.work_order_copied_parties where work_order_id=current_setting('m49.w')::uuid and profile_id=pg_temp.u(5)),'the Checking Technician is copied');

-- 2. Handed over to the next shift: the incoming Lead Technician's partner becomes the Checking Technician.
reset role;
update public.work_orders set assigned_technician_id=pg_temp.u(6) where id=current_setting('m49.w')::uuid;
select pg_temp.assert_true((select second_technician_id=pg_temp.u(7) from public.work_orders where id=current_setting('m49.w')::uuid),'the next shift''s partner checks the job');
select pg_temp.assert_true(not exists(select 1 from public.work_order_copied_parties where work_order_id=current_setting('m49.w')::uuid and profile_id=pg_temp.u(5)),'the previous Checking Technician is no longer copied');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where work_order_id=current_setting('m49.w')::uuid and action='work_order_second_technician_set' and note like '%"automatic": true%'),'the change is logged');

-- 3. A Lead Technician who is not rostered: the named Checking Technician stays.
update public.work_orders set assigned_technician_id=pg_temp.u(8) where id=current_setting('m49.w')::uuid;
select pg_temp.assert_true((select second_technician_id=pg_temp.u(7) from public.work_orders where id=current_setting('m49.w')::uuid),'no roster partner: the named Checking Technician stays');

-- 4. The Checking Technician becomes the Lead Technician: his own partner checks instead (never himself).
update public.work_orders set assigned_technician_id=pg_temp.u(7) where id=current_setting('m49.w')::uuid;
select pg_temp.assert_true((select second_technician_id=pg_temp.u(6) from public.work_orders where id=current_setting('m49.w')::uuid),'the Lead Technician never checks his own job');

-- 5. The person who raised the job is never its Checking Technician.
select pg_temp.assert_true(public.checking_partner(pg_temp.u(101),pg_temp.u(5),array[pg_temp.u(4)]) is null,'the raiser is skipped');

select 'checking_partner tests passed' as result;
rollback;
