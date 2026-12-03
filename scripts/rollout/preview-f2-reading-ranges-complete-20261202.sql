-- One-off Preview UAT data (owner, 2 Dec 2026 20:25: "every test reading must be provided with a range. Hope this will
-- be the last time."). Facility 2 Daily round: "Compressor current" on the chillers had a guide only (its limit is the
-- nameplate full-load current). It becomes "Compressor current (% of full load on the chiller panel)" with the
-- Normal range 30-100 %, which the chiller panels show directly. The script then LISTS every remaining active
-- reading, on any facility's Daily round or job checklist, that still has no range, so none is left (it changes none
-- of those). 3 Dec 2026: the dry run showed Facility 2 already done and Facility One's two chillers (CH-01, CH-02)
-- still without a range, so the change now covers every active facility. Run after M51. Through the app's own function as the Super-Administrator; audited. Running it twice
-- changes nothing more.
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
declare admin uuid; fac uuid; r jsonb; i record; n int := 0;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for i in select it.* from public.daily_round_items it join public.daily_round_checks c on c.id = it.check_id
           join public.sites s on s.id = c.facility_id
           where it.active and lower(btrim(it.label)) = 'compressor current' and it.reading_unit is not null
             and it.reading_min is null and it.reading_max is null order by s.name, c.position, it.position loop
    r := public.save_daily_round_item(i.id, null, 'Compressor current (% of full load on the chiller panel)', '%', i.position, true, 30, 100,
      'Normal 30-100 % of full load (RLA); above 100 % or a big change from yesterday is Not OK');
    if coalesce((r ->> 'ok')::boolean, false) is not true then raise exception 'Item % (check %) not saved, nothing changed: %', i.label, i.check_id, r; end if;
    n := n + 1;
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  perform set_config('fmw.summary', format('%s Compressor current reading(s) given the range 30-100 %% of full load', n), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
\echo 'Readings still without a Normal range (should be none):'
select 'Daily round' as list, s.name as facility, c.title as "check", i.label as reading, i.reading_unit as unit
from public.daily_round_items i join public.daily_round_checks c on c.id = i.check_id join public.sites s on s.id = c.facility_id
where i.active and i.reading_unit is not null and i.reading_min is null and i.reading_max is null
union all
select 'Job checklist', s.name, q.requirement_number, i.label, i.reading_unit
from public.maintenance_checklist_items i join public.maintenance_requirements q on q.id = i.requirement_id
join public.assets a on a.id = q.asset_id join public.sites s on s.id = a.facility_id
where i.active and i.reading_unit is not null and i.reading_min is null and i.reading_max is null
order by 1, 2, 3;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
