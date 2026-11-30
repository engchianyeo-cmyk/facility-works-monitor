-- One-off Preview UAT data (owner, 30 Nov 2026 19:31): Facility 2's full room list for "Area / room of the work".
-- Owner: "the pull-down menu does not indicate all the rooms, e.g. Chiller Room 1". The rooms below are the room
-- schedules of drawings PB-101 (Level 1), PB-102 (Level 1 mezzanine), PB-103 (Level 2), PB-104 (Level 2 mezzanine)
-- and PB-105 (Roof), Revision P3. Codes use a dash for the drawing's dot (2.07 -> 2-07), as area codes allow
-- letters, numbers and dashes only. Stairs and lifts C1-C7 run through every storey and are listed once.
-- Through the app's own function (admin_add_facility_area), as the Super-Administrator (engchian.yeo@gmail.com);
-- audited. Adds only rooms whose code, or name, is not already there, so running it twice changes nothing.
-- Pins on the drawings are not placed: the Technician marks the spot on the Work Order, or the Facility Administrator
-- places the area later (Facilities > area > drawing).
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

create temp table f2_rooms(ord int, code text, name text, level text) on commit drop;
insert into f2_rooms values
 -- PB-101 Level 1
 (101,'1-01','Aircon Warehouse 1-1 (15-25 °C)','1st Storey'),
 (102,'1-02','Aircon Warehouse 1-2 (15-25 °C)','1st Storey'),
 (103,'1-03','Non-aircon Warehouse','1st Storey'),
 (104,'1-04','Battery Charging Room (forklifts)','1st Storey'),
 (105,'1-05','Dispatch Cages','1st Storey'),
 (106,'1-06','Conveyor & Dispatch Marshalling','1st Storey'),
 (107,'1-07','Disposal (destruction cage)','1st Storey'),
 (108,'1-08','Receiving Office','1st Storey'),
 (109,'1-09','Quarantine Cage & Sampling Booth','1st Storey'),
 (110,'1-10','Aircon Receiving Area','1st Storey'),
 (111,'1-11','Non-aircon Receiving Area','1st Storey'),
 (112,'1-12','Returns Warehouse','1st Storey'),
 (113,'1-13','Main LV Switch Room & Substation','1st Storey'),
 (114,'1-14','Car Park, lower 1st storey','1st Storey'),
 (115,'1-15','Visitor Meeting Rooms (2)','1st Storey'),
 (116,'1-16','Security & CCTV Control Room','1st Storey'),
 (117,'1-17','Main Reception & Lobby','1st Storey'),
 (118,'1-18','Warehouse Toilets (L1)','1st Storey'),
 (119,'1-19','Car Park Entry Ramp (2-way)','1st Storey'),
 (120,'1-20','Car Park Aisle','1st Storey'),
 (121,'1-21','Central Plant Room (chillers, pumps)','1st Storey'),
 -- PB-102 Level 1 mezzanine
 (201,'M1-01','Equipment Store','1st Storey mezzanine'),
 (202,'M1-02','Packaging Materials Store','1st Storey mezzanine'),
 (203,'M1-03','Gold Room (high-value goods)','1st Storey mezzanine'),
 (204,'M1-04','Warehouse Office & Facility Control','1st Storey mezzanine'),
 (205,'M1-05','Mezzanine Corridor','1st Storey mezzanine'),
 (206,'M1-06','Redressing Room','1st Storey mezzanine'),
 (207,'M1-07','Controlled Drugs Anteroom','1st Storey mezzanine'),
 (208,'M1-08','Controlled Drugs Vault','1st Storey mezzanine'),
 (209,'M1-09','AHU Room 1 (warehouses)','1st Storey mezzanine'),
 (210,'M1-10','Locker & Changing Rooms (M/F)','1st Storey mezzanine'),
 (211,'M1-11','Toilets (L1 mezzanine)','1st Storey mezzanine'),
 (212,'M1-12','AHU Room 2 (offices)','1st Storey mezzanine'),
 (213,'M1-13','Maintenance Room (FM workshop)','1st Storey mezzanine'),
 (214,'M1-19','Server Room (gas suppression)','1st Storey mezzanine'),
 (215,'M1-20','Prayer Room (with ablution)','1st Storey mezzanine'),
 -- PB-103 Level 2
 (301,'2-01','Aircon Warehouse 2-1 (15-25 °C)','2nd Storey'),
 (302,'2-02','Aircon Warehouse 2-2 (15-25 °C)','2nd Storey'),
 (303,'2-03','Truck Apron Deck (via ramp)','2nd Storey'),
 (304,'2-04','Truck Docks D1-D8 (levellers)','2nd Storey'),
 (305,'2-05','Receiving Area (L2)','2nd Storey'),
 (306,'2-06','QC Check & Packing','2nd Storey'),
 (307,'2-07','Chiller Room 1 (2-8 °C)','2nd Storey'),
 (308,'2-08','Chiller Room 2 (2-8 °C)','2nd Storey'),
 (309,'2-09','Chiller Room 3 (2-8 °C)','2nd Storey'),
 (310,'2-10','Freezer (-20 °C)','2nd Storey'),
 (311,'2-11','Cold-chain Anteroom','2nd Storey'),
 (312,'2-12','General Management Office (incl. Finance, HR)','2nd Storey'),
 (313,'2-13','Meeting Rooms (20 and 10 pax)','2nd Storey'),
 (314,'2-14','Office Toilets & Pantry','2nd Storey'),
 (315,'2-15','Document & Records Archive','2nd Storey'),
 (316,'2-16','Warehouse Toilets (L2)','2nd Storey'),
 (317,'2-17','Dispatch Marshalling & Lift Lobby','2nd Storey'),
 (318,'2-18','Dock Strip (east)','2nd Storey'),
 -- PB-104 Level 2 mezzanine
 (401,'M2-01','Changing Rooms (M/F, lockers)','2nd Storey mezzanine'),
 (402,'M2-02','Toilets (M/F, L2 mezzanine)','2nd Storey mezzanine'),
 (403,'M2-03','Hand Wash & Gowning (in)','2nd Storey mezzanine'),
 (404,'M2-04','Degowning & Soiled Garments (out)','2nd Storey mezzanine'),
 (405,'M2-05','Equipment Wash Room','2nd Storey mezzanine'),
 (406,'M2-06','Clean Equipment Store','2nd Storey mezzanine'),
 (407,'M2-07','Dispensing / Weighing','2nd Storey mezzanine'),
 (408,'M2-08','Material Airlock MAL-1 (in)','2nd Storey mezzanine'),
 (409,'M2-09','Material Airlock MAL-2 (out)','2nd Storey mezzanine'),
 (410,'M2-10','Service Corridor (materials)','2nd Storey mezzanine'),
 (411,'M2-11','GMP Corridor (Grade D)','2nd Storey mezzanine'),
 (412,'M2-12','Redressing & Secondary Packaging','2nd Storey mezzanine'),
 (413,'M2-13','Tableting & Blister Packing','2nd Storey mezzanine'),
 (414,'M2-14','Syrup Coating & Panning','2nd Storey mezzanine'),
 (415,'M2-15','Sample / Pilot Production','2nd Storey mezzanine'),
 (416,'M2-16','In-process Control (IPC)','2nd Storey mezzanine'),
 (417,'M2-17','Lift Lobby (L2 mezzanine)','2nd Storey mezzanine'),
 (418,'M2-18','QC Office','2nd Storey mezzanine'),
 (419,'M2-19','Cytotoxic Store & Anteroom','2nd Storey mezzanine'),
 (420,'M2-20','Lab Corridor','2nd Storey mezzanine'),
 (421,'M2-21','QA/QC Laboratory','2nd Storey mezzanine'),
 (422,'M2-22','R&D Laboratory','2nd Storey mezzanine'),
 (423,'M2-23','Lab Changing & PPE','2nd Storey mezzanine'),
 (424,'M2-24','Lab Toilets','2nd Storey mezzanine'),
 (425,'M2-25','Glassware Wash & Lab Store','2nd Storey mezzanine'),
 (426,'M2-26','Sample Retention Store','2nd Storey mezzanine'),
 (427,'M2-27','AHU Room (GMP suite and labs)','2nd Storey mezzanine'),
 (428,'M2-28','Purified Water Plant','2nd Storey mezzanine'),
 (429,'M2-29','Visitor Link','2nd Storey mezzanine'),
 (430,'M2-30','Training Room','2nd Storey mezzanine'),
 (431,'M2-31','First Aid Room','2nd Storey mezzanine'),
 (432,'M2-32','Staff Pantry & Canteen','2nd Storey mezzanine'),
 (433,'M2-33','AHU Room 3 (warehouses)','2nd Storey mezzanine'),
 (434,'M2-34','Viewing Gallery (visitors and auditors)','2nd Storey mezzanine'),
 -- PB-105 Roof
 (501,'R-01','Solar PV Array (west roof)','Roof'),
 (502,'R-02','Solar PV Array (east roof)','Roof'),
 (503,'R-03','Cooling Towers CT-1 to CT-3','Roof'),
 (504,'R-04','Cold-room Condensing Units','Roof'),
 (505,'R-05','Exhaust Fans & Dust Collector','Roof'),
 (506,'R-06','Lab Exhaust Fans EF-L1 to EF-L3','Roof'),
 (507,'R-07','PV Robot Store & Trolley Bay','Roof'),
 -- Stairs and lifts (every storey)
 (601,'C1','Stair ST4 & Cargo Lift 1','All storeys'),
 (602,'C2','Stair ST6 & Cargo Lift 2','All storeys'),
 (603,'C3','Stair ST7 & Service Risers','All storeys'),
 (604,'C4','Escape Stair ST1','All storeys'),
 (605,'C5','Escape Stair ST2','All storeys'),
 (606,'C6','Escape Stair ST3','All storeys'),
 (607,'C7','Office Lift & Stair','All storeys');

do $m$
declare admin uuid; fac uuid; r record; res jsonb; added int := 0; kept int := 0; failures text := '';
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for r in select * from f2_rooms order by ord loop
    if exists(select 1 from public.facility_areas a where a.facility_id = fac and (a.area_code = r.code or lower(a.name) = lower(r.name))) then kept := kept + 1; continue; end if;
    res := public.admin_add_facility_area(fac, r.code, r.name, r.level);
    if coalesce((res ->> 'ok')::boolean, false) then added := added + 1;
    else failures := failures || format(E'\n  %s %s: %s', r.code, r.name, res ->> 'message'); end if;
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  if failures <> '' then raise exception 'Not all rooms could be added, nothing changed:%', failures; end if;
  perform set_config('fmw.summary', format('Facility 2: %s rooms added, %s already there (left as they are)', added, kept), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
select a.level, a.area_code, a.name, a.active from public.facility_areas a
where a.facility_id = nullif(current_setting('fmw.fac2'), '')::uuid order by a.level nulls last, a.area_code;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
