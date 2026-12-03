\set ON_ERROR_STOP on
-- M54 (UAT 3 Dec 2026): a duplicate does not copy the internal notes. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Duplicate notes regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d540000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 facility manager, 3 supervisor, 4-8 technicians
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m54.'||n||'@example.test',jsonb_build_object('display_name','M54 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M54-F','M54 Facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101),pg_temp.u(n),case when n=2 then 'facility_manager' when n=3 then 'supervisor' else 'technician' end,pg_temp.u(1) from generate_series(2,8) n;

-- The Duty roster: now Technicians 4 and 5; the next shift Technicians 6 and 7. Technician 8 is not rostered.
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),current_date,'manual');
select s.shift_date as d1, s.kind as k1 from public.roster_shift_of(pg_temp.u(101), now()) s \gset
select case when :'k1'='day' then :'d1'::date else :'d1'::date + 1 end as d2, case when :'k1'='day' then 'night' else 'day' end as k2 \gset
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by) values
 (pg_temp.u(101),:'d1'::date,:'k1',pg_temp.u(3),array[pg_temp.u(4),pg_temp.u(5)],'M54 test',pg_temp.u(1)),
 (pg_temp.u(101),:'d2'::date,:'k2',pg_temp.u(3),array[pg_temp.u(6),pg_temp.u(7)],'M54 test',pg_temp.u(1));

-- A job not yet started, held by Technician 6 (next shift), assigned two days ago.
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M54 job','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m54.w', (:'wo')::jsonb->'work_order'->>'id', true);
reset role;
set local session_replication_role = replica;
update public.work_orders set status='cancelled', internal_notes='Conducted tests; the pump now runs successfully.', recommended_action='Keep under close monitoring'
where id=current_setting('m54.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(4));
select public.duplicate_work_order(current_setting('m54.w')::uuid) as d \gset
reset role;
select pg_temp.assert_true((:'d')::jsonb->>'ok'='true','duplicated: '||:'d');
select pg_temp.assert_true((select internal_notes is null and title='M54 job' and recommended_action='Keep under close monitoring' and duplicated_from_id=current_setting('m54.w')::uuid
  from public.work_orders where id=((:'d')::jsonb#>>'{work_order,id}')::uuid),'the copy has the job but not the old internal notes');
select 'duplicate_without_notes tests passed' as result;
rollback;
