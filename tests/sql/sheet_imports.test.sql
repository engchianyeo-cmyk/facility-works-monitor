\set ON_ERROR_STOP on
-- M46 (owner, Release 3 part 2): upload sheets for rooms, equipment, tasks and readings. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Sheet import regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d460000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 super-administrator, 2 facility manager, 3 supervisor, 4 technician of another facility
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m46.'||n||'@example.test',jsonb_build_object('display_name','M46 '||role||' '||n)
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4)) a(role,n);
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('facility_manager',2),('supervisor',3),('technician',4)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M46-F','M46 Facility',true),(pg_temp.u(102),'M46-G','M46 Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
 (pg_temp.u(101),pg_temp.u(2),'facility_manager',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(3),'supervisor',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(4),'technician',pg_temp.u(1));

-- 1. Only the facility's staff (or the Super-Administrator) import into it.
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((public.import_sheet(pg_temp.u(101),'rooms','[{"area_code":"1-01","name":"Store"}]'::jsonb,false)->>'code')='ACCESS_DENIED','another facility cannot import');

-- 2. Rooms (Super-Administrator): Check changes nothing; Import adds, skips what is there, reports bad rows.
select pg_temp.act(pg_temp.u(1));
select public.import_sheet(pg_temp.u(101),'rooms','[{"area_code":"1-13","name":"Main LV Switch Room","level":"1st Storey"},{"area_code":"2-07","name":"Chiller Room 1","level":"2nd Storey"},{"area_code":"x","name":"Bad code"}]'::jsonb,false) as chk \gset
select pg_temp.assert_true(((:'chk')::jsonb->>'added')::int=2 and ((:'chk')::jsonb->>'failed')::int=1,'the check reports 2 to add and 1 bad: '||:'chk');
select pg_temp.assert_true(not exists(select 1 from public.facility_areas where facility_id=pg_temp.u(101)),'the check changes nothing');
select public.import_sheet(pg_temp.u(101),'rooms','[{"area_code":"1-13","name":"Main LV Switch Room","level":"1st Storey"},{"area_code":"2-07","name":"Chiller Room 1","level":"2nd Storey"}]'::jsonb,true) as imp \gset
select pg_temp.assert_true((select count(*) from public.facility_areas where facility_id=pg_temp.u(101))=2,'two rooms imported');
select pg_temp.assert_true(((public.import_sheet(pg_temp.u(101),'rooms','[{"area_code":"1-13","name":"Main LV Switch Room"}]'::jsonb,true))->>'skipped')::int=1,'a room already there is skipped');
select pg_temp.assert_true(exists(select 1 from public.activity_logs where action='sheet_imported' and note::jsonb->>'kind'='rooms'),'the import is logged');

-- 3. Equipment: added to this facility even for the Super-Administrator (no single facility of his own).
select public.import_sheet(pg_temp.u(101),'equipment','[{"asset_tag":"m46-tx-01","name":"Transformer No. 1","asset_type":"Transformer","criticality":"critical","location":"1.13 Main LV Switch Room"},{"asset_tag":"M46-AHU-01","name":"AHU 1","asset_type":"AHU","location":""}]'::jsonb,true) as eq \gset
select pg_temp.assert_true(((:'eq')::jsonb->>'added')::int=1 and ((:'eq')::jsonb->>'failed')::int=1,'one added, one without a location refused: '||:'eq');
select pg_temp.assert_true((select facility_id=pg_temp.u(101) and criticality='critical' from public.assets where asset_tag='M46-TX-01'),'the equipment belongs to the facility');

-- 4. Tasks: by asset tag; activated unless told not to; duplicates skipped.
select public.import_sheet(pg_temp.u(101),'tasks','[{"asset_tag":"M46-TX-01","title":"Annual service","scope":"Oil and insulation tests","interval_value":"1","interval_unit":"year","first_due_date":"2027-01-15"},{"asset_tag":"NOPE","title":"x","interval_value":"1","interval_unit":"year"}]'::jsonb,true) as tk \gset
select pg_temp.assert_true(((:'tk')::jsonb->>'added')::int=1 and ((:'tk')::jsonb->>'failed')::int=1,'one task added, unknown tag refused: '||:'tk');
select pg_temp.assert_true(exists(select 1 from public.maintenance_requirements q join public.assets a on a.id=q.asset_id where a.asset_tag='M46-TX-01' and q.state='active'),'the task is active');
select pg_temp.assert_true(((public.import_sheet(pg_temp.u(101),'tasks','[{"asset_tag":"M46-TX-01","title":"annual service","interval_value":"1","interval_unit":"year"}]'::jsonb,true))->>'skipped')::int=1,'the same title is skipped');

-- 5. Readings (Facility Manager): a check and its items with ranges; a second sheet updates the range.
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true(((public.import_sheet(pg_temp.u(101),'equipment','[{"asset_tag":"M46-X","name":"X","asset_type":"Pump","location":"Pump room"}]'::jsonb,true))->>'failed')::int=1,'a Facility Manager does not add equipment');
select public.import_sheet(pg_temp.u(101),'readings','[{"check":"Chiller 1","equipment":"CH-01","item":"Chilled water supply","unit":"°C","min":"6","max":"8"},{"check":"Chiller 1","item":"Compressor current","unit":"A","max":"180"}]'::jsonb,true) as rd \gset
select pg_temp.assert_true(((:'rd')::jsonb->>'added')::int=2,'two readings added: '||:'rd');
select pg_temp.assert_true(((public.import_sheet(pg_temp.u(101),'readings','[{"check":"chiller 1","item":"Chilled water supply","unit":"°C","min":"5","max":"8"}]'::jsonb,true))->>'updated')::int=1,'the range is updated');
select pg_temp.assert_true((select reading_min=5 from public.daily_round_items i join public.daily_round_checks c on c.id=i.check_id where c.facility_id=pg_temp.u(101) and i.label='Chilled water supply'),'new range kept');
select pg_temp.assert_true(((public.import_sheet(pg_temp.u(101),'readings','[{"check":"Chiller 1","item":"Oil pressure","unit":"bar","min":"abc"}]'::jsonb,true))->>'failed')::int=1,'a bad number is refused');

select 'sheet_imports tests passed' as result;
rollback;
