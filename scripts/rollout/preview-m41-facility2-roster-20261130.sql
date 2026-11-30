-- One-off Preview UAT data (owner, 29 Nov 2026 "assign first then see how it works out"), after M41:
--   Facility 2's duty roster. Crews A-D get Supervisors 1-4 (the facility's Supervisors in name order); Technicians
--   1-8 (its Technicians in name order) are paired each month. The cycle starts Monday 30 Nov 2026 with crew A on
--   day shift. Set through the app's own function as the Super-Administrator (engchian.yeo@gmail.com); audited.
--   Running it again sets the same roster again.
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
do $m$
declare admin uuid; fac uuid; sups uuid[]; techs uuid[]; r jsonb;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if to_regprocedure('public.set_facility_roster(uuid,date,uuid[],uuid[],text)') is null then raise exception 'M41 is not applied; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  select array_agg(p.id order by p.display_name collate "C") into sups from public.profiles p
   where public.active_facility_member(fac, 'supervisor', p.id) and p.is_active and p.deleted_at is null;
  select array_agg(p.id order by length(p.display_name), p.display_name) into techs from public.profiles p
   where public.active_facility_member(fac, 'technician', p.id) and p.is_active and p.deleted_at is null;
  select array_agg(p.id order by length(p.display_name), p.display_name) into sups from public.profiles p where p.id = any(sups);
  if coalesce(array_length(sups, 1), 0) <> 4 then raise exception 'Facility 2 has % Supervisors, not 4; nothing changed', coalesce(array_length(sups, 1), 0); end if;
  if coalesce(array_length(techs, 1), 0) <> 8 then raise exception 'Facility 2 has % Technicians, not 8; nothing changed', coalesce(array_length(techs, 1), 0); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  r := public.set_facility_roster(fac, date '2026-11-30', sups, techs, 'UAT trial roster: crews A-D = Supervisors 1-4, Technicians 1-8 paired monthly (owner, 29 Nov 2026)');
  if coalesce((r ->> 'ok')::boolean, false) is not true then raise exception 'Roster not set, nothing changed: %', r; end if;
  perform set_config('fmw.summary', format('Facility 2 roster set: 4 crews, %s Technicians, cycle from 30 Nov 2026', array_length(techs, 1)), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
select c.code as crew, p.display_name as supervisor from public.roster_crews c join public.sites s on s.id = c.facility_id
  left join public.profiles p on p.id = c.supervisor_id where s.id = nullif(current_setting('fmw.fac2'), '')::uuid order by c.position;
-- The first two weeks, as the Super-Administrator sees them.
select set_config('request.jwt.claims', json_build_object('sub', current_setting('fmw.admin'), 'role', 'authenticated')::text, true) is not null as as_admin \gset
select x.shift_date, x.kind as shift, x.crew_code as crew, x.supervisor_name as supervisor, array_to_string(x.technician_names, ' and ') as technicians
  from public.roster_period(nullif(current_setting('fmw.fac2'), '')::uuid, date '2026-11-30', 14) x order by x.shift_date, x.kind;
select set_config('request.jwt.claims', '', true) is not null as cleared \gset
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
