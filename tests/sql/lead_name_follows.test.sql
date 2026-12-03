\set ON_ERROR_STOP on
-- M53 (UAT 3 Dec 2026): the Lead Technician's name follows the Technician on a handover. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Lead name regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d530000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 facility manager, 3 supervisor, 4-8 technicians
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m53.'||n||'@example.test',jsonb_build_object('display_name','M53 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M53-F','M53 Facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101),pg_temp.u(n),case when n=2 then 'facility_manager' when n=3 then 'supervisor' else 'technician' end,pg_temp.u(1) from generate_series(2,8) n;

-- The Duty roster: now Technicians 4 and 5; the next shift Technicians 6 and 7. Technician 8 is not rostered.
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),current_date,'manual');
select s.shift_date as d1, s.kind as k1 from public.roster_shift_of(pg_temp.u(101), now()) s \gset
select case when :'k1'='day' then :'d1'::date else :'d1'::date + 1 end as d2, case when :'k1'='day' then 'night' else 'day' end as k2 \gset
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by) values
 (pg_temp.u(101),:'d1'::date,:'k1',pg_temp.u(3),array[pg_temp.u(4),pg_temp.u(5)],'M53 test',pg_temp.u(1)),
 (pg_temp.u(101),:'d2'::date,:'k2',pg_temp.u(3),array[pg_temp.u(6),pg_temp.u(7)],'M53 test',pg_temp.u(1));

-- A job not yet started, held by Technician 6 (next shift), assigned two days ago.
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M53 job','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m53.w', (:'wo')::jsonb->'work_order'->>'id', true);
reset role;
set local session_replication_role = replica;
update public.work_orders set status='assigned', assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(7), assigned_at=now()-interval '2 days', accepted_at=null, started_at=null where id=current_setting('m53.w')::uuid;
set local session_replication_role = origin;
select pg_temp.assert_true(public.technician_on_duty_now(pg_temp.u(101),pg_temp.u(4)) and not public.technician_on_duty_now(pg_temp.u(101),pg_temp.u(6)),'Technician 4 is on duty now, 6 is not');

-- 1. The automatic handover moves the job to the duty Technician; the stored name follows (it named Technician 6 before).
reset role;
set local session_replication_role = replica;
update public.work_orders set assigned_to='Old name (Technician 6)' where id=current_setting('m53.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(4));
select public.roster_auto_handover(pg_temp.u(101)) as h \gset
reset role;
select pg_temp.assert_true((select o.assigned_technician_id=pg_temp.u(4) and o.assigned_to=p.display_name from public.work_orders o join public.profiles p on p.id=o.assigned_technician_id where o.id=current_setting('m53.w')::uuid),'the name follows the handover: '||(select assigned_to from public.work_orders where id=current_setting('m53.w')::uuid));

-- 2. A statement that sets the name itself keeps it.
update public.work_orders set assigned_technician_id=pg_temp.u(5), assigned_to='Named by hand' where id=current_setting('m53.w')::uuid;
select pg_temp.assert_true((select assigned_to='Named by hand' from public.work_orders where id=current_setting('m53.w')::uuid),'an explicit name is kept');

-- 3. A change of anything else leaves the name alone.
update public.work_orders set title='M53 job, retitled' where id=current_setting('m53.w')::uuid;
select pg_temp.assert_true((select assigned_to='Named by hand' from public.work_orders where id=current_setting('m53.w')::uuid),'other changes leave the name');

select 'lead_name_follows tests passed' as result;
rollback;
