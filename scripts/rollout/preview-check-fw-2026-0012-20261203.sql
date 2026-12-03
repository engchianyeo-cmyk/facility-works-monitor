-- Read-only check (3 Dec 2026): where FW-2026-0012 stands, and why the Checking Technician cannot endorse. Changes nothing
-- (always rolled back). Preview only (pvajuywwwpjlikqjnvgv).
\set ON_ERROR_STOP on
begin;
select current_setting('fmworks.rollout_project_ref', true) is not distinct from 'pvajuywwwpjlikqjnvgv' as ok_ref \gset
\if :ok_ref
\else
  \echo 'Set fmworks.rollout_project_ref to pvajuywwwpjlikqjnvgv (Preview) first; nothing read.'
  rollback;
  \quit
\endif
\pset pager off
\x on
select w.work_order_number, w.status, w.in_house_work, w.started_at, w.accepted_at,
       w.actual_work_started_at, w.actual_work_ended_at, w.actual_labour_hours, w.actual_costs_confirmed_at,
       w.assigned_to, lead.display_name as lead, chk.display_name as checking_technician, req.display_name as requested_by,
       s.name as facility
from public.work_orders w
left join public.profiles lead on lead.id = w.assigned_technician_id
left join public.profiles chk on chk.id = w.second_technician_id
left join public.profiles req on req.id = w.requested_by
left join public.sites s on s.id = w.facility_id
where w.work_order_number = 'FW-2026-0012';
\x off
\echo 'Endorsement still missing (review stage):'
select public.work_order_endorsement_missing(w.id, 'review') as review_endorsement_missing,
       public.work_order_review_endorsement_block(w.id) as review_block
from public.work_orders w where w.work_order_number = 'FW-2026-0012';
\echo 'Last 12 events:'
select to_char(a.created_at at time zone 'Asia/Singapore', 'DD Mon HH24:MI') as at_sgt, a.action, a.from_status, a.to_status, coalesce(p.display_name, a.actor) as by_whom
from public.activity_logs a join public.work_orders w on w.id = a.work_order_id left join public.profiles p on p.id = a.user_id
where w.work_order_number = 'FW-2026-0012' order by a.created_at desc limit 12;
rollback;
\echo 'Read only: nothing changed.'
