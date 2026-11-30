-- One-off Preview UAT data (owner, 30 Nov 2026): the test Technicians of Facility 2 get clear made-up names ending
-- "(UAT)", so an account name such as "Facility 2 - Technician 2" is no longer confused with the job roles
-- (Technician 1 / Technician 2 of a Work Order). First letters follow the old numbers: 1 = A…, 2 = B…, … 8 = H….
-- Only the display name changes (email, password, role, trade, roster place, history stay). Through the app's own
-- function (admin_update_profile) as the Super-Administrator (engchian.yeo@gmail.com); audited. Running it twice changes
-- nothing more (it only renames names still in the old form).
-- Preview only (pvajuywwwpjlikqjnvgv). Check the host in the connection string before running.
-- Dry run by default:   psql -X -c "set role postgres" -c "set fmworks.rollout_project_ref='pvajuywwwpjlikqjnvgv'" -f this file
-- Apply:                add -v apply=yes after -X
\set ON_ERROR_STOP on
begin;
select current_setting('fmworks.rollout_project_ref', true) is not distinct from 'pvajuywwwpjlikqjnvgv' as ok_ref \gset
\if :ok_ref
\else
  \echo 'Set fmworks.rollout_project_ref to pvajuywwwpjlikqjnvgv (Preview) first; nothing changed.'
  rollback;
  \quit
\endif
\o /dev/null
select coalesce((select p.id::text from public.profiles p where lower(p.email) = 'engchian.yeo@gmail.com' and p.role = 'administrator'), '') as admin,
       coalesce((select s.id::text from public.sites s where s.name ilike 'Facility 2%' and s.is_active order by s.code limit 1), '') as fac2 \gset
select set_config('fmw.admin', :'admin', true), set_config('fmw.fac2', :'fac2', true);
create temp table uat_names(n int primary key, new_name text) on commit drop;
insert into uat_names values (1,'Ahmad Rahim (UAT)'),(2,'Ben Tan (UAT)'),(3,'Chandra Kumar (UAT)'),(4,'David Lim (UAT)'),
  (5,'Eric Wong (UAT)'),(6,'Farid Ismail (UAT)'),(7,'Gary Ng (UAT)'),(8,'Hari Nair (UAT)');
create temp table uat_renamed(old_name text, new_name text, email text) on commit drop;
do $m$
declare admin uuid; fac uuid; p record; v_new text;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for p in select pr.id, pr.display_name, pr.email, (regexp_match(pr.display_name, '^Facility 2 - Technician ([1-8])$'))[1]::int n
           from public.profiles pr where pr.deleted_at is null and pr.role = 'technician'
             and pr.display_name ~ '^Facility 2 - Technician [1-8]$' and public.active_facility_member(fac, 'technician', pr.id) loop
    select new_name into v_new from uat_names where n = p.n;
    perform public.admin_update_profile(p.id, jsonb_build_object('display_name', v_new));
    insert into uat_renamed values (p.display_name, v_new, p.email);
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select old_name, new_name, email from uat_renamed order by old_name;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
