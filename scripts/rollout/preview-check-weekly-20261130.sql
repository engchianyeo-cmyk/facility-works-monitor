-- Read-only check (owner, 30 Nov 2026): why Facility 2 has no weekly checks record this week. Lists Facility 2's
-- every-week maintenance tasks (state, Technician) and their visits from last Monday to two weeks ahead, with status.
-- Changes nothing (always rolls back). Preview only (pvajuywwwpjlikqjnvgv).
\set ON_ERROR_STOP on
begin;
select current_setting('fmworks.rollout_project_ref', true) is not distinct from 'pvajuywwwpjlikqjnvgv' as ok_ref \gset
\if :ok_ref
\else
  \echo 'Set fmworks.rollout_project_ref to pvajuywwwpjlikqjnvgv (Preview) first.'
  rollback;
  \quit
\endif
select public.pm_business_date() as today, date_trunc('week', public.pm_business_date())::date as this_monday,
  (select pm_mode from public.facility_settings fs join public.sites s on s.id = fs.facility_id where s.name ilike 'Facility 2%') as facility2_setting;
select q.requirement_number, q.state, a.asset_tag, v.title, v.interval_value || ' ' || v.interval_unit as every, v.first_due_date
from public.maintenance_requirements q join public.maintenance_requirement_revisions v on v.id = q.current_revision_id
join public.assets a on a.id = q.asset_id join public.sites s on s.id = a.facility_id
where s.name ilike 'Facility 2%' and v.interval_unit = 'week' order by a.asset_tag;
select a.asset_tag, v.title, o.original_due_date, o.current_due_date, o.generation_status, w.work_order_number
from public.pm_occurrences o join public.maintenance_requirement_revisions v on v.id = o.requirement_revision_id
join public.assets a on a.id = o.asset_id join public.sites s on s.id = a.facility_id
left join public.work_orders w on w.pm_occurrence_id = o.id
where s.name ilike 'Facility 2%' and v.interval_unit = 'week'
  and o.current_due_date between date_trunc('week', public.pm_business_date())::date - 7 and public.pm_business_date() + 14
order by o.current_due_date, a.asset_tag;
rollback;
