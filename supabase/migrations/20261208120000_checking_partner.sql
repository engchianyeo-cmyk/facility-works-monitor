-- M49 (owner, 2 Dec 2026 13:48): "The system needs to let the technician know who is the Checking Technician when the
-- assigned technician is known and handed over to the next shift."
-- Whenever a job gets a Lead Technician (assigned, accepted, taken over, made from planned maintenance, or handed over
-- at the shift change), the Checking Technician is named automatically: the Lead Technician's partner on the Duty
-- roster (the shift he is on now, else his next shift within 8 days). Both are told. Rules kept from D-49: another
-- active Technician of the facility, not the Lead Technician and not the person who raised the job; once the Checking
-- Technician has endorsed, he is kept. With no roster partner the named one stays (or is cleared if he became the
-- Lead), and the Facility Manager, a Supervisor or the Approver names one as before; they may still change it.
begin;

-- The Lead Technician's partner on the Duty roster.
create or replace function public.checking_partner(p_facility_id uuid, p_lead uuid, p_exclude uuid[] default '{}')
returns uuid language plpgsql stable security definer set search_path = pg_catalog as $function$
declare s record; d date; k text; i integer; ids uuid[]; t uuid;
begin
  if p_facility_id is null or p_lead is null or not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then return null; end if;
  select * into s from public.roster_shift_of(p_facility_id, pg_catalog.now());
  d := s.shift_date; k := s.kind;
  for i in 1 .. 16 loop
    select x.technician_ids into ids from public.roster_shift(p_facility_id, d, k) x;
    if p_lead = any(coalesce(ids, '{}'::uuid[])) then
      select u.t into t from unnest(ids) with ordinality u(t, n)
       where u.t <> p_lead and not (u.t = any(coalesce(p_exclude, '{}'::uuid[])))
         and public.active_facility_member(p_facility_id, 'technician', u.t)
         and exists(select 1 from public.profiles p where p.id = u.t and p.role = 'technician' and p.is_active and p.deleted_at is null)
       order by u.n limit 1;
      return t;
    end if;
    if k = 'day' then k := 'night'; else k := 'day'; d := d + 1; end if;
  end loop;
  return null;
end;
$function$;
revoke all on function public.checking_partner(uuid, uuid, uuid[]) from public, anon, authenticated, service_role;

-- Before the change is saved: choose the partner when the Lead Technician changes.
create or replace function public.work_order_checking_partner()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_fac uuid; v_partner uuid;
begin
  if new.assigned_technician_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.assigned_technician_id is not distinct from old.assigned_technician_id then return new; end if;
  if new.status in ('reviewed','closed','cancelled') then return new; end if;
  if new.second_technician_id is not null and new.second_technician_id <> new.assigned_technician_id and tg_op = 'UPDATE'
     and exists(select 1 from public.work_order_endorsements e where e.work_order_id = new.id and e.endorsed_by = new.second_technician_id) then
    return new; end if;
  v_fac := coalesce(new.facility_id, public.facility_of_asset(new.asset_id));
  v_partner := public.checking_partner(v_fac, new.assigned_technician_id, array_remove(array[new.requested_by], null));
  if v_partner is not null then
    new.second_technician_id := v_partner;
  elsif new.second_technician_id = new.assigned_technician_id then
    new.second_technician_id := null;
  end if;
  return new;
end;
$function$;
revoke all on function public.work_order_checking_partner() from public, anon, authenticated, service_role;
drop trigger if exists work_order_checking_partner on public.work_orders;
create trigger work_order_checking_partner before insert or update of assigned_technician_id on public.work_orders
  for each row execute function public.work_order_checking_partner();

-- After it is saved: copy, log and tell both Technicians.
create or replace function public.work_order_checking_partner_notify()
returns trigger language plpgsql security definer set search_path = pg_catalog as $function$
declare v_by uuid := coalesce(auth.uid(), new.assigned_technician_id); lead_changed boolean; checker_changed boolean;
begin
  if new.assigned_technician_id is null then return null; end if;
  lead_changed := tg_op = 'INSERT' or new.assigned_technician_id is distinct from old.assigned_technician_id;
  if not lead_changed then return null; end if;
  checker_changed := (tg_op = 'INSERT' and new.second_technician_id is not null) or (tg_op = 'UPDATE' and new.second_technician_id is distinct from old.second_technician_id);
  if checker_changed then
    if tg_op = 'UPDATE' and old.second_technician_id is not null then
      delete from public.work_order_copied_parties c where c.work_order_id = new.id and c.profile_id = old.second_technician_id
        and not exists(select 1 from public.work_order_endorsements e where e.work_order_id = new.id and e.endorsed_by = old.second_technician_id);
    end if;
    if new.second_technician_id is not null then
      insert into public.work_order_copied_parties(work_order_id, profile_id, added_by) values (new.id, new.second_technician_id, v_by) on conflict do nothing;
      perform public.work_order_notify_person(new.id, 'work_order_second_technician_named', new.second_technician_id);
      -- The Lead Technician is told who checks his work.
      perform public.work_order_notify_person(new.id, 'work_order_checking_technician_for_you', new.assigned_technician_id);
    end if;
    insert into public.activity_logs(user_id, work_order_id, action, from_status, to_status, actor, note)
    values (v_by, new.id, 'work_order_second_technician_set', new.status, new.status, 'FMWorks (Duty roster partner)',
      pg_catalog.jsonb_build_object('previous_second_technician_id', case when tg_op = 'UPDATE' then old.second_technician_id end,
        'second_technician_id', new.second_technician_id, 'technician_1_id', new.assigned_technician_id, 'automatic', true,
        'reason', 'The Lead Technician''s partner on the Duty roster (M49)')::text);
  end if;
  return null;
end;
$function$;
revoke all on function public.work_order_checking_partner_notify() from public, anon, authenticated, service_role;
drop trigger if exists work_order_checking_partner_notify on public.work_orders;
create trigger work_order_checking_partner_notify after insert or update of assigned_technician_id on public.work_orders
  for each row execute function public.work_order_checking_partner_notify();

-- Open jobs that already have a Lead Technician but no Checking Technician get the roster partner now (logged, told).
do $backfill$
declare w record; v_partner uuid;
begin
  for w in select x.* from public.work_orders x
           where x.status in ('approved','assigned','in_progress') and x.assigned_technician_id is not null and x.second_technician_id is null
           for update loop
    v_partner := public.checking_partner(w.facility_id, w.assigned_technician_id, array_remove(array[w.requested_by], null));
    continue when v_partner is null;
    update public.work_orders set second_technician_id = v_partner, updated_at = pg_catalog.now() where id = w.id;
    insert into public.work_order_copied_parties(work_order_id, profile_id, added_by) values (w.id, v_partner, w.assigned_technician_id) on conflict do nothing;
    insert into public.activity_logs(user_id, work_order_id, action, from_status, to_status, actor, note)
    values (w.assigned_technician_id, w.id, 'work_order_second_technician_set', w.status, w.status, 'FMWorks (Duty roster partner)',
      pg_catalog.jsonb_build_object('previous_second_technician_id', null, 'second_technician_id', v_partner, 'technician_1_id', w.assigned_technician_id,
        'automatic', true, 'reason', 'Open job without a Checking Technician: the Lead Technician''s partner on the Duty roster (M49)')::text);
    perform public.work_order_notify_person(w.id, 'work_order_second_technician_named', v_partner);
    perform public.work_order_notify_person(w.id, 'work_order_checking_technician_for_you', w.assigned_technician_id);
  end loop;
end
$backfill$;

commit;
