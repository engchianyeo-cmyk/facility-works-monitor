-- One-off Preview UAT data after M42 (owner, 30 Nov 2026): put Facility 2's weekly tasks on the weekly checklist.
-- Found: every weekly visit from this week on was made into a Work Order earlier and then cancelled when Facility 2 went
-- to Plan only (M37), so no visit was left open for the weekly checks (WC-...). Weekly tasks are now checklists (M42),
-- so the visits from this Monday on are opened again (status pending; the old cancelled Work Orders stay cancelled, on
-- record), and this week's weekly checks record is created. Earlier weeks are not touched.
-- FMWorks has no "reopen a visit" function, so the visits are changed here directly and each is recorded in the
-- activity log (pm_occurrence_reopened), as the Super-Administrator (engchian.yeo@gmail.com). Running it twice changes
-- nothing more.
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
do $m$
declare admin uuid; fac uuid; o record; v_name text; v_monday date := date_trunc('week', public.pm_business_date())::date; n int := 0; res jsonb;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if to_regprocedure('public.create_round_record(uuid,text,date)') is null then raise exception 'M42 is not applied; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  select display_name into v_name from public.profiles where id = admin;
  for o in select x.id, x.current_due_date, x.cancellation_reason, a.asset_tag, v.title
           from public.pm_occurrences x join public.maintenance_requirement_revisions v on v.id = x.requirement_revision_id
           join public.maintenance_requirements q on q.id = x.requirement_id join public.assets a on a.id = x.asset_id
           where a.facility_id = fac and v.interval_unit = 'week' and v.interval_value = 1 and q.state = 'active'
             and x.current_due_date >= v_monday and x.generation_status = 'cancelled'
             and not exists(select 1 from public.work_orders w where w.pm_occurrence_id = x.id and w.status <> 'cancelled')
           order by x.current_due_date, a.asset_tag loop
    update public.pm_occurrences set generation_status = 'pending', cancelled_by = null, cancelled_at = null, cancellation_reason = null, generated_at = null where id = o.id;
    insert into public.activity_logs(user_id, pm_occurrence_id, action, actor, note) values (admin, o.id, 'pm_occurrence_reopened', v_name,
      jsonb_build_object('due', o.current_due_date, 'asset', o.asset_tag, 'title', o.title, 'previous_reason', o.cancellation_reason,
        'reason', 'Weekly tasks are checklists since M42 (owner, 30 Nov 2026); visit opened again for the weekly checks')::text);
    n := n + 1;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  res := public.create_round_record(fac, 'weekly', public.pm_business_date());
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  perform set_config('fmw.summary', format('Facility 2: %s weekly visits opened again; weekly checks record: %s', n,
    coalesce(res ->> 'number', res ->> 'code', res ->> 'message')), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
select x.current_due_date as due, a.asset_tag, v.title, x.generation_status
from public.pm_occurrences x join public.maintenance_requirement_revisions v on v.id = x.requirement_revision_id join public.assets a on a.id = x.asset_id
where a.facility_id = nullif(current_setting('fmw.fac2'), '')::uuid and v.interval_unit = 'week'
  and x.current_due_date between date_trunc('week', public.pm_business_date())::date and date_trunc('week', public.pm_business_date())::date + 6
order by a.asset_tag;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
