\set ON_ERROR_STOP on
-- M50 (owner, 2 Dec 2026): planned maintenance Work Orders say how often and for which equipment. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'PM job title regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d500000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

select pg_temp.assert_true(public.pm_frequency_label(1,'week')='Weekly' and public.pm_frequency_label(3,'month')='Quarterly'
  and public.pm_frequency_label(1,'year')='Annual' and public.pm_frequency_label(1,'day')='Daily' and public.pm_frequency_label(5,'week')='Every 5 weeks','frequency words');

insert into auth.users(id,email,raw_user_meta_data) values (pg_temp.u(1),'m50.1@example.test',jsonb_build_object('display_name','M50 administrator'));
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles set role='administrator',is_active=true,password_change_required=false where id=pg_temp.u(1);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M50-F','M50 Facility',true);
insert into public.assets(id,asset_tag,name,asset_type,criticality,lifecycle_status,site,location,facility_id,created_by,updated_by) values
 (pg_temp.u(201),'M50-FP-01','Sprinkler pump — electric duty','Pump','critical','active','M50 Facility','Sprinkler pump room',pg_temp.u(101),pg_temp.u(1),pg_temp.u(1));

select pg_temp.act(pg_temp.u(1));
select public.create_pm_requirement(jsonb_build_object('asset_id',pg_temp.u(201),'title','Run pump 30 min; check pressure, packing, alarms; log it','scope','Weekly run test','maintenance_type','preventive','interval_value',1,'interval_unit','week','first_due_date',(public.pm_business_date()+3)::text)) as req \gset
select set_config('m50.req', (:'req')::jsonb->'requirement'->>'id', true);
select public.activate_pm_requirement(current_setting('m50.req')::uuid) as act \gset
select public.admin_set_pm_mode(pg_temp.u(101),'plan_only','M50 test') as m \gset
select set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
select public.pm_daily_run() as run \gset
select o.id as occ from public.pm_occurrences o where o.requirement_id=current_setting('m50.req')::uuid order by o.current_due_date limit 1 \gset
select pg_temp.act(pg_temp.u(1));
select public.generate_pm_work_order(:'occ'::uuid) as g \gset
select pg_temp.assert_true(((:'g')::jsonb->>'ok')::boolean,'made: '||:'g');
select title as t from public.work_orders where pm_occurrence_id=:'occ'::uuid \gset
select pg_temp.assert_true(:'t'='Weekly · Sprinkler pump — electric duty (M50-FP-01) · Run pump 30 min; check pressure, packing, alarms; log it','the title says how often and the equipment: '||:'t');

select 'pm_job_titles tests passed' as result;
rollback;
