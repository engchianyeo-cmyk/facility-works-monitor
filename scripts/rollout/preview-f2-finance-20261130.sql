-- One-off Preview UAT data (owner, 30 Nov 2026 22:26 "Make it the same Finance person for Facility 2"): Facility One's
-- Finance person(s) also join Facility 2 as Finance, so Facility 2's invoices have someone to check them.
-- Through the app's own function (admin_set_facility_membership), as the Super-Administrator (engchian.yeo@gmail.com);
-- audited. Adds only people not already Finance at Facility 2, so running it twice changes nothing.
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
       coalesce((select s.id::text from public.sites s where s.name ilike 'Facility 2%' and s.is_active order by s.code limit 1), '') as fac2,
       coalesce((select s.id::text from public.sites s where s.name ilike 'Facility One%' and s.is_active order by s.code limit 1), '') as fac1 \gset
select set_config('fmw.admin', :'admin', true), set_config('fmw.fac2', :'fac2', true), set_config('fmw.fac1', :'fac1', true);
do $m$
declare admin uuid; fac2 uuid; fac1 uuid; p record; res jsonb; added int := 0; kept int := 0;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac2 := nullif(current_setting('fmw.fac2'), '')::uuid; fac1 := nullif(current_setting('fmw.fac1'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac2 is null or fac1 is null then raise exception 'Facility 2 or Facility One not found; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for p in select distinct pr.id, pr.display_name from public.facility_memberships m join public.profiles pr on pr.id = m.profile_id
           where m.facility_id = fac1 and m.membership_role = 'finance' and m.active and pr.role = 'finance' and pr.is_active and pr.deleted_at is null loop
    res := public.admin_set_facility_membership(fac2, p.id, true, 'Same Finance person as Facility One (owner, 30 Nov 2026)');
    if coalesce((res ->> 'ok')::boolean, false) is not true then raise exception '% not added, nothing changed: %', p.display_name, res; end if;
    if res ->> 'code' = 'NO_CHANGE' then kept := kept + 1; else added := added + 1; end if;
  end loop;
  if added + kept = 0 then raise exception 'Facility One has no active Finance person; nothing changed'; end if;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  perform set_config('fmw.summary', format('Facility 2 Finance: %s added, %s already there', added, kept), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
select s.name as facility, p.display_name as finance, p.email
from public.facility_memberships m join public.profiles p on p.id = m.profile_id join public.sites s on s.id = m.facility_id
where m.membership_role = 'finance' and m.active and m.facility_id in (nullif(current_setting('fmw.fac1'), '')::uuid, nullif(current_setting('fmw.fac2'), '')::uuid)
order by s.name, p.display_name;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
