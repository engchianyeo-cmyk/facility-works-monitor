\set ON_ERROR_STOP on
-- M41: the Facility Manager changes his own facility's planned maintenance setting; the Super-Administrator is copied. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'PM setting regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d440000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
-- 1 super-administrator, 2 facility manager of facility 101, 3 supervisor of 101, 4 facility manager of 102
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'pmm.'||n||'@example.test',jsonb_build_object('display_name','PMM '||n) from generate_series(1,4) n;
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=case n when 1 then 'administrator' when 3 then 'supervisor' else 'facility_manager' end, is_active=true, password_change_required=false
from (select pg_temp.u(n) id, n from generate_series(1,4) n) a where p.id=a.id;
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'PMM-F','PMM Facility',true),(pg_temp.u(102),'PMM-G','PMM Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
  (pg_temp.u(101),pg_temp.u(2),'facility_manager',pg_temp.u(1)),(pg_temp.u(101),pg_temp.u(3),'supervisor',pg_temp.u(1)),(pg_temp.u(102),pg_temp.u(4),'facility_manager',pg_temp.u(1));

select pg_temp.act(pg_temp.u(3));
select pg_temp.assert_true((public.admin_set_pm_mode(pg_temp.u(101),'full','Supervisor tries')->>'code')='ACCESS_DENIED','a Supervisor does not change the setting');
select pg_temp.act(pg_temp.u(4));
select pg_temp.assert_true((public.admin_set_pm_mode(pg_temp.u(101),'full','Other facility tries')->>'code')='ACCESS_DENIED','another facility''s Facility Manager does not change it');
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((public.admin_set_pm_mode(pg_temp.u(101),'full_critical','Trial: critical equipment first')->>'ok')::boolean,'the Facility Manager changes his own facility''s setting');
select pg_temp.assert_true(public.facility_pm_mode(pg_temp.u(101))='full_critical','the new setting is in force');
select pg_temp.assert_true(exists(select 1 from public.facility_settings_history where facility_id=pg_temp.u(101) and changed_by=pg_temp.u(2) and reason='Trial: critical equipment first'),'the change and reason are recorded');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where facility_id=pg_temp.u(101) and event_type='pm_mode_changed' and recipient_profile_id=pg_temp.u(1)
  and payload->>'next'='full_critical' and payload->>'previous' is not null),'the Super-Administrator is copied');
select pg_temp.assert_true(not exists(select 1 from public.notification_outbox where event_type='pm_mode_changed' and recipient_profile_id in (pg_temp.u(2),pg_temp.u(3),pg_temp.u(4))),'no copy to the changer or to others');
select pg_temp.act(pg_temp.u(1));
select pg_temp.assert_true((public.admin_set_pm_mode(pg_temp.u(101),'full','Ready for full automation')->>'ok')::boolean,'the Super-Administrator still changes any facility');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where facility_id=pg_temp.u(101) and event_type='pm_mode_changed' and recipient_profile_id=pg_temp.u(2) and payload->>'next'='full'),'the Facility Manager is told when the Super-Administrator changes it');
select pg_temp.assert_true((public.admin_set_pm_mode(pg_temp.u(101),'full','Again')->>'code')='NO_CHANGE','no change, no copy');
select 'facility_manager_pm_mode tests passed' as result;
rollback;
