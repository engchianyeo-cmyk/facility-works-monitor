-- One-off Preview UAT clean-up (owner, 30 Nov 2026 17:39): Facility 2 was left untouched for over a week, so old
-- items show as overdue. Before the facility contact carries on testing:
--   1. Daily rounds of past days that were never done: cancelled through the app's own Work Order cancel, reason
--      "Not done - trial paused (UAT)". Today's round is left alone.
--   2. Planned maintenance visits due before today that never became a Work Order: cancelled through the app's own
--      function with the same reason. Visits with a Work Order (e.g. FW-2026-0012) are left alone for testing.
--   3. Unread Notices of Facility 2's staff from before today: marked read (as each person, through the app's own
--      function). Notices are kept.
--   4. Daily round "Compressor current" (both chillers) gets its Normal range: at most 180 A, the assumed nameplate
--      full-load current (RLA) for UAT, as agreed with the owner; only where no maximum is set yet.
--   Work Orders other than past Daily rounds are not touched. Nothing is deleted; every change is logged.
-- Done as the Super-Administrator (engchian.yeo@gmail.com). Running it twice changes nothing more.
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
declare admin uuid; fac uuid; v_today date := (now() at time zone 'Asia/Singapore')::date; v_reason text := 'Not done - trial paused (UAT); cleared when testing resumed';
  r record; res jsonb; n_range int := 0; n_rounds int := 0; n_pm int := 0; n_notice int := 0; n_people int := 0; n_skipped int := 0; failures text := '';
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);

  -- 1. Past Daily rounds not done.
  for r in select w.id, w.work_order_number, w.status from public.work_orders w
           where w.facility_id = fac and w.daily_round_date is not null and w.daily_round_date < v_today
             and w.status not in ('closed','cancelled','completed','reviewed') order by w.daily_round_date loop
    res := public.transition_work_order(r.id, 'cancel', jsonb_build_object('reason', v_reason));
    if coalesce((res ->> 'ok')::boolean, false) then n_rounds := n_rounds + 1;
    else failures := failures || format(E'\n  Daily round %s (%s): %s', r.work_order_number, r.status, res ->> 'message'); end if;
  end loop;

  -- 2. Planned visits due before today that never became a Work Order.
  for r in select o.id from public.pm_occurrences o join public.assets a on a.id = o.asset_id
           where a.facility_id = fac and o.current_due_date < v_today and o.generation_status in ('pending','generation_failed')
             and not exists(select 1 from public.work_orders w where w.pm_occurrence_id = o.id and w.status <> 'cancelled') loop
    res := public.cancel_pm_occurrence(r.id, v_reason);
    if coalesce((res ->> 'ok')::boolean, false) then n_pm := n_pm + 1;
    else failures := failures || format(E'\n  Planned visit %s: %s', r.id, res ->> 'message'); end if;
  end loop;

  -- 3. Old unread Notices of Facility 2's staff, marked read as each person.
  for r in select distinct m.profile_id, p.display_name from public.facility_memberships m join public.profiles p on p.id = m.profile_id
           where m.facility_id = fac and m.active and (m.effective_to is null or m.effective_to > now()) loop
    if not exists(select 1 from public.notification_outbox n where n.recipient_profile_id = r.profile_id and n.read_at is null
                  and n.created_at < (v_today::timestamp at time zone 'Asia/Singapore')) then continue; end if;
    if not public.pilot_account_ready(r.profile_id) then n_skipped := n_skipped + 1; continue; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', r.profile_id, 'role', 'authenticated')::text, true),
            set_config('request.jwt.claim.sub', r.profile_id::text, true);
    res := public.mark_my_notices_read(array(select n.id from public.notification_outbox n where n.recipient_profile_id = r.profile_id and n.read_at is null
                                             and n.created_at < (v_today::timestamp at time zone 'Asia/Singapore')));
    if coalesce((res ->> 'ok')::boolean, false) then n_notice := n_notice + coalesce((res ->> 'marked_read')::int, 0); n_people := n_people + 1;
    else failures := failures || format(E'\n  Notices of %s: %s', r.display_name, res ->> 'message'); end if;
  end loop;

  -- 4. Compressor current: at most 180 A (assumed RLA, UAT), as the Super-Administrator.
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true);
  for r in select it.* from public.daily_round_items it join public.daily_round_checks c on c.id = it.check_id
           where c.facility_id = fac and it.active and it.label = 'Compressor current' and it.reading_max is null loop
    res := public.save_daily_round_item(r.id, null, r.label, r.reading_unit, r.position, true, null, 180,
      'Not above 180 A, the nameplate full-load current (RLA) assumed for UAT - confirm from the chiller nameplate; note a big change from yesterday');
    if coalesce((res ->> 'ok')::boolean, false) then n_range := n_range + 1;
    else failures := failures || format(E'\n  Compressor current range: %s', res ->> 'message'); end if;
  end loop;

  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  if failures <> '' then raise exception 'Not everything could be cleared, nothing changed:%', failures; end if;
  perform set_config('fmw.summary', format('Facility 2 before %s: %s past Daily rounds cancelled, %s overdue planned visits cancelled, %s old notices marked read for %s people, %s Compressor current readings given a range (max 180 A)%s',
    to_char(v_today, 'DD Mon YYYY'), n_rounds, n_pm, n_notice, n_people, n_range,
    case when n_skipped > 0 then format(' (%s people skipped: account not ready, e.g. password not yet changed)', n_skipped) else '' end), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
-- What is still open at Facility 2 after the clean-up (left for testing).
select w.work_order_number, w.status, left(w.title, 60) as title, w.due_date
from public.work_orders w where w.facility_id = nullif(current_setting('fmw.fac2'), '')::uuid
  and w.status not in ('closed','cancelled') order by w.due_date nulls last, w.work_order_number;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
