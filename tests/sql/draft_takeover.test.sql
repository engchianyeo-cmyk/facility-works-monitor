\set ON_ERROR_STOP on
-- M62 (owner, 13 Dec 2026): the duty Technician may take over a Draft whose Lead is off duty. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Draft takeover regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d620000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 facility manager, 3 supervisor, 4-8 technicians
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m62.'||n||'@example.test',jsonb_build_object('display_name','M62 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6),('technician',7),('technician',8)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M62-F','M62 Facility',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101),pg_temp.u(n),case when n=2 then 'facility_manager' when n=3 then 'supervisor' else 'technician' end,pg_temp.u(1) from generate_series(2,8) n;

-- The Duty roster: now Technicians 4 and 5; the next shift Technicians 6 and 7. Technician 8 is not rostered.
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),current_date,'manual');
select s.shift_date as d1, s.kind as k1 from public.roster_shift_of(pg_temp.u(101), now()) s \gset
select case when :'k1'='day' then :'d1'::date else :'d1'::date + 1 end as d2, case when :'k1'='day' then 'night' else 'day' end as k2 \gset
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by) values
 (pg_temp.u(101),:'d1'::date,:'k1',pg_temp.u(3),array[pg_temp.u(4),pg_temp.u(5)],'M62 test',pg_temp.u(1)),
 (pg_temp.u(101),:'d2'::date,:'k2',pg_temp.u(3),array[pg_temp.u(6),pg_temp.u(7)],'M62 test',pg_temp.u(1));

-- A Draft held by Technician 6 (next shift).
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M62 draft','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m62.w', (:'wo')::jsonb->'work_order'->>'id', true);
reset role;
set local session_replication_role = replica;
update public.work_orders set status='draft', assigned_technician_id=pg_temp.u(6), second_technician_id=pg_temp.u(7), assigned_at=now()-interval '2 days', accepted_at=null, started_at=null where id=current_setting('m62.w')::uuid;
set local session_replication_role = origin;
select pg_temp.assert_true(public.technician_on_duty_now(pg_temp.u(101),pg_temp.u(4)) and not public.technician_on_duty_now(pg_temp.u(101),pg_temp.u(6)),'Technician 4 is on duty now, 6 is not');

-- 1. Someone not on duty cannot take the Draft; the duty Technician can, and it stays a Draft.
select pg_temp.act(pg_temp.u(8));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m62.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','a Technician not on duty cannot take the Draft');
select pg_temp.act(pg_temp.u(4));
select public.accept_work_responsibility(current_setting('m62.w')::uuid) as t \gset
select pg_temp.assert_true((:'t')::jsonb->>'code'='TAKEN_OVER','the duty Technician takes over the Draft: '||:'t');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(4) and status='draft' and accepted_at is null from public.work_orders where id=current_setting('m62.w')::uuid),'he leads it and it stays a Draft');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where work_order_id=current_setting('m62.w')::uuid and action='work_order_taken_over' and note like '%M62%'),'the take-over is logged');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m62.w')::uuid and event_type='work_order_taken_over' and recipient_profile_id=pg_temp.u(6)),'the previous Lead is told');

-- 2. A Draft whose Lead is on duty now is not taken over.
reset role;
set local session_replication_role = replica;
update public.work_orders set assigned_technician_id=pg_temp.u(5) where id=current_setting('m62.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m62.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','a Draft whose Lead is on duty stays with him');

-- 3. A Draft with no Lead cannot be "accepted" this way (a Supervisor assigns it).
reset role;
set local session_replication_role = replica;
update public.work_orders set assigned_technician_id=null where id=current_setting('m62.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m62.w')::uuid)->>'code'='INVALID_TRANSITION','a Draft with no Lead is assigned by a Supervisor');

select 'draft_takeover tests passed' as result;
rollback;
