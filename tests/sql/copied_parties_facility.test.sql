\set ON_ERROR_STOP on
-- M55 (owner, 4 Dec 2026): copied parties - only added people checked, facility staff only, automatic ones kept. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Copied parties regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d550000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 facility manager, 3 supervisor, 4-8 technicians
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m55.'||n||'@example.test',jsonb_build_object('display_name','M55 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M55-F','M55 Facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101),pg_temp.u(n),case when n=2 then 'facility_manager' when n=3 then 'supervisor' else 'technician' end,pg_temp.u(1) from generate_series(2,8) n;

-- The Duty roster: now Technicians 4 and 5; the next shift Technicians 6 and 7. Technician 8 is not rostered.
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),current_date,'manual');
select s.shift_date as d1, s.kind as k1 from public.roster_shift_of(pg_temp.u(101), now()) s \gset
select case when :'k1'='day' then :'d1'::date else :'d1'::date + 1 end as d2, case when :'k1'='day' then 'night' else 'day' end as k2 \gset
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by) values
 (pg_temp.u(101),:'d1'::date,:'k1',pg_temp.u(3),array[pg_temp.u(4),pg_temp.u(5)],'M55 test',pg_temp.u(1)),
 (pg_temp.u(101),:'d2'::date,:'k2',pg_temp.u(3),array[pg_temp.u(6),pg_temp.u(7)],'M55 test',pg_temp.u(1));

-- A job not yet started, held by Technician 6 (next shift), assigned two days ago.
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M55 job','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m55.w', (:'wo')::jsonb->'work_order'->>'id', true);
-- Technician 9 is on another facility; 10 is Finance; Technicians 7 and 8 have not signed in yet.
insert into auth.users(id,email,raw_user_meta_data) values (pg_temp.u(9),'m55.9@example.test','{"display_name":"M55 other facility"}'),(pg_temp.u(10),'m55.10@example.test','{"display_name":"M55 finance"}');
reset role;
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles set role='technician',is_active=true,password_change_required=false where id=pg_temp.u(9);
update public.profiles set role='finance',is_active=true,password_change_required=false where id=pg_temp.u(10);
update public.profiles set password_change_required=true where id in (pg_temp.u(7),pg_temp.u(8));
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(102),'M55-G','M55 Other facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values (pg_temp.u(102),pg_temp.u(9),'technician',pg_temp.u(1));
set local session_replication_role = replica;
update public.work_orders set status='assigned', assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(7) where id=current_setting('m55.w')::uuid;
insert into public.work_order_copied_parties(work_order_id,profile_id,added_by) values (current_setting('m55.w')::uuid,pg_temp.u(7),pg_temp.u(1)),(current_setting('m55.w')::uuid,pg_temp.u(10),pg_temp.u(1));
set local session_replication_role = origin;

select pg_temp.act(pg_temp.u(3));
-- 1. The Checking Technician (not signed in yet, already copied) no longer blocks a save.
select public.set_work_order_copied_parties(current_setting('m55.w')::uuid, array[pg_temp.u(7),pg_temp.u(5)]) as s1 \gset
select pg_temp.assert_true((:'s1')::jsonb->>'ok'='true','already-copied person who has not signed in is kept: '||:'s1');
-- 2. Someone from another facility is refused, by name.
select public.set_work_order_copied_parties(current_setting('m55.w')::uuid, array[pg_temp.u(5),pg_temp.u(9)]) as s2 \gset
select pg_temp.assert_true((:'s2')::jsonb->>'code'='VALIDATION_ERROR' and (:'s2')::jsonb->>'message' like '%not on the staff of this Work Order%','other facility refused: '||:'s2');
-- 3. Adding someone who has not signed in is refused, by name.
select public.set_work_order_copied_parties(current_setting('m55.w')::uuid, array[pg_temp.u(5),pg_temp.u(8)]) as s3 \gset
select pg_temp.assert_true((:'s3')::jsonb->>'code'='INACTIVE_REFERENCE' and (:'s3')::jsonb->>'message' like '%has not signed in%','not-signed-in new person refused: '||:'s3');
-- 4. A save without them keeps the automatic ones: Checking Technician and Finance.
select public.set_work_order_copied_parties(current_setting('m55.w')::uuid, array[pg_temp.u(5)]) as s4 \gset
reset role;
select pg_temp.assert_true((select count(*) from public.work_order_copied_parties where work_order_id=current_setting('m55.w')::uuid and profile_id in (pg_temp.u(7),pg_temp.u(10),pg_temp.u(5)))=3,'Checking Technician and Finance kept, Technician 5 added');
select 'copied_parties_facility tests passed' as result;
rollback;
