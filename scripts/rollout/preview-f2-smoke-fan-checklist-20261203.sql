-- One-off Preview UAT data (owner, 3 Dec 2026 22:33-22:37): "Provide a monthly checklist for Monthly · Warehouse smoke
-- exhaust fans (F2-SEF-01 TO 08) · Run each fan; check damper and controls" and "Provide checklist and insert into the
-- respective work order. Also provide checklist for future work order generated."
-- 1. The monthly smoke exhaust fan task's checklist (3 tick items from 2 Dec) is replaced by 34 items: before you start,
--    for EACH of SEF-01 to 08 the start (tick), the time to run with the damper open (0-60 s) and the running current
--    (40-100 % of nameplate FLC), then run time (10-20 min), hottest motor temperature (up to 70 °C), condition,
--    controls and dampers, and finish. Every reading has a Normal range. The old items are switched off (kept, not
--    deleted). FW-2026-0051 and every future monthly Work Order of this task show it at once.
-- 2. Lists every open Facility 2 Work Order with its checklist size, so the ones still without a checklist are seen
--    (Work Orders not raised from a planned task have none yet).
-- Through the app's own function (save_checklist_item) as the Super-Administrator; logged. Running it twice changes nothing more.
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
create temp table ck(pos int primary key, section text, label text, unit text, mn numeric, mx numeric, guide text) on commit drop;
insert into ck values
 (10,'A. Before you start','Fire Command Centre and warehouse users told; fire panel smoke-control outputs set for testing as the site procedure requires',null,null,null,'Normal: FCC aware; no false alarm to SCDF.'),
 (20,'A. Before you start','Fire panel shows no faults on smoke control before the test',null,null,null,'Normal: no faults; write any existing fault in the note.'),
 (30,'A. Before you start','Supply voltage at the smoke-fan control panel, line to line','V',376,424,'Normal: 376–424 V (400 V ±6 %).'),
 (40,'B. Fan SEF-01','SEF-01 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (50,'B. Fan SEF-01','SEF-01 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (60,'B. Fan SEF-01','SEF-01 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (70,'B. Fan SEF-02','SEF-02 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (80,'B. Fan SEF-02','SEF-02 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (90,'B. Fan SEF-02','SEF-02 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (100,'B. Fan SEF-03','SEF-03 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (110,'B. Fan SEF-03','SEF-03 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (120,'B. Fan SEF-03','SEF-03 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (130,'B. Fan SEF-04','SEF-04 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (140,'B. Fan SEF-04','SEF-04 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (150,'B. Fan SEF-04','SEF-04 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (160,'B. Fan SEF-05','SEF-05 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (170,'B. Fan SEF-05','SEF-05 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (180,'B. Fan SEF-05','SEF-05 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (190,'B. Fan SEF-06','SEF-06 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (200,'B. Fan SEF-06','SEF-06 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (210,'B. Fan SEF-06','SEF-06 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (220,'B. Fan SEF-07','SEF-07 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (230,'B. Fan SEF-07','SEF-07 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (240,'B. Fan SEF-07','SEF-07 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (250,'B. Fan SEF-08','SEF-08 started from the fire panel / manual control: runs, turns the right way, damper fully open',null,null,null,'Normal: starts at once; airflow out of the discharge; damper open.'),
 (260,'B. Fan SEF-08','SEF-08 time from start command to running with damper fully open','s',0,60,'Normal: 60 seconds or less (confirm with the commissioning record).'),
 (270,'B. Fan SEF-08','SEF-08 running current, as % of the nameplate full-load current','%',40,100,'Normal: 40–100 % of the motor nameplate FLC; above 100 % or a big change from last month is Not OK.'),
 (280,'C. Condition','Run time of each fan','min',10,20,'Normal: 10–20 minutes each.'),
 (290,'C. Condition','Motor body temperature after the run, hottest fan','°C',null,70,'Normal: 70 °C or less; write the fan number in the note.'),
 (300,'C. Condition','No unusual noise or vibration; belts, guards and flexible connections in good condition',null,null,null,'Normal: smooth running; write the fan number of any defect.'),
 (310,'C. Condition','Control panel lamps and Auto/Off/Manual switches work; each fan''s run and fault status shows correctly on the fire panel and at the FCC',null,null,null,'Normal: every status correct.'),
 (320,'C. Condition','Each damper closes again when its fan stops; no damper fault',null,null,null,'Normal: all dampers back to their normal position.'),
 (330,'Z. Finish','All fans stopped and selectors back on Auto; fire panel reset with no faults; FCC told the test is over',null,null,null,'Normal: Auto, no faults.'),
 (340,'Z. Finish','Before and After photos and the signed test sheet attached to this Work Order',null,null,null,'Normal: attached under Evidence.');
do $m$
declare admin uuid; fac uuid; req record; i record; res jsonb; off int := 0; added int := 0;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  select q.id, q.requirement_number, v.title into req from public.assets a join public.maintenance_requirements q on q.asset_id = a.id
    join public.maintenance_requirement_revisions v on v.id = q.current_revision_id
    where a.facility_id = fac and a.asset_tag = 'F2-SEF-01 TO 08' and v.title like 'Run each fan%' and q.state in ('active','draft') limit 1;
  if req.id is null then raise exception 'Monthly smoke exhaust fan task not found; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  if exists(select 1 from public.maintenance_checklist_items where requirement_id = req.id and active and label like 'SEF-08 running current%') then
    perform set_config('fmw.summary', format('%s %s: already has the 34-item checklist - left alone', req.requirement_number, req.title), true);
  else
    for i in select * from public.maintenance_checklist_items where requirement_id = req.id and active loop
      res := public.save_checklist_item(req.id, i.id, i.section, i.label, i.reading_unit, i.reading_min, i.reading_max, i.guide, i.position, false);
      if not coalesce((res ->> 'ok')::boolean, false) then raise exception 'Switch off "%": %; nothing changed', i.label, res ->> 'message'; end if;
      off := off + 1;
    end loop;
    for i in select * from ck order by pos loop
      res := public.save_checklist_item(req.id, null, i.section, i.label, i.unit, i.mn, i.mx, i.guide, 1000 + i.pos, true);
      if not coalesce((res ->> 'ok')::boolean, false) then raise exception 'Add "%": %; nothing changed', i.label, res ->> 'message'; end if;
      added := added + 1;
    end loop;
    perform set_config('fmw.summary', format('%s %s: %s old items switched off, %s items added', req.requirement_number, req.title, off, added), true);
  end if;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select current_setting('fmw.summary') as smoke_fan_checklist;
\echo 'Open Facility 2 Work Orders and their job checklist (0 = none yet):'
select w.work_order_number as wo, left(w.title, 70) as title, w.status,
       case when w.pm_occurrence_id is null then 'not from a planned task' else 'planned task' end as raised_from,
       (select count(*) from public.maintenance_checklist_items i where i.requirement_id = o.requirement_id and i.active) as checklist_items
from public.work_orders w left join public.pm_occurrences o on o.id = w.pm_occurrence_id
where w.facility_id = (select id from public.sites where name ilike 'Facility 2%' and is_active order by code limit 1)
  and w.status in ('draft','submitted','approved','assigned','in_progress')
order by checklist_items, w.work_order_number;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
