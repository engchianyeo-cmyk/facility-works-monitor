-- One-off Preview UAT data (owner, 1 Dec 2026 10:06): the job checklist for the annual transformer service and
-- oil/insulation tests (Facility 2, F2-TX-01 and F2-TX-02, task "Annual service and oil/insulation tests"). Needs M44.
-- Limits are typical values; the O&M manual, the test lab and the Licensed Electrical Worker (LEW) come first — the
-- Facility Manager can change any item on the task's page (Maintenance > task > Job checklist).
-- Through the app's own function (save_checklist_item) as the Super-Administrator (engchian.yeo@gmail.com); logged.
-- A task that already has checklist items is left alone, so running it twice changes nothing more.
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
create temp table tx_items(pos int primary key, section text, label text, unit text, mn numeric, mx numeric, guide text) on commit drop;
insert into tx_items values
 (10,'A. Before shutdown (on load)','Infrared (thermal) scan of HT/LT terminations, bushings and LV board',null,null,null,'Note any hot spot; attach the thermal images.'),
 (20,'A. Before shutdown (on load)','Load current at the time of the scan','A',null,null,'Highest phase.'),
 (30,'A. Before shutdown (on load)','Oil temperature','°C',null,null,'Alarm and trip settings from the O&M manual.'),
 (40,'A. Before shutdown (on load)','Winding temperature (and maximum pointer)','°C',null,null,'Record the maximum pointer before resetting it.'),
 (50,'A. Before shutdown (on load)','Oil sample taken for the lab (if done before shutdown)',null,null,null,'As your procedure allows.'),
 (60,'A. Before shutdown (on load)','Shutdown agreed; cold rooms / GMP areas on standby power or stock protected; generator tested',null,null,null,null),
 (70,'B. Safety and isolation','Permit to Work issued; LEW in charge of HT switching',null,null,null,'Attach the permit.'),
 (80,'B. Safety and isolation','HT and LT isolated, locked off and tagged; proved dead; earths applied on HT and LT',null,null,null,null),
 (90,'C. Visual and mechanical checks','Tank, radiators, gaskets and valves: no oil leaks or rust',null,null,null,null),
 (100,'C. Visual and mechanical checks','Oil level correct in the conservator gauge',null,null,null,null),
 (110,'C. Visual and mechanical checks','Silica gel breather: gel replaced if more than 2/3 changed colour; oil cup filled',null,null,null,null),
 (120,'C. Visual and mechanical checks','Buchholz relay: no gas; alarm and trip tested',null,null,null,null),
 (130,'C. Visual and mechanical checks','Pressure relief device and temperature gauge alarm/trip contacts tested; maximum pointers reset',null,null,null,null),
 (140,'C. Visual and mechanical checks','Bushings clean, no cracks or tracking',null,null,null,null),
 (150,'C. Visual and mechanical checks','Cable terminations and connections tightened to the correct torque',null,null,null,null),
 (160,'C. Visual and mechanical checks','Body and neutral earth connections secure',null,null,null,null),
 (170,'C. Visual and mechanical checks','Tap position recorded (unchanged unless instructed)',null,null,null,'Write the tap position in the note.'),
 (180,'C. Visual and mechanical checks','Room: ventilation, lighting, signs, fire extinguisher, nothing stored',null,null,null,null),
 (190,'D. Electrical tests','Insulation resistance HV–Earth at 1 min (5 kV test)','MΩ',null,null,'Compare with last year; note the temperature. HV–LV and LV–Earth (1 kV) in the note or report.'),
 (200,'D. Electrical tests','Polarisation Index (10 min ÷ 1 min)','PI',2,null,'2 or more is good; below 1.5 investigate.'),
 (210,'D. Electrical tests','Winding resistance: largest difference between phases','%',null,2,'Phases within about 2% of each other.'),
 (220,'D. Electrical tests','Turns ratio (TTR) at the tap in use: deviation from nameplate','%',-0.5,0.5,'Within ±0.5% of the nameplate ratio.'),
 (230,'D. Electrical tests','Earth electrode resistance','Ω',null,null,'Within the site design or LEW limit.'),
 (240,'E. Oil tests (lab report)','Oil breakdown voltage (BDV)','kV',40,null,'Typically above 40 kV good; below 30 kV filter or replace the oil (IEC 60422).'),
 (250,'E. Oil tests (lab report)','Moisture, acidity and colour within the lab report limits (IEC 60422)',null,null,null,'Attach the lab report.'),
 (260,'E. Oil tests (lab report)','Dissolved Gas Analysis (DGA): no fault gases flagged; trend compared with last year',null,null,null,null),
 (270,'F. Return to service','Earths removed, permit closed, re-energised by the LEW',null,null,null,null),
 (280,'F. Return to service','LV voltage and phase rotation correct','V',null,null,'Line-to-line voltage.'),
 (290,'F. Return to service','After 1–2 h on load: temperature, load and noise normal',null,null,null,null),
 (300,'F. Return to service','Test report, oil lab report, thermal images, before/after photos and permit attached to this Work Order',null,null,null,null);
create temp table tx_done(requirement text, asset text, items int, note text) on commit drop;
do $m$
declare admin uuid; fac uuid; r record; i record; res jsonb; n int;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if to_regprocedure('public.save_checklist_item(uuid,uuid,text,text,text,numeric,numeric,text,integer,boolean)') is null then raise exception 'M44 (job checklists) is not applied yet; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for r in select q.id, q.requirement_number, a.asset_tag from public.maintenance_requirements q join public.maintenance_requirement_revisions v on v.id = q.current_revision_id
           join public.assets a on a.id = q.asset_id
           where a.facility_id = fac and v.title ilike 'Annual service and oil/insulation tests%' order by q.requirement_number loop
    if exists(select 1 from public.maintenance_checklist_items where requirement_id = r.id) then
      insert into tx_done values (r.requirement_number, r.asset_tag, 0, 'already has a checklist - left alone'); continue; end if;
    n := 0;
    for i in select * from tx_items order by pos loop
      res := public.save_checklist_item(r.id, null, i.section, i.label, i.unit, i.mn, i.mx, i.guide, i.pos, true);
      if not coalesce((res ->> 'ok')::boolean, false) then raise exception '% item "%": %; nothing changed', r.requirement_number, i.label, res ->> 'message'; end if;
      n := n + 1;
    end loop;
    insert into tx_done values (r.requirement_number, r.asset_tag, n, 'checklist added');
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select requirement, asset, items, note from tx_done order by requirement;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
