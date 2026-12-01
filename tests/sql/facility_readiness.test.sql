\set ON_ERROR_STOP on
-- M45 (owner, Release 3): facility readiness counts and Hide area. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Facility readiness regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d450000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 super-administrator, 2 facility manager, 3 supervisor, 4 technician, 5 technician of another facility
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m45.'||n||'@example.test',jsonb_build_object('display_name','M45 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false, contact_number=case when a.n=4 then '9123 4567' end
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4),('technician',5)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M45-F','M45 Facility',true),(pg_temp.u(102),'M45-G','M45 Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
 (pg_temp.u(101),pg_temp.u(2),'facility_manager',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(3),'supervisor',pg_temp.u(1)),
 (pg_temp.u(101),pg_temp.u(4),'technician',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(5),'technician',pg_temp.u(1));
insert into public.assets(id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,facility_id,created_by,updated_by) values
 (pg_temp.u(201),'M45-TX-01','M45 transformer','Transformer','critical','active','M45 Facility','1.13 Substation',pg_temp.u(101),pg_temp.u(1),pg_temp.u(1)),
 (pg_temp.u(202),'M45-FAN-01','M45 fan','Fan','low','active','M45 Facility','Somewhere outside',pg_temp.u(101),pg_temp.u(1),pg_temp.u(1));
select pg_temp.act(pg_temp.u(1));
select public.admin_add_facility_area(pg_temp.u(101),'1-13','Main LV Switch Room','1st Storey') as a1 \gset
select public.admin_add_facility_area(pg_temp.u(101),'OFF-01','Office','') as a2 \gset

-- 1. Readiness: the facility's staff see it; another facility's staff do not.
select pg_temp.act(pg_temp.u(5));
select pg_temp.assert_true((public.facility_readiness(pg_temp.u(101))->>'code')='ACCESS_DENIED','another facility does not see it');
select pg_temp.act(pg_temp.u(4));
select public.facility_readiness(pg_temp.u(101)) as r \gset
select pg_temp.assert_true(((:'r')::jsonb->>'ok')::boolean,'a Technician sees it: '||:'r');
select pg_temp.assert_true(((:'r')::jsonb->'staff'->>'facility_manager')::int=1 and ((:'r')::jsonb->'staff'->>'technician')::int=1,'staff by role');
select pg_temp.assert_true(((:'r')::jsonb->>'staff_without_mobile')::int=2,'two staff without a work mobile');
select pg_temp.assert_true(((:'r')::jsonb->>'areas')::int=2 and ((:'r')::jsonb->>'areas_with_level')::int=1,'rooms and levels');
select pg_temp.assert_true(((:'r')::jsonb->>'assets')::int=2 and ((:'r')::jsonb->>'assets_without_room')::int=1,'equipment whose location is not a listed room');
select pg_temp.assert_true(((:'r')::jsonb->>'critical_without_task')::int=1 and ((:'r')::jsonb->>'critical_without_manual')::int=1,'critical equipment without a task or a manual');

-- 2. Hide area: not a Technician; the Facility Manager with a reason; shown again; logged.
select id as office from public.facility_areas where facility_id=pg_temp.u(101) and area_code='OFF-01' \gset
select pg_temp.assert_true((public.set_facility_area_active(:'office'::uuid,false,'Covered by the drawing rooms')->>'code')='ACCESS_DENIED','a Technician cannot hide a room');
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((public.set_facility_area_active(:'office'::uuid,false,'no')->>'code')='VALIDATION_ERROR','a reason is needed');
select pg_temp.assert_true((public.set_facility_area_active(:'office'::uuid,false,'Covered by the drawing rooms')->>'ok')::boolean,'the Facility Manager hides it');
select pg_temp.assert_true((select not active from public.facility_areas where id=:'office'::uuid),'it is hidden, not deleted');
select pg_temp.assert_true(((public.facility_readiness(pg_temp.u(101)))->>'areas_hidden')::int=1,'readiness counts it as hidden');
select pg_temp.assert_true((public.set_facility_area_active(:'office'::uuid,true,'Needed again for the offices')->>'ok')::boolean,'and shows it again');
select pg_temp.assert_true((select count(*) from public.activity_logs where action in ('facility_area_hidden','facility_area_shown') and note::jsonb->>'area_id'=:'office')=2,'both changes are logged');

select 'facility_readiness tests passed' as result;
rollback;
