\set ON_ERROR_STOP on
-- F2-68 (owner, 8 Dec 2026): a Finance notice must never be thrown away silently.
-- When the recipient is Finance but not a member of the Work Order's facility, the original row is not delivered,
-- but every active Super-Administrator gets a finance_notice_undeliverable alert with the details. Rolls back.
begin;
create function pg_temp.assert_true(value boolean, message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Finance notice guard regression: %', message; end if; end;$$;
create function pg_temp.act(p uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub',p::text,true), set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('1d680000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1 administrator, 2 Finance member of Facility A, 3 Finance not a member of Facility B, 4 Technician on both.
insert into auth.users(id,email,raw_user_meta_data)
select pg_temp.u(n),'f268.'||n||'@example.test',jsonb_build_object('display_name','F2-68 person '||n)
from generate_series(1,4) n;
select set_config('fmworks.profile_admin_rpc','on',true),set_config('fmworks.password_change_completion','on',true);
update public.profiles p set role=a.role,is_active=true,password_change_required=false
from (values ('administrator',1),('finance',2),('finance',3),('technician',4)) a(role,n) where p.id=pg_temp.u(a.n);
select set_config('fmworks.profile_admin_rpc','off',true),set_config('fmworks.password_change_completion','off',true);
insert into public.sites(id,code,name,is_active) values (pg_temp.u(101),'F268-A','F2-68 Facility A',true),(pg_temp.u(102),'F268-B','F2-68 Facility B',true);
insert into public.facility_memberships(facility_id,profile_id,membership_role,created_by) values
  (pg_temp.u(101),pg_temp.u(2),'finance',pg_temp.u(1)),
  (pg_temp.u(101),pg_temp.u(4),'technician',pg_temp.u(1)),
  (pg_temp.u(102),pg_temp.u(4),'technician',pg_temp.u(1));

-- Two Work Orders: one at Facility A (Finance 2 is a member), one at Facility B (no Finance member).
select pg_temp.act(pg_temp.u(4));
select public.create_work_order(jsonb_build_object('title','F2-68 job at A','location','Plant room','facility_id',pg_temp.u(101),'priority','high')) as woa \gset
select set_config('f268.woa', (:'woa')::jsonb->'work_order'->>'id', true);
select public.create_work_order(jsonb_build_object('title','F2-68 job at B','location','Pump room','facility_id',pg_temp.u(102),'priority','high')) as wob \gset
select set_config('f268.wob', (:'wob')::jsonb->'work_order'->>'id', true);
reset role;

-- 1. Finance 3 is not a member of Facility B: the original row is not delivered, the administrator is alerted.
insert into public.notification_outbox(work_order_id,event_type,event_key,recipient_user_id,recipient_profile_id,recipient_email,channel,payload,delivery_status)
values (current_setting('f268.wob')::uuid,'work_order_completed','f268.original',pg_temp.u(3),pg_temp.u(3),'f268.3@example.test','email','{}'::jsonb,'pending');
select pg_temp.assert_true((select count(*) from public.notification_outbox where event_key='f268.original')=0,
  'the undeliverable original notice is not delivered');
select pg_temp.assert_true((select count(*) from public.notification_outbox where event_type='finance_notice_undeliverable'
  and recipient_profile_id=pg_temp.u(1))=1,'one alert for the active Super-Administrator');
select pg_temp.assert_true((select payload->>'original_event' from public.notification_outbox
  where event_type='finance_notice_undeliverable' and recipient_profile_id=pg_temp.u(1) limit 1)='work_order_completed',
  'the alert names the original event');
select pg_temp.assert_true((select payload->>'original_recipient_id' from public.notification_outbox
  where event_type='finance_notice_undeliverable' and recipient_profile_id=pg_temp.u(1) limit 1)=pg_temp.u(3)::text,
  'the alert names the Finance person who missed it');
select pg_temp.assert_true((select payload->>'facility' from public.notification_outbox
  where event_type='finance_notice_undeliverable' and recipient_profile_id=pg_temp.u(1) limit 1)='F2-68 Facility B',
  'the alert names the facility');

-- 2. Finance 2 is a member of Facility A: the notice is delivered normally and no alert is created.
-- Count only the test administrator: release:verify also seeds pilot.admin@example.test, an active
-- administrator, and the guard deliberately alerts every active administrator.
insert into public.notification_outbox(work_order_id,event_type,event_key,recipient_user_id,recipient_profile_id,recipient_email,channel,payload,delivery_status)
values (current_setting('f268.woa')::uuid,'work_order_invoice_uploaded','f268.valid',pg_temp.u(2),pg_temp.u(2),'f268.2@example.test','email','{}'::jsonb,'pending');
select pg_temp.assert_true((select count(*) from public.notification_outbox where event_key='f268.valid')=1,
  'a Finance member of the facility still receives the notice');
select pg_temp.assert_true((select count(*) from public.notification_outbox where event_type='finance_notice_undeliverable'
  and recipient_profile_id=pg_temp.u(1))=1,
  'no extra alert when the Finance person is a member');

-- 3. The automatic copied-party row is also not lost silently: it is not added, but the administrator is alerted.
insert into public.work_order_copied_parties(work_order_id,profile_id,added_by)
values (current_setting('f268.wob')::uuid,pg_temp.u(3),pg_temp.u(1));
select pg_temp.assert_true((select count(*) from public.work_order_copied_parties
  where work_order_id=current_setting('f268.wob')::uuid and profile_id=pg_temp.u(3))=0,
  'a non-member Finance person is not copied');
select pg_temp.assert_true((select count(*) from public.notification_outbox where event_type='finance_notice_undeliverable'
  and recipient_profile_id=pg_temp.u(1))=2,
  'the copied-party miss also alerts the administrator');
select pg_temp.assert_true((select payload->>'original_event' from public.notification_outbox
  where event_type='finance_notice_undeliverable' and recipient_profile_id=pg_temp.u(1)
    and payload->>'original_event'='work_order_copied_party_not_delivered' limit 1)
  ='work_order_copied_party_not_delivered','the alert says it was a copied party');
select 'finance_notice_guard_alert tests passed' as result;
rollback;
