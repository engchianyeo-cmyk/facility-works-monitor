-- One-off Preview UAT data (owner, 30 Nov 2026 21:39 "small script ok"): hide Facility 2's general starter areas that
-- the real rooms (loaded from the drawings the same day) now cover, so a Technician picks e.g. "M1-09 AHU Room 1
-- (warehouses)" rather than "AHU Room". Hidden = active false: they leave the "Area / room of the work" list but stay
-- on record, and Work Orders that used them still show them. Nothing is deleted. The 8 outdoor/site areas not on the
-- floor plans stay: Guard House, Generator Room, Fire Pump Room, Transformer Room, Loading / Unloading Bay, Rubbish
-- Holding Area, Landscape Zone, External / Service Yard.
-- FMWorks has no "hide area" function yet (it comes with the facility readiness page), so the change is made here
-- directly and recorded in the activity log per area (facility_area_hidden), as the Super-Administrator.
-- Only hides areas that are active, have no level, carry one of the 17 codes below, and only after the drawing rooms
-- are loaded (the script refuses otherwise). Running it twice changes nothing more.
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
declare admin uuid; fac uuid; v_name text; a record; n int := 0;
  codes text[] := array['AHR-01','COR-01','CPK-01','ELR-01','ITR-01','LBY-01','LFT-01','MTR-01','MWS-01','OFF-01','PAN-01','REC-01','ROF-01','STR-01','TLT-01','WHS-01','PMR-01'];
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null then raise exception 'Super-Administrator not found; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  if not exists(select 1 from public.facility_areas where facility_id = fac and area_code = '2-07' and active) then
    raise exception 'The drawing rooms (e.g. 2-07 Chiller Room 1) are not loaded yet; run preview-f2-areas first. Nothing changed'; end if;
  select display_name into v_name from public.profiles where id = admin;
  for a in select * from public.facility_areas where facility_id = fac and active and level is null and area_code = any(codes) order by area_code loop
    update public.facility_areas set active = false where id = a.id;
    insert into public.activity_logs(user_id, action, actor, note) values (admin, 'facility_area_hidden', v_name,
      jsonb_build_object('facility_id', fac, 'area_id', a.id, 'area_code', a.area_code, 'name', a.name,
        'reason', 'General starter area covered by the rooms loaded from the drawings (owner, 30 Nov 2026); kept on record')::text);
    n := n + 1;
  end loop;
  perform set_config('fmw.summary', format('Facility 2: %s general areas hidden', n), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
select case when a.active then 'shown' else 'hidden' end as in_list, a.area_code, a.name
from public.facility_areas a where a.facility_id = nullif(current_setting('fmw.fac2'), '')::uuid and a.level is null order by 1 desc, a.area_code;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
