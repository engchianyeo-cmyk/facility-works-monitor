\set ON_ERROR_STOP on
-- M43: leave and swap requests, shift handover, the duty crew called for an emergency. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Shift duties regression: %',message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d440000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
-- 1 super-administrator, 2 facility manager, 11-14 supervisors, 21-28 technicians, 30 a technician of another facility
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'m43.'||n||'@example.test',jsonb_build_object('display_name','M43 '||role||' '||n)
from (select 'administrator' role,1 n union all select 'facility_manager',2 union all select 'supervisor',g from generate_series(11,14) g
      union all select 'technician',g from generate_series(21,28) g union all select 'technician',30) a;
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=case when n=1 then 'administrator' when n=2 then 'facility_manager' when n between 11 and 14 then 'supervisor' else 'technician' end,
  is_active=true,password_change_required=false, trade_discipline=case when n>=21 then 'M&E' end
from (select pg_temp.u(n) id, n from (select 1 n union all select 2 union all select generate_series(11,14) union all select generate_series(21,28) union all select 30) x) a where p.id=a.id;
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'M43-F','M43 Facility',true),(pg_temp.u(102),'M43-G','M43 Other',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by)
select pg_temp.u(101), pg_temp.u(n), case when n=2 then 'facility_manager' when n between 11 and 14 then 'supervisor' else 'technician' end, pg_temp.u(1)
from (select 2 n union all select generate_series(11,14) union all select generate_series(21,28)) x;
select pg_temp.act(pg_temp.u(2));
select public.set_facility_roster(pg_temp.u(101), public.pm_business_date(), array[pg_temp.u(11),pg_temp.u(12),pg_temp.u(13),pg_temp.u(14)], array(select pg_temp.u(g) from generate_series(21,28) g), 'M43 test roster') as setup \gset

-- A future shift of Technician 21 (at least two days ahead) and a colleague not on it.
select d.d as sdate, k.k as skind from generate_series(public.pm_business_date()+2, public.pm_business_date()+20, interval '1 day') d(d), (values ('day'),('night')) k(k),
  lateral public.roster_shift(pg_temp.u(101), d.d::date, k.k) s where pg_temp.u(21) = any(s.technician_ids) order by d.d, k.k desc limit 1 \gset
select t as partner from unnest(array(select pg_temp.u(g) from generate_series(22,28) g)) t, lateral public.roster_shift(pg_temp.u(101), :'sdate'::date, :'skind') s
  where not (t = any(s.technician_ids)) limit 1 \gset
select set_config('m43.d', :'sdate', true), set_config('m43.k', :'skind', true), set_config('m43.p', :'partner', true);

-- 1. Requests: only for one's own shifts; 24 hours ahead; a swap names a colleague, who must agree; then approval.
select pg_temp.act(pg_temp.u(22));
select pg_temp.assert_true((public.request_shift_change(pg_temp.u(101), current_setting('m43.d')::date, current_setting('m43.k'), 'leave', null, 'Not my shift')->>'code')='ACCESS_DENIED'
  or (select pg_temp.u(22) = any(technician_ids) from public.roster_shift(pg_temp.u(101), current_setting('m43.d')::date, current_setting('m43.k'))),'only one''s own shift');
select pg_temp.act(pg_temp.u(21));
select pg_temp.assert_true((public.request_shift_change(pg_temp.u(101), current_setting('m43.d')::date, current_setting('m43.k'), 'swap', null, 'Family event')->>'message') like '%Name the colleague%','a swap names the colleague');
select public.request_shift_change(pg_temp.u(101), current_setting('m43.d')::date, current_setting('m43.k'), 'swap', current_setting('m43.p')::uuid, 'Family event') as req \gset
select pg_temp.assert_true((:'req')::jsonb->>'status'='awaiting_partner','the swap waits for the colleague: '||:'req');
select set_config('m43.r', (:'req')::jsonb->>'request_id', true);
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where event_type='roster_change_requested' and recipient_profile_id=current_setting('m43.p')::uuid),'the colleague is told');
select pg_temp.assert_true((public.request_shift_change(pg_temp.u(101), current_setting('m43.d')::date, current_setting('m43.k'), 'leave', null, 'Again')->>'message') like '%already have a request%','one open request per shift');
select pg_temp.assert_true((public.respond_shift_change(current_setting('m43.r')::uuid, true, null)->>'code')='ACCESS_DENIED','the requester does not answer for the colleague');
select pg_temp.act(current_setting('m43.p')::uuid);
select pg_temp.assert_true((public.respond_shift_change(current_setting('m43.r')::uuid, true, 'Fine')->>'status')='awaiting_approval','the colleague agrees');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where event_type='roster_change_requested' and recipient_profile_id=pg_temp.u(2)),'the Facility Manager is asked to approve');
select pg_temp.assert_true((public.decide_shift_change(current_setting('m43.r')::uuid, true, null)->>'code')='ACCESS_DENIED','a Technician does not approve');
select pg_temp.act(pg_temp.u(14));
select public.decide_shift_change(current_setting('m43.r')::uuid, true, null) as dec \gset
select pg_temp.assert_true((:'dec')::jsonb->>'status'='approved','a Supervisor approves a Technician''s swap: '||:'dec');
select pg_temp.assert_true((select source='by_hand' and current_setting('m43.p')::uuid = any(technician_ids) and not (pg_temp.u(21) = any(technician_ids))
  from public.roster_shift(pg_temp.u(101), current_setting('m43.d')::date, current_setting('m43.k'))),'the shift now has the colleague instead');
select pg_temp.assert_true((select count(*) from public.notification_outbox where event_type='roster_change_decided')=2,'both are told');

-- A Supervisor's leave is decided by the Facility Manager, with a reason when rejected; a request can be withdrawn.
select d.d as sd2, k.k as sk2 from generate_series(public.pm_business_date()+2, public.pm_business_date()+20, interval '1 day') d(d), (values ('day'),('night')) k(k),
  lateral public.roster_shift(pg_temp.u(101), d.d::date, k.k) s where s.supervisor_id = pg_temp.u(12) order by d.d limit 1 \gset
select pg_temp.act(pg_temp.u(12));
select public.request_shift_change(pg_temp.u(101), :'sd2'::date, :'sk2', 'leave', null, 'Medical appointment') as req2 \gset
select set_config('m43.r2', (:'req2')::jsonb->>'request_id', true);
select pg_temp.act(pg_temp.u(13));
select pg_temp.assert_true((public.decide_shift_change(current_setting('m43.r2')::uuid, true, null)->>'code')='ACCESS_DENIED','another Supervisor does not decide a Supervisor''s leave');
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((public.decide_shift_change(current_setting('m43.r2')::uuid, false, '')->>'code')='VALIDATION_ERROR','a rejection needs a reason');
select pg_temp.assert_true((public.decide_shift_change(current_setting('m43.r2')::uuid, false, 'Audit that day; please swap instead')->>'status')='rejected','the Facility Manager rejects with a reason');
select pg_temp.act(pg_temp.u(12));
select public.request_shift_change(pg_temp.u(101), :'sd2'::date, :'sk2', 'leave', null, 'Second try') as req3 \gset
select pg_temp.assert_true((public.withdraw_shift_change(((:'req3')::jsonb->>'request_id')::uuid)->>'ok')::boolean,'the requester withdraws');

-- Too late: a shift starting within 24 hours.
insert into public.roster_shift_assignments(facility_id, shift_date, kind, supervisor_id, technician_ids, reason, set_by)
values (pg_temp.u(101), public.pm_business_date(), 'night', pg_temp.u(11), array[pg_temp.u(28)], 'test', pg_temp.u(2))
on conflict do nothing;
update public.roster_shift_assignments set active=false where facility_id=pg_temp.u(101) and shift_date=public.pm_business_date() and kind='night' and not (pg_temp.u(28) = any(technician_ids)) and active;
select pg_temp.act(pg_temp.u(28));
select pg_temp.assert_true((public.request_shift_change(pg_temp.u(101), public.pm_business_date(), 'night', 'leave', null, 'Sick')->>'code')='TOO_LATE','at least 24 hours ahead');

-- 2. Handover: a job in progress with Technician 21.
select pg_temp.act(pg_temp.u(21));
select public.create_work_order(jsonb_build_object('title','M43 pump seal leak','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo \gset
select set_config('m43.w', (:'wo')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set status='in_progress', assigned_at=now()-interval '2 days' where id=current_setting('m43.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(22));
select pg_temp.assert_true((public.handover_work_order(current_setting('m43.w')::uuid, pg_temp.u(24), 'x y z')->>'code')='ACCESS_DENIED','only the Lead Technician hands over');
select pg_temp.act(pg_temp.u(21));
select pg_temp.assert_true((public.handover_work_order(current_setting('m43.w')::uuid, pg_temp.u(24), '')->>'code')='VALIDATION_ERROR','a handover note is required');
select public.handover_work_order(current_setting('m43.w')::uuid, pg_temp.u(24), 'Seal replaced, pressure test left; isolate pump P-2 first') as ho \gset
select set_config('m43.h', (:'ho')::jsonb->>'handover_id', true);
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where event_type='work_order_handover_offered' and recipient_profile_id=pg_temp.u(24)),'the receiver is told');
select pg_temp.act(pg_temp.u(25));
select pg_temp.assert_true((public.accept_work_order_handover(current_setting('m43.h')::uuid)->>'code')='ACCESS_DENIED','only the receiver accepts');
select pg_temp.act(pg_temp.u(24));
select pg_temp.assert_true((public.accept_work_order_handover(current_setting('m43.h')::uuid)->>'ok')::boolean,'the receiver accepts');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(24) from public.work_orders where id=current_setting('m43.w')::uuid)
  and exists(select 1 from public.work_order_handovers where id=current_setting('m43.h')::uuid and status='accepted' and accepted_at is not null),'the job and the log follow the handover');

-- F2-69 (owner, 8 Dec 2026): a job that has started stays with its Lead Technician at the shift change.
select technician_ids as duty from public.roster_shift(pg_temp.u(101), (select shift_date from public.roster_shift_of(pg_temp.u(101), now())), (select kind from public.roster_shift_of(pg_temp.u(101), now()))) \gset
select t as offduty from unnest(array(select pg_temp.u(g) from generate_series(21,28) g)) t where not (t = any(:'duty'::uuid[])) limit 1 \gset
set local session_replication_role = replica;
update public.work_orders set status='in_progress', assigned_technician_id=:'offduty'::uuid, started_at=now()-interval '1 day', assigned_at=now()-interval '2 days' where id=current_setting('m43.w')::uuid;
update public.work_order_handovers set handed_at=now()-interval '2 days' where work_order_id=current_setting('m43.w')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(11));
select public.roster_auto_handover(pg_temp.u(101)) as auto1 \gset
select pg_temp.assert_true(((:'auto1')::jsonb->>'handed_over')::int=0 and (select assigned_technician_id=:'offduty'::uuid from public.work_orders where id=current_setting('m43.w')::uuid),'a started job stays with its Technician: '||:'auto1');

-- A job not yet started still follows the incoming duty Technician.
select pg_temp.act(pg_temp.u(21));
select public.create_work_order(jsonb_build_object('title','M43 job not started','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo3 \gset
select set_config('m43.w3', (:'wo3')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set status='assigned', assigned_technician_id=:'offduty'::uuid, started_at=null, assigned_at=now()-interval '2 days' where id=current_setting('m43.w3')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(11));
select public.roster_auto_handover(pg_temp.u(101)) as auto2 \gset
select pg_temp.assert_true(((:'auto2')::jsonb->>'handed_over')::int=1 and (select assigned_technician_id = any(:'duty'::uuid[]) from public.work_orders where id=current_setting('m43.w3')::uuid),'a job not yet started goes to the duty Technician: '||:'auto2');
select pg_temp.assert_true(exists(select 1 from public.work_order_handovers where work_order_id=current_setting('m43.w3')::uuid and kind='automatic' and status='accepted' and note like 'Not started yet.%'),'logged as automatic and not started');
select pg_temp.assert_true(((public.roster_auto_handover(pg_temp.u(101)))->>'handed_over')::int=0,'once per shift');
-- F2-82 (owner, 10 Dec 2026, found by release:verify at 22:12): the only Technician on duty is the job's own
-- Checking Technician. The job still moves to him (it must not wait with someone off duty), and he cannot stay his
-- own checker: the Checking Technician is named again.
select set_config('m43.sd', (select shift_date::text from public.roster_shift_of(pg_temp.u(101), now())), true);
select set_config('m43.sk', (select kind from public.roster_shift_of(pg_temp.u(101), now())), true);
select case when exists(select 1 from public.roster_shift_assignments where facility_id=pg_temp.u(101) and shift_date=current_setting('m43.sd')::date and kind=current_setting('m43.sk')) then '1' else '0' end as had \gset
select set_config('m43.had', :'had', true);
update public.roster_shift_assignments set technician_ids = array[pg_temp.u(28)], active = true
 where facility_id=pg_temp.u(101) and shift_date=current_setting('m43.sd')::date and kind=current_setting('m43.sk');
insert into public.roster_shift_assignments(facility_id, shift_date, kind, supervisor_id, technician_ids, reason, set_by)
select pg_temp.u(101), current_setting('m43.sd')::date, current_setting('m43.sk'), pg_temp.u(11), array[pg_temp.u(28)], 'F2-82 test', pg_temp.u(2)
 where not exists(select 1 from public.roster_shift_assignments where facility_id=pg_temp.u(101) and shift_date=current_setting('m43.sd')::date and kind=current_setting('m43.sk'));
select pg_temp.act(pg_temp.u(21));
select public.create_work_order(jsonb_build_object('title','M43 F2-82 job','location','Pump room','facility_id',pg_temp.u(101),'priority','high')) as wo4 \gset
select set_config('m43.w4', (:'wo4')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set status='assigned', assigned_technician_id=pg_temp.u(21), second_technician_id=pg_temp.u(28), started_at=null, assigned_at=now()-interval '2 days' where id=current_setting('m43.w4')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(11));
select public.roster_auto_handover(pg_temp.u(101)) as auto4 \gset
select pg_temp.assert_true(((:'auto4')::jsonb->>'handed_over')::int=1,'F2-82 the job moves to the only duty Technician: '||:'auto4');
select pg_temp.assert_true((select assigned_technician_id=pg_temp.u(28) and second_technician_id is distinct from pg_temp.u(28) from public.work_orders where id=current_setting('m43.w4')::uuid),'F2-82 the duty Technician is the Lead, never his own Checking Technician');
delete from public.roster_shift_assignments where facility_id=pg_temp.u(101) and shift_date=current_setting('m43.sd')::date and kind=current_setting('m43.sk') and current_setting('m43.had')='0';
set local session_replication_role = replica;
update public.work_orders set status='in_progress' where id=current_setting('m43.w4')::uuid;
set local session_replication_role = origin;

select pg_temp.act(pg_temp.u(30));
select pg_temp.assert_true(((public.roster_auto_handover(pg_temp.u(101)))->>'ok')::boolean is false,'another facility''s staff cannot run it');

-- 3. An emergency calls the duty crew first.
select pg_temp.act(pg_temp.u(11));
select public.create_incident(jsonb_build_object('incident_type','flood','severity','emergency','location','Pump room','description','Water on floor','facility_id',pg_temp.u(101))) as inc \gset
select pg_temp.assert_true(((:'inc')::jsonb->'incident'->>'assigned_technician_id')::uuid = any(:'duty'::uuid[]),'the first duty Technician is assigned: '||:'inc');
select pg_temp.assert_true((select count(distinct recipient_profile_id) from public.notification_outbox where incident_id=((:'inc')::jsonb->'incident'->>'id')::uuid and recipient_profile_id = any(:'duty'::uuid[]))=cardinality(:'duty'::uuid[]),'both duty Technicians are alerted');

-- 4. Assigning an approved job: a Technician of the facility only; he is told to carry it out.
select pg_temp.act(pg_temp.u(21));
select public.create_work_order(jsonb_build_object('title','M43 AHU belt','location','Plant room','facility_id',pg_temp.u(101),'priority','medium')) as wo2 \gset
select set_config('m43.w2', (:'wo2')::jsonb->'work_order'->>'id', true);
set local session_replication_role = replica;
update public.work_orders set status='approved', assigned_technician_id=null, assigned_at=null where id=current_setting('m43.w2')::uuid;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(2));
select pg_temp.assert_true((public.assign_work_order(current_setting('m43.w2')::uuid,'technician',pg_temp.u(30))->>'code')='INACTIVE_REFERENCE','a Technician of another facility is refused');
select pg_temp.assert_true((public.assign_work_order(current_setting('m43.w2')::uuid,'technician',pg_temp.u(22))->>'ok')::boolean,'the Facility Manager assigns a facility Technician');
select pg_temp.assert_true((select status='assigned' and assigned_technician_id=pg_temp.u(22) from public.work_orders where id=current_setting('m43.w2')::uuid),'the job is assigned to him');
select pg_temp.assert_true(exists(select 1 from public.notification_outbox where work_order_id=current_setting('m43.w2')::uuid and event_type='work_order_technician_assigned' and recipient_profile_id=pg_temp.u(22)),'the assigned Technician is told');

select 'shift_duties tests passed' as result;
rollback;
