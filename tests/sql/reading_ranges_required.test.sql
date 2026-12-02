\set ON_ERROR_STOP on
-- M51 (owner, 2 Dec 2026): every reading on a job checklist has its Normal range. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Reading range regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d510000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

insert into auth.users(id,email,raw_user_meta_data) values (pg_temp.u(1),'m51.1@example.test',jsonb_build_object('display_name','M51 administrator'));
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles set role='administrator',is_active=true,password_change_required=false where id=pg_temp.u(1);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M51-F','M51 Facility',true);
insert into public.assets(id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,facility_id,created_by,updated_by) values
 (pg_temp.u(201),'M51-FP-01','M51 sprinkler pump','Pump','critical','active','M51 Facility','Pump room',pg_temp.u(101),pg_temp.u(1),pg_temp.u(1));
select pg_temp.act(pg_temp.u(1));
select public.create_pm_requirement(jsonb_build_object('asset_id',pg_temp.u(201),'title','Weekly run test','scope','Weekly run test','maintenance_type','preventive','interval_value',1,'interval_unit','week','first_due_date',(public.pm_business_date()+3)::text)) as req \gset
select set_config('m51.req', (:'req')::jsonb->'requirement'->>'id', true);

select pg_temp.assert_true((public.save_checklist_item(current_setting('m51.req')::uuid,null,'Run','Discharge pressure','bar',null,null,null,10,true)->>'code')='RANGE_REQUIRED','a reading without a range is refused');
select public.save_checklist_item(current_setting('m51.req')::uuid,null,'Run','Discharge pressure','bar',7,11,'Normal: 7–11 bar',10,true) as i1 \gset
select pg_temp.assert_true(((:'i1')::jsonb->>'ok')::boolean,'a reading with its range saves');
select pg_temp.assert_true((public.save_checklist_item(current_setting('m51.req')::uuid,null,'Run','Insulation resistance','MΩ',100,null,null,20,true)->>'ok')::boolean,'a one-sided limit is a range');
select pg_temp.assert_true((public.save_checklist_item(current_setting('m51.req')::uuid,null,'Run','Glands drip slowly',null,null,null,'Normal: slow drip',30,true)->>'ok')::boolean,'a tick-only item needs no range');
select pg_temp.assert_true((public.save_checklist_item(current_setting('m51.req')::uuid,((:'i1')::jsonb->'item'->>'id')::uuid,'Run','Discharge pressure','bar',null,null,null,10,true)->>'code')='RANGE_REQUIRED','removing the range of an item in use is refused');
select pg_temp.assert_true((public.save_checklist_item(current_setting('m51.req')::uuid,((:'i1')::jsonb->'item'->>'id')::uuid,'Run','Discharge pressure','bar',null,null,null,10,false)->>'ok')::boolean,'switching an item off needs no range');

select 'reading_ranges_required tests passed' as result;
rollback;
