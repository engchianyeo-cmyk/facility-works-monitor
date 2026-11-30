-- One-off Preview UAT data after M42 (owner, 30 Nov 2026: the Daily round is a checklist record, not a Work Order):
--   1. Every open Daily round Work Order (the old way) is cancelled with the reason, after anything already recorded on
--      today's one is copied into today's new checklist record, so a round left halfway is not lost.
--   2. Today's Daily round record and this week's weekly checks record are created for each facility that has them.
-- Done through the app's own functions (transition_work_order, create_round_record) as the Super-Administrator
-- (engchian.yeo@gmail.com); audited. Running it twice changes nothing more.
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
select coalesce((select p.id::text from public.profiles p where lower(p.email) = 'engchian.yeo@gmail.com' and p.role = 'administrator'), '') as admin \gset
select set_config('fmw.admin', :'admin', true);
do $m$
declare admin uuid; w record; f record; res jsonb; v_today date := public.pm_business_date(); v_rec uuid; copied int := 0; cancelled int := 0; daily int := 0; weekly int := 0;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if to_regprocedure('public.create_round_record(uuid,text,date)') is null then raise exception 'M42 is not applied; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  -- 1. Today's records first (so results can be copied), then close the old Work Order rounds.
  for f in select s.id from public.sites s where s.is_active loop
    res := public.create_round_record(f.id, 'daily', v_today);
    if coalesce((res ->> 'ok')::boolean, false) and res ->> 'code' is null then daily := daily + 1; end if;
    res := public.create_round_record(f.id, 'weekly', v_today);
    if coalesce((res ->> 'ok')::boolean, false) and res ->> 'code' is null then weekly := weekly + 1; end if;
  end loop;
  for w in select wo.id, wo.work_order_number, wo.facility_id, wo.daily_round_date from public.work_orders wo
           where wo.daily_round_date is not null and wo.status not in ('closed','cancelled','completed','reviewed') order by wo.daily_round_date loop
    select id into v_rec from public.round_records where facility_id = w.facility_id and kind = 'daily' and period_start = w.daily_round_date;
    if v_rec is not null then
      insert into public.daily_round_results(record_id, item_id, ok, reading, note, recorded_by, recorded_at, reading_min, reading_max, out_of_range)
      select v_rec, x.item_id, x.ok, x.reading, x.note, x.recorded_by, x.recorded_at, x.reading_min, x.reading_max, x.out_of_range
      from public.daily_round_results x where x.work_order_id = w.id
      on conflict (record_id, item_id) where record_id is not null do nothing;
      get diagnostics copied = row_count;
      update public.round_records set legacy_work_order_id = w.id where id = v_rec and legacy_work_order_id is null;
    end if;
    res := public.transition_work_order(w.id, 'cancel', jsonb_build_object('reason',
      'The Daily round is now a checklist record' || coalesce(' (' || (select number from public.round_records where id = v_rec) || ')', '') || ', not a Work Order (owner, 30 Nov 2026).'));
    if coalesce((res ->> 'ok')::boolean, false) is not true then raise exception 'Could not close % (nothing changed): %', w.work_order_number, res; end if;
    cancelled := cancelled + 1;
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
  perform set_config('fmw.summary', format('%s daily and %s weekly records created; %s old Daily round Work Orders closed; %s results carried over', daily, weekly, cancelled, copied), true);
end;
$m$;
\o
select current_setting('fmw.summary') as done;
select s.name as facility, r.number, r.kind, r.status from public.round_records r join public.sites s on s.id = r.facility_id order by s.name, r.kind;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
