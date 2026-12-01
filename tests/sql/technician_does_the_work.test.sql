\set ON_ERROR_STOP on
-- M48 (owner, 1 Dec 2026): the right Technician can always do the work; planned maintenance jobs arrive with a Technician. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Technician does the work regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d480000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 super-administrator, 2 facility manager, 3 supervisor, 4 technician, 5 duty technician, 6 technician of another facility
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m48.'||n||'@example.test',jsonb_build_object('display_name','M48 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5),('technician',6)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M48-F','M48 Facility',true),(pg_temp.u(102),'M48-G','M48 Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
 (pg_temp.u(101),pg_temp.u(2),'facility_manager',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(3),'supervisor',pg_temp.u(1)),
 (pg_temp.u(101),pg_temp.u(4),'technician',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(5),'technician',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(6),'technician',pg_temp.u(1));
insert into public.assets(id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,facility_id,created_by,updated_by) values
 (pg_temp.u(201),'M48-TX-01','M48 transformer','Transformer','critical','active','M48 Facility','Substation',pg_temp.u(101),pg_temp.u(1),pg_temp.u(1));

-- 1. A job the Facility Manager accepted: a Technician of the facility takes it over and does the work.
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M48 job held by the Facility Manager','location','Substation','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m48.w', (:'wo')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set status='in_progress', assigned_technician_id=pg_temp.u(2), assigned_to='M48 facility_manager 2',
  assigned_at=now(), accepted_at=now(), started_at=now() where id=current_setting('m48.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(6));
select pg_temp.assert_true(not (public.accept_work_responsibility(current_setting('m48.w')::uuid)->>'ok')::boolean,'a Technician of another facility cannot take it');
select pg_temp.act(pg_temp.u(5));
select public.accept_work_responsibility(current_setting('m48.w')::uuid) as t \gset
select pg_temp.assert_true(((:'t')::jsonb->>'ok')::boolean and (:'t')::jsonb->>'code'='TAKEN_OVER','the facility''s Technician takes it over: '||:'t');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(5) and status='in_progress' and accepted_at is not null from public.work_orders where id=current_setting('m48.w')::uuid),'he is now the Lead Technician, work still in progress');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where work_order_id=current_setting('m48.w')::uuid and action='work_order_taken_over' and user_id=pg_temp.u(5)),'the take-over is logged');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m48.w')::uuid and event_type='work_order_taken_over' and recipient_profile_id=pg_temp.u(2)),'the Facility Manager is told');
-- A job held by a Technician is not taken by another Technician, nor taken back by the Facility Manager.
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m48.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','another Technician cannot take a Technician''s job');
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m48.w')::uuid)->>'code'='ASSIGNMENT_CONFLICT','the Facility Manager cannot take it back');
-- The Facility Manager may still accept an unassigned job himself (and a Technician can then take it over).
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','M48 unassigned job','location','Substation','facility_id',pg_temp.u(101),'priority','high')) as wo2 \gset
select set_config('m48.w2', (:'wo2')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set status='approved', assigned_technician_id=null, assigned_to=null, accepted_at=null where id=current_setting('m48.w2')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((public.accept_work_responsibility(current_setting('m48.w2')::uuid)->>'ok')::boolean,'the Facility Manager may still do a job himself');
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true(public.accept_work_responsibility(current_setting('m48.w2')::uuid)->>'code'='TAKEN_OVER','and a Technician can still take it over');

-- 2. A planned maintenance Work Order with no named Technician goes to the Technician rostered for its day.
select pg_temp.act(pg_temp.u(1));
select public.create_pm_requirement(jsonb_build_object('asset_id',pg_temp.u(201),'title','Annual service','scope','Annual service','maintenance_type','preventive','interval_value',1,'interval_unit','year','first_due_date',(public.pm_business_date()+10)::text)) as req \gset
select set_config('m48.req', (:'req')::jsonb->'requirement'->>'id', true);
select public.activate_pm_requirement(current_setting('m48.req')::uuid) as act \gset
select public.admin_set_pm_mode(pg_temp.u(101),'plan_only','M48 test: the Work Order is made by the test') as m \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run() as run \gset
select o.id as occ, o.current_due_date as due from public.pm_occurrences o where o.requirement_id=current_setting('m48.req')::uuid order by o.current_due_date limit 1 \gset
insert into public.facility_rosters(facility_id,start_date,mode) values (pg_temp.u(101),public.pm_business_date(),'manual');
insert into public.roster_shift_assignments(facility_id,shift_date,kind,supervisor_id,technician_ids,reason,set_by)
values (pg_temp.u(101),:'due'::date,'day',pg_temp.u(3),array[pg_temp.u(5)],'M48 test',pg_temp.u(1));
select pg_temp.act(pg_temp.u(1));
select public.generate_pm_work_order(:'occ'::uuid) as g \gset
select pg_temp.assert_true(((:'g')::jsonb->>'ok')::boolean,'the planned Work Order is made: '||:'g');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(5) from public.work_orders where pm_occurrence_id=:'occ'::uuid),'it arrives with the rostered Technician');

select 'technician_does_the_work tests passed' as result;
rollback;
