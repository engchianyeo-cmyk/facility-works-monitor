\set ON_ERROR_STOP on
-- M41 stage 1: the duty roster (four crews, 12-hour shifts, 2 days 2 nights 4 off, monthly pair rotation). Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Shift roster regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d430000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
-- 1 super-administrator, 2 facility manager, 11-14 supervisors, 21-28 technicians, 30 a technician of another facility
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m41.'||n||'@example.test',jsonb_build_object('display_name','M41 '||role||' '||n)
from (select 'administrator' role,1 n union all select 'facility_manager',2 union all select 'supervisor',g from generate_series(11,14) g
      union all select 'technician',g from generate_series(21,28) g union all select 'technician',30) a;
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=case when n=1 then 'administrator' when n=2 then 'facility_manager' when n between 11 and 14 then 'supervisor' else 'technician' end,
  is_active=true,password_change_required=false, trade_discipline=case when n>=21 then 'M&E' end
from (select pg_temp.u(n) id, n from (select 1 n union all select 2 union all select generate_series(11,14) union all select generate_series(21,28) union all select 30) x) a where p.id=a.id;
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M41-F','M41 Facility',true),(pg_temp.u(102),'M41-G','M41 Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101), pg_temp.u(n), case when n=2 then 'facility_manager' when n between 11 and 14 then 'supervisor' else 'technician' end, pg_temp.u(1)
from (select 2 n union all select generate_series(11,14) union all select generate_series(21,28)) x;
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values (pg_temp.u(102),pg_temp.u(30),'technician',pg_temp.u(1));

-- Set up: a Supervisor may not; the Facility Manager may; only this facility's people.
select pg_temp.act(pg_temp.u(11));
select pg_temp.assert_true((public.set_facility_roster(pg_temp.u(101),'2026-11-30',array[pg_temp.u(11),pg_temp.u(12),pg_temp.u(13),pg_temp.u(14)],array(select pg_temp.u(g) from generate_series(21,28) g),'Trial roster')->>'code')='ACCESS_DENIED','a Supervisor does not set up the roster');
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((public.set_facility_roster(pg_temp.u(101),'2026-11-30',array[pg_temp.u(11),pg_temp.u(12),pg_temp.u(13),pg_temp.u(14)],array[pg_temp.u(21),pg_temp.u(30),pg_temp.u(22),pg_temp.u(23),pg_temp.u(24),pg_temp.u(25),pg_temp.u(26),pg_temp.u(27)],'Trial roster')->>'code')='INVALID_REFERENCE','only this facility''s Technicians');
select pg_temp.assert_true((public.set_facility_roster(pg_temp.u(101),'2026-11-30',array[pg_temp.u(11),pg_temp.u(12),pg_temp.u(13),pg_temp.u(14)],array(select pg_temp.u(g) from generate_series(21,27) g),'Seven')->>'message') like '%eight Technicians%','the automatic roster needs eight Technicians');
select pg_temp.assert_true((public.set_facility_roster(pg_temp.u(101),'2026-11-30',array[pg_temp.u(11),pg_temp.u(12),pg_temp.u(13),pg_temp.u(14)],array(select pg_temp.u(g) from generate_series(21,28) g),'Trial roster: 4 crews, 8 Technicians')->>'ok')::boolean,'the Facility Manager sets up the roster');

-- Every day and every night exactly one crew; each crew works 2 days, 2 nights, then 4 off.
select pg_temp.assert_true((select bool_and(public.roster_crew_on(pg_temp.u(101), d::date, 'day') is not null and public.roster_crew_on(pg_temp.u(101), d::date, 'night') is not null
  and public.roster_crew_on(pg_temp.u(101), d::date, 'day') <> public.roster_crew_on(pg_temp.u(101), d::date, 'night')) from generate_series(date '2026-11-20', date '2027-02-28', interval '1 day') d),'one crew by day and another by night, every date');
select pg_temp.assert_true((select string_agg(coalesce(case when public.roster_crew_on(pg_temp.u(101), d::date,'day')=0 then 'D' when public.roster_crew_on(pg_temp.u(101), d::date,'night')=0 then 'N' end,'-'),'' order by d)
  from generate_series(date '2026-11-30', date '2026-12-15', interval '1 day') d)='DDNN----DDNN----','crew A: 2 days, 2 nights, 4 off');
-- Pairs: month one in order; over seven months every two Technicians work together exactly once.
select pg_temp.assert_true((select technician_a=pg_temp.u(21) and technician_b=pg_temp.u(28) from public.roster_pairs(pg_temp.u(101),'2026-11-01') where crew_position=0),'first month: Technician 1 with Technician 8 in crew A');
select pg_temp.assert_true((select count(distinct least(technician_a,technician_b)::text||greatest(technician_a,technician_b)::text) from generate_series(date '2026-11-01', date '2027-05-01', interval '1 month') m, public.roster_pairs(pg_temp.u(101), m::date))=28,'in seven months all 28 pairs work together once');
select pg_temp.assert_true((select count(distinct least(technician_a,technician_b)::text||greatest(technician_a,technician_b)::text) from public.roster_pairs(pg_temp.u(101),'2026-12-01'))=4,'each month four different pairs');
select pg_temp.assert_true((select count(distinct public.roster_pair_month(pg_temp.u(101), 0, d::date)) from generate_series(date '2026-11-30', date '2026-12-03', interval '1 day') d)=1
  and public.roster_pair_month(pg_temp.u(101), 0, '2026-12-03')='2026-11-01','a crew keeps its pair for the whole stint, across a month end');
select pg_temp.assert_true(public.roster_pair_month(pg_temp.u(101), 0, '2026-12-08')='2026-12-01','the next stint takes the new month''s pairs');

-- On duty: 30 Nov 08:00 is crew A's day shift with Supervisor 11; 30 Nov 20:00 is the night shift; 1 Dec 06:00 is still it.
select pg_temp.act(pg_temp.u(25));
select public.roster_on_duty(pg_temp.u(101), '2026-11-30 08:00+08') as now1 \gset
select pg_temp.assert_true((:'now1')::jsonb->>'shift'='day' and (:'now1')::jsonb->>'crew'='A' and ((:'now1')::jsonb#>>'{supervisor,id}')::uuid=pg_temp.u(11) and jsonb_array_length((:'now1')::jsonb->'technicians')=2,'a Technician sees the day crew on duty: '||:'now1');
select public.roster_on_duty(pg_temp.u(101), '2026-11-30 20:00+08') as now2 \gset
select public.roster_on_duty(pg_temp.u(101), '2026-12-01 06:00+08') as now3 \gset
select pg_temp.assert_true((:'now2')::jsonb->>'shift'='night' and (:'now2')::jsonb->>'crew'=(:'now3')::jsonb->>'crew' and (:'now3')::jsonb->>'shift_date'='2026-11-30','the night shift runs past midnight');
select pg_temp.assert_true((:'now1')::jsonb#>>'{next,crew}'=(:'now2')::jsonb->>'crew','the next shift is shown');
-- Look-ahead: a Technician about a month, a manager six months; another facility''s Technician nothing.
select pg_temp.assert_true((select max(shift_date) from public.roster_period(pg_temp.u(101), (now() at time zone 'Asia/Singapore')::date, 42))<=(now() at time zone 'Asia/Singapore')::date+31,'a Technician sees about a month ahead');
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((select count(*) from public.roster_period(pg_temp.u(101), (now() at time zone 'Asia/Singapore')::date+150, 7))=14,'the Facility Manager sees five months ahead');
select pg_temp.act(pg_temp.u(30));
select pg_temp.assert_true(public.roster_on_duty(pg_temp.u(101)) is null and not exists(select 1 from public.roster_period(pg_temp.u(101), current_date, 7)),'another facility''s Technician sees nothing');
select pg_temp.assert_true(not has_function_privilege('authenticated','public.roster_pairs(uuid,date)','execute'),'the internal pieces are not called directly');

-- Manual roster and shifts set by hand (owner, 29 Nov 2026 21:39).
select (now() at time zone 'Asia/Singapore')::date as today \gset
select pg_temp.act(pg_temp.u(11));
select pg_temp.assert_true((public.set_roster_mode(pg_temp.u(101),'manual','Try manual')->>'code')='ACCESS_DENIED','a Supervisor does not change the roster mode');
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date+3,'day',pg_temp.u(12),array[pg_temp.u(21),pg_temp.u(22)],'Swap')->>'code')='ACCESS_DENIED','a Supervisor does not assign shifts');
select pg_temp.act(pg_temp.u(2));
-- The crew generated for that day shift is never on the shifts next to it; the test reuses its people in another order.
select supervisor_id as sup, technician_ids[1] as ta, technician_ids[2] as tb from public.roster_period(pg_temp.u(101),:'today'::date+3,1) where kind='day' \gset
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date+3,'day',:'sup',array[:'tb'::uuid,:'ta'::uuid],'Cover for training')->>'ok')::boolean,'the Facility Manager sets one shift by hand');
select pg_temp.assert_true((select source='by_hand' and technician_ids=array[:'tb'::uuid,:'ta'::uuid] and supervisor_id=:'sup' from public.roster_period(pg_temp.u(101),:'today'::date+3,1) where kind='day'),'the hand-set shift wins over the generated one');
select pg_temp.assert_true((select source from public.roster_period(pg_temp.u(101),:'today'::date+4,1) where kind='day')='automatic','other shifts stay automatic');
select supervisor_id as nsup from public.roster_period(pg_temp.u(101),:'today'::date+3,1) where kind='night' \gset
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date+3,'night',:'nsup',array[:'ta'::uuid],'Cover')->>'message') like '%back to back%','no one works two shifts back to back');
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date+5,'day',pg_temp.u(13),array[pg_temp.u(30)],'Cover')->>'code')='INVALID_REFERENCE','only this facility''s Technicians');
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date-2,'day',pg_temp.u(13),array[pg_temp.u(24)],'Late fix')->>'message') like '%over%','a past shift cannot be changed');
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date+5,'day',pg_temp.u(13),array[pg_temp.u(24),pg_temp.u(25),pg_temp.u(26)],'Too many')->>'message') like '%one or two%','at most two Technicians a shift');
select public.set_roster_mode(pg_temp.u(101),'manual','Facility Manager runs the shifts') as manual \gset
select pg_temp.assert_true((:'manual')::jsonb->>'ok'='true' and ((:'manual')::jsonb->>'shifts')::int >= 100,'to Manual: the next eight weeks are copied as the starting point: '||:'manual');
select pg_temp.assert_true((select bool_and(source='by_hand') from public.roster_period(pg_temp.u(101),:'today'::date+1,40)),'in Manual every coming shift is set by hand');
select pg_temp.assert_true((select bool_and(source='unassigned') from public.roster_period(pg_temp.u(101),:'today'::date+70,7)),'beyond eight weeks Manual shifts wait to be assigned');
select pg_temp.assert_true((select technician_ids=array[:'tb'::uuid,:'ta'::uuid] from public.roster_period(pg_temp.u(101),:'today'::date+3,1) where kind='day'),'the earlier hand-set shift is kept');
select pg_temp.assert_true((public.assign_roster_shift(pg_temp.u(101),:'today'::date+6,'night',null,null,'Not needed')->>'cleared')='true','a shift set by hand can be cleared');
select pg_temp.assert_true((select source from public.roster_period(pg_temp.u(101),:'today'::date+6,1) where kind='night')='unassigned','in Manual a cleared shift is unassigned');
select pg_temp.assert_true((public.set_roster_mode(pg_temp.u(101),'automatic','Back to FMWorks')->>'ok')::boolean,'back to Automatic');
select pg_temp.assert_true((select bool_and(source='automatic') from public.roster_period(pg_temp.u(101),:'today'::date+1,40)),'back to Automatic: FMWorks takes over the coming shifts');
select pg_temp.assert_true((select count(*) from public.roster_shift_assignments where facility_id=pg_temp.u(101) and not active)>=100,'hand-set shifts are ended, kept on record');
select pg_temp.act(pg_temp.u(1));
select pg_temp.assert_true((public.set_roster_mode(pg_temp.u(102),'automatic','Start')->>'message') like '%crews first%','Automatic needs crews');
select pg_temp.assert_true((public.set_roster_mode(pg_temp.u(102),'manual','Start-up facility, roster by hand')->>'ok')::boolean,'a facility without crews can go Manual');
select pg_temp.assert_true((select count(*)=14 and bool_and(source='unassigned') from public.roster_period(pg_temp.u(102),:'today'::date,7)),'its shifts then wait to be assigned');
select 'shift_roster tests passed' as result;
rollback;
