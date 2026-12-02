-- One-off Preview UAT data correction (1 Dec 2026): F2-TX-01 and F2-TX-02 are CAST RESIN (dry-type) transformers
-- (22 kV / 400 V, Dyn11, AN/AF, per the Facility 2 equipment register), so the oil-filled checklist loaded earlier today
-- (oil level, Buchholz relay, silica gel breather, oil BDV / DGA, tank and radiators) does not apply. This script removes
-- those 30 items from the job checklist (kept on record, no longer shown; logged) and adds the cast-resin checklist below.
-- (Owner, 18:09) every item has a Normal range or what OK looks like. Limits are typical values; the O&M manual, the test lab and the LEW come first (the Facility Manager can change any item).
-- Through the app's own function (save_checklist_item) as the Super-Administrator; logged. A task already holding the
-- cast-resin list is left alone, so running it twice changes nothing more.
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
create temp table cr_items(pos int primary key, section text, label text, unit text, mn numeric, mx numeric, guide text) on commit drop;
insert into cr_items values
 (10,'A. Before shutdown (on load)','Infrared (thermal) scan of HT/LT terminations, windings (through the enclosure windows) and LV board',null,null,null,'Normal: no part more than 10 °C hotter than the same part on the other phases. 10–15 °C: plan a repair; over 15 °C: repair urgently. Attach the thermal images.'),
 (20,'A. Before shutdown (on load)','Load current at the time of the scan (highest phase)','A',0,2887,'Normal: up to 2,887 A, the full load of a 2,000 kVA transformer at 400 V. Over 80 % (2,310 A) for long periods: tell the Facility Manager.'),
 (30,'A. Before shutdown (on load)','Winding temperature, hottest phase (temperature relay)','°C',null,120,'Normal: 120 °C or less on load (Class F insulation). Typical settings: fans on at 100 °C, alarm at 130 °C, trip at 140 °C; the O&M manual comes first.'),
 (40,'A. Before shutdown (on load)','Cooling fans (AF) start and stop on temperature; fan failure alarm',null,null,null,'Normal: fans start at the set temperature (typically 100 °C) and stop about 10 °C below it; all fans run quietly; the fan failure alarm shows on the relay.'),
 (50,'A. Before shutdown (on load)','Shutdown agreed; cold rooms / GMP areas on standby power or stock protected; generator tested',null,null,null,'Normal: shutdown date confirmed in writing; GEN-01 run on load and fuel at least 3/4 full.'),
 (60,'B. Safety and isolation','Permit to Work issued; LEW in charge of HT switching',null,null,null,'Normal: permit signed by the LEW before any work starts. Attach the permit.'),
 (70,'B. Safety and isolation','HT and LT isolated, locked off and tagged; proved dead; earths applied on HT and LT',null,null,null,'Normal: tester proved on a live source before and after; 0 V on every phase; earths fitted on both HT and LT sides.'),
 (80,'C. Visual checks and cleaning','Enclosure: doors, interlocks and panels secure; no water ingress, dust build-up or vermin',null,null,null,'Normal: doors cannot open while live (interlock works); no water marks, rust, droppings or nests.'),
 (90,'C. Visual checks and cleaning','Resin surfaces of HV and LV windings: no cracks, tracking, carbon marks or discolouration',null,null,null,'Normal: smooth, even colour, no cracks or black tracking lines. Photograph anything found.'),
 (100,'C. Visual checks and cleaning','Windings, core and cooling ducts cleaned of dust (dry compressed air or vacuum)',null,null,null,'Normal: cooling ducts clear when looked through with a torch; no dust layer on the windings.'),
 (110,'C. Visual checks and cleaning','Cable terminations and busbar connections tightened to the correct torque',null,null,null,'Normal: every bolt at the torque in the O&M manual (typically M12 about 70 N·m, M16 about 130 N·m); no discoloured lugs. Mark each bolt after checking.'),
 (120,'C. Visual checks and cleaning','Tap link position recorded (unchanged unless instructed)',null,null,null,'Normal: same tap as last year (usually tap 3, nominal). Write the tap position in the note.'),
 (130,'C. Visual checks and cleaning','Core clamps, anti-vibration pads and frame bolts secure',null,null,null,'Normal: no loose bolts; pads not cracked or squashed flat.'),
 (140,'C. Visual checks and cleaning','Body and neutral earth connections secure',null,null,null,'Normal: tight, clean, no corrosion; earth conductors not damaged.'),
 (150,'C. Visual checks and cleaning','Temperature sensors (PT100) and relay wiring intact; relay alarm and trip tested',null,null,null,'Normal: all three phases read within about 5 °C of each other cold; alarm and trip contacts operate at their settings when tested.'),
 (160,'C. Visual checks and cleaning','Cooling fans: blades, bearings and run test',null,null,null,'Normal: blades undamaged and clean; turn freely by hand; run without noise or vibration.'),
 (170,'C. Visual checks and cleaning','Room: ventilation, lighting, signs, fire extinguisher, nothing stored',null,null,null,'Normal: room below 40 °C; exhaust fans work; danger signs in place; extinguisher in date; nothing stored in the room.'),
 (180,'D. Electrical tests','Insulation resistance HV–Earth at 1 min (5 kV test)','MΩ',1000,null,'Normal: 1,000 MΩ or more, and not less than half of last year''s reading. Note the room temperature. HV–LV and LV–Earth (1 kV test, normal 100 MΩ or more) in the note or report.'),
 (190,'D. Electrical tests','Polarisation Index (10 min ÷ 1 min)','PI',2,null,'Normal: 2 or more. 1.5–2 questionable; below 1.5 investigate before re-energising.'),
 (200,'D. Electrical tests','Winding resistance: largest difference between phases','%',0,2,'Normal: phases within 2 % of each other (corrected to the same temperature); more than 2 % investigate.'),
 (210,'D. Electrical tests','Turns ratio (TTR) at the tap in use: deviation from nameplate','%',-0.5,0.5,'Normal: within ±0.5 % of the nameplate ratio.'),
 (220,'D. Electrical tests','Partial discharge test, where the manufacturer or the LEW specifies it',null,null,null,'Normal (where done): 10 pC or less at the test voltage (IEC 60076-11). Write "not required" in the note if not done.'),
 (230,'D. Electrical tests','Earth electrode resistance','Ω',0,1,'Normal: 1 Ω or less for the substation earth (the site design or LEW limit comes first).'),
 (240,'E. Return to service','Earths removed, permit closed, re-energised by the LEW',null,null,null,'Normal: all earths and tools counted out; permit signed off; HT closed by the LEW.'),
 (250,'E. Return to service','LV voltage and phase rotation correct (line to line)','V',376,424,'Normal: 400 V ±6 % (376–424 V) on all three line-to-line pairs; phase rotation L1-L2-L3 clockwise.'),
 (260,'E. Return to service','After 1–2 h on load: winding temperatures, fans, load and noise normal',null,null,null,'Normal: winding temperatures within 5 °C of each other and below 120 °C; no new noise, smell or vibration.'),
 (270,'E. Return to service','Test report, thermal images, before/after photos and permit attached to this Work Order',null,null,null,'Normal: all four attached under Evidence before Submit physical completion.');
create temp table cr_done(requirement text, asset text, removed int, added int, note text) on commit drop;
do $m$
declare admin uuid; fac uuid; r record; i record; res jsonb; n_add int; n_rem int;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if to_regprocedure('public.save_checklist_item(uuid,uuid,text,text,text,numeric,numeric,text,integer,boolean)') is null then raise exception 'M44 (job checklists) is not applied; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for r in select q.id, q.requirement_number, a.asset_tag from public.maintenance_requirements q join public.maintenance_requirement_revisions v on v.id = q.current_revision_id
           join public.assets a on a.id = q.asset_id
           where a.facility_id = fac and v.title ilike 'Annual service and oil/insulation tests%' order by q.requirement_number loop
    if exists(select 1 from public.maintenance_checklist_items where requirement_id = r.id and active and label like 'Resin surfaces of HV and LV windings%') then
      insert into cr_done values (r.requirement_number, r.asset_tag, 0, 0, 'already has the cast-resin checklist - left alone'); continue; end if;
    n_rem := 0; n_add := 0;
    for i in select * from public.maintenance_checklist_items where requirement_id = r.id and active order by position loop
      res := public.save_checklist_item(r.id, i.id, i.section, i.label, i.reading_unit, i.reading_min, i.reading_max, i.guide, i.position, false);
      if not coalesce((res ->> 'ok')::boolean, false) then raise exception '% remove "%": %; nothing changed', r.requirement_number, i.label, res ->> 'message'; end if;
      n_rem := n_rem + 1;
    end loop;
    for i in select * from cr_items order by pos loop
      res := public.save_checklist_item(r.id, null, i.section, i.label, i.unit, i.mn, i.mx, i.guide, 1000 + i.pos, true);
      if not coalesce((res ->> 'ok')::boolean, false) then raise exception '% add "%": %; nothing changed', r.requirement_number, i.label, res ->> 'message'; end if;
      n_add := n_add + 1;
    end loop;
    insert into cr_done values (r.requirement_number, r.asset_tag, n_rem, n_add, 'oil-filled items removed, cast-resin checklist added');
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select requirement, asset, removed, added, note from cr_done order by requirement;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
