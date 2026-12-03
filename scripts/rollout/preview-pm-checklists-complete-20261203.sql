-- One-off Preview UAT data (owner, 3 Dec 2026 22:43): "checklist should not be provided just for these few routine work
-- order but for all other work orders for Preventive Maintenance." Decision D-84: every routine planned (preventive)
-- maintenance task has a job checklist; ad-hoc Work Orders have none.
-- 1. The three Facility 2 planned tasks still without one get it: roof ladders and hatches (annual), roof davit
--    (annual examination of lifting gear) and PV cleaning robots and carts (quarterly). Readings have Normal ranges.
-- 2. Lists EVERY active or draft planned maintenance task, on every facility, that still has no job checklist, with
--    how often it is done and its open Work Orders, so the rest can be written (read only).
-- Through the app's own function (save_checklist_item) as the Super-Administrator; logged. A task that already has a
-- checklist is left alone, so running it twice changes nothing more.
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
create temp table ck(tag text, task text, pos int, section text, label text, unit text, mn numeric, mx numeric, guide text, primary key(tag, task, pos)) on commit drop;
insert into ck values
 ('F2-LAD-01, LAD-02','Annual inspection',10,'A. Before you start','Users told; permit to work and isolation (lock and tag) where the job needs it; PPE on',null,null,null,'Normal: area safe to work; isolation proved where the equipment is opened.'),
 ('F2-LAD-01, LAD-02','Annual inspection',20,'A. Before you start','Work at height: permit to work, harness and anchor checked, a second person present, area below barricaded',null,null,null,'Normal: permit signed; harness inspected; area below closed off.'),
 ('F2-LAD-01, LAD-02','Annual inspection',30,'B. Ladders','Fixings to the wall and roof: bolts tight, brackets not cracked or corroded',null,null,null,'Normal: no movement when shaken; no rust through.'),
 ('F2-LAD-01, LAD-02','Annual inspection',40,'B. Ladders','Rungs, stiles and cage hoops: straight, secure, non-slip, no sharp edges',null,null,null,'Normal: no bent or loose rungs.'),
 ('F2-LAD-01, LAD-02','Annual inspection',50,'B. Ladders','Self-closing gate or chain at the top works',null,null,null,'Normal: closes by itself.'),
 ('F2-LAD-01, LAD-02','Annual inspection',60,'C. Roof hatches','Hatch opens fully and the stay or gas strut holds it open',null,null,null,'Normal: stays open without holding.'),
 ('F2-LAD-01, LAD-02','Annual inspection',70,'C. Roof hatches','Lock works; seal and drainage keep the hatch watertight',null,null,null,'Normal: locked from inside; no leak marks.'),
 ('F2-LAD-01, LAD-02','Annual inspection',80,'C. Roof hatches','Number of roof access keys accounted for against the key register','keys',2,2,'Normal: as the register (typically 2: one at Security, one with the Supervisor); write the number found.'),
 ('F2-LAD-01, LAD-02','Annual inspection',90,'D. Labels','Signs at the bottom: authorised persons only, harness required',null,null,null,'Normal: signs present and legible.'),
 ('F2-LAD-01, LAD-02','Annual inspection',100,'Z. Finish','Equipment back in normal service, no alarms; area clean; photos and any report attached to this Work Order',null,null,null,'Normal: running normally; Before and After photos and the report (PDF) under Evidence.'),
 ('F2-DV-01','Annual examination of lifting gear',10,'A. Before you start','Users told; permit to work and isolation (lock and tag) where the job needs it; PPE on',null,null,null,'Normal: area safe to work; isolation proved where the equipment is opened.'),
 ('F2-DV-01','Annual examination of lifting gear',20,'A. Before you start','Work at height: permit to work, harness and anchor checked, a second person present, area below barricaded',null,null,null,'Normal: permit signed; harness inspected; area below closed off.'),
 ('F2-DV-01','Annual examination of lifting gear',30,'B. Examination','Thorough examination by an Authorised Examiner (lifting gear); certificate number in the note',null,null,null,'Normal: passed; next date on the certificate.'),
 ('F2-DV-01','Annual examination of lifting gear',40,'B. Examination','Davit base sockets and fixings: secure, no cracks or corrosion',null,null,null,'Normal: no movement or cracks.'),
 ('F2-DV-01','Annual examination of lifting gear',50,'B. Examination','Mast, arm, pins and locking: undamaged, pins secured',null,null,null,'Normal: all pins and clips in place.'),
 ('F2-DV-01','Annual examination of lifting gear',60,'B. Examination','Wire rope: largest reduction in diameter from nominal','%',0,10,'Normal: 10 % or less; no kinks, birdcaging or broken wires (rope maker''s discard criteria come first).'),
 ('F2-DV-01','Annual examination of lifting gear',70,'B. Examination','Winch brake holds the test load; hook safety latch works',null,null,null,'Normal: holds without creep.'),
 ('F2-DV-01','Annual examination of lifting gear',80,'C. Marking','Safe working load (SWL) and next examination date marked on the davit',null,null,null,'Normal: legible.'),
 ('F2-DV-01','Annual examination of lifting gear',90,'Z. Finish','Davit stowed; certificate or report (PDF) attached to this Work Order',null,null,null,'Normal: attached under Evidence.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',10,'A. Before you start','Users told; permit to work and isolation (lock and tag) where the job needs it; PPE on',null,null,null,'Normal: area safe to work; isolation proved where the equipment is opened.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',20,'A. Before you start','Work at height: permit to work, harness and anchor checked, a second person present, area below barricaded',null,null,null,'Normal: permit signed; harness inspected; area below closed off.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',30,'B. Robots PVR-01 to 04','Battery charge after a full charge, lowest robot','%',90,100,'Normal: 90–100 %; lower means the battery is ageing (write the robot number).'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',40,'B. Robots PVR-01 to 04','Brushes, wipers and wheels: worn parts replaced; no debris caught',null,null,null,'Normal: brushes above the wear mark.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',50,'B. Robots PVR-01 to 04','One cleaning run completed on a row without stopping or faults',null,null,null,'Normal: finishes the row and returns to its dock.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',60,'C. Transfer carts TC-01/02','Rails, wheels, end stops and cables: secure and undamaged; cart docks with the array rail',null,null,null,'Normal: lines up at every row.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',70,'C. Controls','Docking and charging stations working; no fault codes; firmware as the maker advises',null,null,null,'Normal: no active faults.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',80,'B. Service','Service carried out to the O&M manual / maker''s checklist (attach the service report)',null,null,null,'Normal: every point in the maker''s checklist done; report attached.'),
 ('F2-PVR-01 TO 04, TC-01/02','Quarterly service per the O&M manual',90,'Z. Finish','Equipment back in normal service, no alarms; area clean; photos and any report attached to this Work Order',null,null,null,'Normal: running normally; Before and After photos and the report (PDF) under Evidence.');
create temp table ck_done(requirement text, asset text, task text, added int, note text) on commit drop;
do $m$
declare admin uuid; fac uuid; r record; i record; res jsonb; n int;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for r in select distinct q.id, q.requirement_number, a.asset_tag, v.title, c.tag, c.task
           from (select distinct tag, task from ck) c
           join public.assets a on a.asset_tag = c.tag and a.facility_id = fac
           join public.maintenance_requirements q on q.asset_id = a.id and q.state in ('active','draft')
           join public.maintenance_requirement_revisions v on v.id = q.current_revision_id and v.title like c.task
           order by q.requirement_number loop
    if exists(select 1 from public.maintenance_checklist_items where requirement_id = r.id and active) then
      insert into ck_done values (r.requirement_number, r.asset_tag, r.title, 0, 'already has a checklist - left alone'); continue; end if;
    n := 0;
    for i in select * from ck where tag = r.tag and task = r.task order by pos loop
      res := public.save_checklist_item(r.id, null, i.section, i.label, i.unit, i.mn, i.mx, i.guide, i.pos, true);
      if not coalesce((res ->> 'ok')::boolean, false) then raise exception '% add "%": %; nothing changed', r.requirement_number, i.label, res ->> 'message'; end if;
      n := n + 1;
    end loop;
    insert into ck_done values (r.requirement_number, r.asset_tag, r.title, n, 'checklist added');
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select requirement, asset, task, added, note from ck_done order by requirement;
\echo 'Planned maintenance tasks on any facility still WITHOUT a job checklist (should be none, or only daily ones on the Daily round):'
select s.name as facility, q.requirement_number as task_no, q.state, a.asset_tag, left(a.name, 40) as equipment, left(v.title, 60) as task,
       v.interval_value || ' ' || v.interval_unit as every,
       (select count(*) from public.pm_occurrences o join public.work_orders w on w.pm_occurrence_id = o.id
         where o.requirement_id = q.id and w.status in ('draft','submitted','approved','assigned','in_progress')) as open_wos
from public.maintenance_requirements q join public.assets a on a.id = q.asset_id join public.sites s on s.id = a.facility_id
join public.maintenance_requirement_revisions v on v.id = q.current_revision_id
where q.state in ('active','draft')
  and not exists(select 1 from public.maintenance_checklist_items i where i.requirement_id = q.id and i.active)
order by s.name, (v.interval_unit = 'day'), a.asset_tag, v.title;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
