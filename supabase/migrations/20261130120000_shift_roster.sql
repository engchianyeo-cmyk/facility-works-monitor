-- M41 stage 1 (owner D-76, D-78, D-79; 29 Nov 2026 "assign first then see how it works out"): the duty roster.
-- A facility's roster has crews (one Supervisor each) and a pool of Technicians. Shifts are 12 hours (day from
-- 07:00, night from 19:00, Singapore time) in a 2 days, 2 nights, 4 off cycle: four crews staggered two days apart,
-- so every day and every night exactly one crew is on duty. The Technicians are paired into the crews afresh each
-- month (a round-robin, so everyone works with everyone); the Supervisor stays with the crew.
-- Who is on duty now, and the roster for a period, can be read by the facility's staff (Technicians up to about a
-- month ahead, managers up to six months). The Super-Administrator, the facility's Facility Manager or its Facility
-- Administrator sets the roster up. Stage 2 (assignment of work, on call, escalation) and stage 3 (leave and swaps)
-- build on these functions.
-- Owner, 29 Nov 2026 21:39: the Facility Manager may stop the automatic roster and assign the Supervisor and
-- Technicians of each shift himself (Manual), or let FMWorks generate it (Automatic). In either mode a single shift may
-- be changed by hand; a shift set by hand wins over the generated one. A Manual roster needs no crews, so a start-up
-- facility (Facility One) can be rostered by hand.
begin;

create table public.facility_rosters (
  facility_id uuid primary key references public.sites(id) on delete restrict,
  start_date date not null,
  day_start time not null default '07:00',
  shift_hours integer not null default 12 check (shift_hours = 12),
  pattern text not null default '2D2N4O' check (pattern = '2D2N4O'),
  mode text not null default 'automatic' check (mode in ('automatic','manual')),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default pg_catalog.now()
);
create table public.roster_crews (
  facility_id uuid not null references public.facility_rosters(facility_id) on delete cascade,
  position integer not null check (position between 0 and 3),
  code text not null check (code in ('A','B','C','D')),
  supervisor_id uuid references public.profiles(id) on delete restrict,
  primary key (facility_id, position)
);
create table public.roster_technicians (
  facility_id uuid not null references public.facility_rosters(facility_id) on delete cascade,
  position integer not null check (position >= 0),
  technician_id uuid not null references public.profiles(id) on delete restrict,
  primary key (facility_id, position),
  unique (facility_id, technician_id)
);
create table public.roster_shift_assignments (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facility_rosters(facility_id) on delete cascade,
  shift_date date not null,
  kind text not null check (kind in ('day','night')),
  supervisor_id uuid references public.profiles(id) on delete restrict,
  technician_ids uuid[] not null default '{}' check (pg_catalog.cardinality(technician_ids) <= 2),
  active boolean not null default true,
  reason text not null,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default pg_catalog.now(),
  ended_by uuid references public.profiles(id) on delete set null,
  ended_at timestamptz,
  ended_reason text
);
create unique index roster_shift_assignments_active_idx on public.roster_shift_assignments(facility_id, shift_date, kind) where active;
comment on table public.roster_shift_assignments is 'M41: shifts assigned by hand (Manual roster, or a one-off change to the Automatic roster). Replaced or ended, never deleted.';
comment on table public.facility_rosters is 'M41: a facility''s duty roster (12-hour shifts, 2 days 2 nights 4 off, four crews).';
comment on table public.roster_crews is 'M41: the roster''s crews; each keeps its Supervisor.';
comment on table public.roster_technicians is 'M41: the Technicians paired into the crews afresh each month.';
alter table public.facility_rosters enable row level security;
alter table public.roster_crews enable row level security;
alter table public.roster_technicians enable row level security;
alter table public.roster_shift_assignments enable row level security;
revoke all on public.facility_rosters, public.roster_crews, public.roster_technicians, public.roster_shift_assignments from public, anon, authenticated, service_role;
grant select on public.facility_rosters, public.roster_crews, public.roster_technicians, public.roster_shift_assignments to authenticated;
create policy roster_shift_assignments_staff_read on public.roster_shift_assignments for select to authenticated using (public.facility_member(facility_id));
create policy facility_rosters_staff_read on public.facility_rosters for select to authenticated using (public.facility_member(facility_id));
create policy roster_crews_staff_read on public.roster_crews for select to authenticated using (public.facility_member(facility_id));
create policy roster_technicians_staff_read on public.roster_technicians for select to authenticated using (public.facility_member(facility_id));

-- Crew offsets 0, 6, 4, 2 days: on any date one crew is on its day shift and another on its night shift.
create or replace function public.roster_crew_on(p_facility_id uuid, p_date date, p_kind text)
returns integer language sql stable security definer set search_path = pg_catalog as $function$
  select c.position from public.roster_crews c join public.facility_rosters r on r.facility_id = c.facility_id
  where c.facility_id = p_facility_id
    and (((p_date - r.start_date) - (array[0,6,4,2])[c.position + 1]) % 8 + 8) % 8
        = any (case p_kind when 'day' then array[0,1] else array[2,3] end)
  limit 1
$function$;

-- The month's pairs: a round-robin over the Technicians (the first stays, the others turn one place a month), so in
-- seven months everyone has worked with everyone. Pair i goes to crew i. A crew's stint (2 days, 2 nights) takes the
-- pairs of the month it starts in, so a pair is not split at a month end (roster_pair_month).
create or replace function public.roster_pairs(p_facility_id uuid, p_month date)
returns table(crew_position integer, technician_a uuid, technician_b uuid)
language plpgsql stable security definer set search_path = pg_catalog as $function$
declare techs uuid[]; n integer; m integer; ring uuid[]; arranged uuid[]; i integer; start_month date;
begin
  select pg_catalog.array_agg(technician_id order by position) into techs from public.roster_technicians where facility_id = p_facility_id;
  select pg_catalog.date_trunc('month', start_date)::date into start_month from public.facility_rosters where facility_id = p_facility_id;
  n := coalesce(pg_catalog.array_length(techs, 1), 0);
  if n = 0 or start_month is null then return; end if;
  if n % 2 = 1 then techs := techs || null::uuid; n := n + 1; end if;
  m := (pg_catalog.date_part('year', p_month)::int * 12 + pg_catalog.date_part('month', p_month)::int)
     - (pg_catalog.date_part('year', start_month)::int * 12 + pg_catalog.date_part('month', start_month)::int);
  if n > 2 then
    m := ((m % (n - 1)) + (n - 1)) % (n - 1);
    ring := techs[2:n];
    arranged := array[techs[1]] || ring[(n - 1 - m + 1):(n - 1)] || ring[1:(n - 1 - m)];
  else
    arranged := techs;
  end if;
  for i in 0 .. (n / 2 - 1) loop
    crew_position := i; technician_a := arranged[i + 1]; technician_b := arranged[n - i];
    return next;
  end loop;
end;$function$;

-- The month whose pairs a crew works on a date: the month its current stint began.
create or replace function public.roster_pair_month(p_facility_id uuid, p_position integer, p_date date)
returns date language sql stable security definer set search_path = pg_catalog as $function$
  select pg_catalog.date_trunc('month', p_date - ((((p_date - r.start_date) - (array[0,6,4,2])[p_position + 1]) % 8 + 8) % 8))::date
  from public.facility_rosters r where r.facility_id = p_facility_id
$function$;

-- Which shift a moment falls in (Singapore time): the day shift from day_start, the night shift from 12 hours later
-- until the next day_start (a night belongs to the date it starts).
create or replace function public.roster_shift_of(p_facility_id uuid, p_at timestamptz)
returns table(shift_date date, kind text, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = pg_catalog as $function$
  with s as (select coalesce((select day_start from public.facility_rosters where facility_id = p_facility_id), time '07:00') as day_start,
                    (p_at at time zone 'Asia/Singapore') as local_at),
  k as (select case when s.local_at::time >= s.day_start and s.local_at::time < s.day_start + interval '12 hours' then s.local_at::date
                    when s.local_at::time >= s.day_start + interval '12 hours' then s.local_at::date
                    else s.local_at::date - 1 end as d,
               case when s.local_at::time >= s.day_start and s.local_at::time < s.day_start + interval '12 hours' then 'day' else 'night' end as kind,
               s.day_start from s)
  select k.d, k.kind,
    ((k.d + k.day_start + case when k.kind = 'night' then interval '12 hours' else interval '0' end) at time zone 'Asia/Singapore'),
    ((k.d + k.day_start + case when k.kind = 'night' then interval '24 hours' else interval '12 hours' end) at time zone 'Asia/Singapore')
  from k
$function$;

-- One shift as it stands: set by hand if so; otherwise, in Automatic mode, the generated crew; otherwise unassigned.
create or replace function public.roster_shift(p_facility_id uuid, p_date date, p_kind text)
returns table(crew_code text, supervisor_id uuid, technician_ids uuid[], source text)
language plpgsql stable security definer set search_path = pg_catalog as $function$
declare a record; pos integer; v_a uuid; v_b uuid;
begin
  select * into a from public.roster_shift_assignments x where x.facility_id = p_facility_id and x.shift_date = p_date and x.kind = p_kind and x.active;
  if found then crew_code := null; supervisor_id := a.supervisor_id; technician_ids := a.technician_ids; source := 'by_hand'; return next; return; end if;
  if (select mode from public.facility_rosters where facility_id = p_facility_id) = 'automatic' then
    pos := public.roster_crew_on(p_facility_id, p_date, p_kind);
    if pos is not null then
      select p.technician_a, p.technician_b into v_a, v_b from public.roster_pairs(p_facility_id, public.roster_pair_month(p_facility_id, pos, p_date)) p where p.crew_position = pos;
      select c.code, c.supervisor_id into crew_code, supervisor_id from public.roster_crews c where c.facility_id = p_facility_id and c.position = pos;
      technician_ids := array_remove(array[v_a, v_b], null); source := 'automatic'; return next; return;
    end if;
  end if;
  crew_code := null; supervisor_id := null; technician_ids := '{}'; source := 'unassigned'; return next;
end;$function$;

-- The roster for a period: one row per shift with its crew, Supervisor and Technicians, and how it was set
-- (automatic, by_hand, unassigned). Facility staff only; Technicians see from a month back to about a month ahead
-- (31 days), managers up to six months (183 days).
create or replace function public.roster_period(p_facility_id uuid, p_from date, p_days integer)
returns table(shift_date date, kind text, crew_code text, supervisor_id uuid, supervisor_name text, technician_ids uuid[], technician_names text[], source text)
language plpgsql stable security definer set search_path = pg_catalog as $function$
declare v_today date := (pg_catalog.now() at time zone 'Asia/Singapore')::date; v_limit integer; d date; k text; r record;
begin
  if not public.facility_member(p_facility_id) then return; end if;
  if not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then return; end if;
  v_limit := case when public.current_user_role() in ('technician','finance') then 31 else 183 end;
  for d in select g::date from pg_catalog.generate_series(greatest(p_from, v_today - 31), least(p_from + least(greatest(p_days, 1), 42) - 1, v_today + v_limit), interval '1 day') g loop
    foreach k in array array['day','night'] loop
      select * into r from public.roster_shift(p_facility_id, d, k);
      shift_date := d; kind := k; crew_code := r.crew_code; supervisor_id := r.supervisor_id; source := r.source;
      supervisor_name := (select display_name from public.profiles where id = r.supervisor_id);
      technician_ids := r.technician_ids;
      technician_names := array(select pr.display_name from unnest(r.technician_ids) with ordinality t(id, o) join public.profiles pr on pr.id = t.id order by t.o);
      return next;
    end loop;
  end loop;
end;$function$;

-- Who is on duty at a moment (default now), and who takes over next.
create or replace function public.roster_on_duty(p_facility_id uuid, p_at timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $function$
declare v_at timestamptz := coalesce(p_at, pg_catalog.now()); s record; nxt record; cur record; nx record;
begin
  if not public.facility_member(p_facility_id) or not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then return null; end if;
  select * into s from public.roster_shift_of(p_facility_id, v_at);
  select * into nxt from public.roster_shift_of(p_facility_id, s.ends_at);
  select * into cur from public.roster_period(p_facility_id, s.shift_date, 1) x where x.kind = s.kind;
  select * into nx from public.roster_period(p_facility_id, nxt.shift_date, 1) x where x.kind = nxt.kind;
  return pg_catalog.jsonb_build_object(
    'shift', s.kind, 'shift_date', s.shift_date, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'source', cur.source,
    'mode', (select mode from public.facility_rosters where facility_id = p_facility_id),
    'crew', cur.crew_code, 'supervisor', pg_catalog.jsonb_build_object('id', cur.supervisor_id, 'name', cur.supervisor_name),
    'technicians', (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', t.id, 'name', t.name) order by t.o), '[]'::jsonb)
                    from unnest(cur.technician_ids, cur.technician_names) with ordinality t(id, name, o)),
    'next', pg_catalog.jsonb_build_object('shift', nxt.kind, 'starts_at', nxt.starts_at, 'crew', nx.crew_code, 'supervisor', nx.supervisor_name, 'technicians', to_jsonb(nx.technician_names)));
end;$function$;

-- Set up (or change) a facility's roster: the start date of the cycle, the four Supervisors in crew order (A-D) and
-- the Technicians. The Super-Administrator, the facility's Facility Manager or Facility Administrator.
create or replace function public.set_facility_roster(p_facility_id uuid, p_start date, p_supervisors uuid[], p_technicians uuid[], p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_reason text := pg_catalog.btrim(coalesce(p_reason, '')); i integer; n_sup integer; n_tech integer;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  if not (actor->>'role' = 'administrator'
          or (actor->>'role' = 'facility_manager' and public.active_facility_member(p_facility_id, 'facility_manager', (actor->>'id')::uuid))
          or (actor->>'role' = 'facility_administrator' and public.active_facility_member(p_facility_id, 'facility_administrator', (actor->>'id')::uuid))) then
    return public.work_order_result_error('ACCESS_DENIED', 'The Facility Manager, the Facility Administrator or the Super-Administrator sets up the roster.'); end if;
  if not exists(select 1 from public.sites where id = p_facility_id and is_active) then return public.work_order_result_error('NOT_FOUND', 'Facility not found.'); end if;
  if p_start is null then return public.work_order_result_error('VALIDATION_ERROR', 'Choose the date the cycle starts.'); end if;
  if pg_catalog.length(v_reason) < 3 then return public.work_order_result_error('VALIDATION_ERROR', 'Give a reason for the change.'); end if;
  n_sup := coalesce(pg_catalog.array_length(p_supervisors, 1), 0); n_tech := coalesce(pg_catalog.array_length(p_technicians, 1), 0);
  if n_sup <> 4 then return public.work_order_result_error('VALIDATION_ERROR', 'Choose four Supervisors, one per crew (A to D).'); end if;
  if n_tech < 8 then return public.work_order_result_error('VALIDATION_ERROR', 'The automatic roster needs at least eight Technicians (two per shift, four crews). With fewer, roster the facility by hand (Manual).'); end if;
  if (select count(distinct x) from unnest(p_supervisors) x) <> 4 or (select count(distinct x) from unnest(p_technicians) x) <> n_tech then
    return public.work_order_result_error('VALIDATION_ERROR', 'Each person may appear once.'); end if;
  for i in 1 .. 4 loop
    if p_supervisors[i] is null or not public.active_facility_member(p_facility_id, 'supervisor', p_supervisors[i]) then
      return public.work_order_result_error('INVALID_REFERENCE', 'Every crew needs a Supervisor of this facility.'); end if;
  end loop;
  for i in 1 .. n_tech loop
    if p_technicians[i] is null or not public.active_facility_member(p_facility_id, 'technician', p_technicians[i]) then
      return public.work_order_result_error('INVALID_REFERENCE', 'Only Technicians of this facility may be rostered.'); end if;
  end loop;
  insert into public.facility_rosters(facility_id, start_date, updated_by, updated_at) values (p_facility_id, p_start, (actor->>'id')::uuid, pg_catalog.now())
  on conflict (facility_id) do update set start_date = excluded.start_date, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  delete from public.roster_crews where facility_id = p_facility_id;
  delete from public.roster_technicians where facility_id = p_facility_id;
  for i in 1 .. 4 loop
    insert into public.roster_crews(facility_id, position, code, supervisor_id) values (p_facility_id, i - 1, (array['A','B','C','D'])[i], p_supervisors[i]);
  end loop;
  for i in 1 .. n_tech loop
    insert into public.roster_technicians(facility_id, position, technician_id) values (p_facility_id, i - 1, p_technicians[i]);
  end loop;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor->>'id')::uuid, 'facility_roster_set', coalesce(actor->>'display_name', actor->>'name'),
    pg_catalog.jsonb_build_object('facility_id', p_facility_id, 'start_date', p_start, 'supervisors', to_jsonb(p_supervisors), 'technicians', to_jsonb(p_technicians), 'reason', v_reason)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'crews', 4, 'technicians', n_tech);
end;$function$;

-- Who may run a facility's roster: the Super-Administrator, the facility's Facility Manager or Facility Administrator.
create or replace function public.roster_manager(p_facility_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $function$
  select public.current_user_role() = 'administrator'
      or (public.current_user_role() = 'facility_manager' and public.active_facility_member(p_facility_id, 'facility_manager', auth.uid()))
      or (public.current_user_role() = 'facility_administrator' and public.active_facility_member(p_facility_id, 'facility_administrator', auth.uid()))
$function$;

-- Automatic (FMWorks makes the roster from the crews) or Manual (the shifts are assigned by hand).
-- To Manual: the next eight weeks of the automatic roster are copied as the starting point, so no shift goes empty;
-- a facility with no roster yet starts an empty Manual roster. To Automatic: needs crews; hand-set shifts from the
-- next shift on are ended (kept on record) and FMWorks takes over.
create or replace function public.set_roster_mode(p_facility_id uuid, p_mode text, p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_today date := (pg_catalog.now() at time zone 'Asia/Singapore')::date; cur record; d date; k text; r record; n integer := 0;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  if not public.roster_manager(p_facility_id) then
    return public.work_order_result_error('ACCESS_DENIED', 'The Facility Manager, the Facility Administrator or the Super-Administrator runs the roster.'); end if;
  if p_mode not in ('automatic','manual') then return public.work_order_result_error('VALIDATION_ERROR', 'Choose Automatic or Manual.'); end if;
  if pg_catalog.length(v_reason) < 3 then return public.work_order_result_error('VALIDATION_ERROR', 'Give a reason for the change.'); end if;
  if not exists(select 1 from public.sites where id = p_facility_id and is_active) then return public.work_order_result_error('NOT_FOUND', 'Facility not found.'); end if;
  select * into cur from public.roster_shift_of(p_facility_id, pg_catalog.now());
  if not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then
    if p_mode = 'automatic' then return public.work_order_result_error('VALIDATION_ERROR', 'Set up the crews first (Supervisors and Technicians), then FMWorks can make the roster.'); end if;
    insert into public.facility_rosters(facility_id, start_date, mode, updated_by) values (p_facility_id, v_today, 'manual', (actor->>'id')::uuid);
  elsif p_mode = 'manual' then
    if (select mode from public.facility_rosters where facility_id = p_facility_id) = 'automatic' then
      for d in select g::date from pg_catalog.generate_series(cur.shift_date, cur.shift_date + 55, interval '1 day') g loop
        foreach k in array array['day','night'] loop
          continue when exists(select 1 from public.roster_shift_assignments x where x.facility_id = p_facility_id and x.shift_date = d and x.kind = k and x.active);
          select * into r from public.roster_shift(p_facility_id, d, k);
          continue when r.source <> 'automatic';
          insert into public.roster_shift_assignments(facility_id, shift_date, kind, supervisor_id, technician_ids, reason, set_by)
          values (p_facility_id, d, k, r.supervisor_id, r.technician_ids, 'Copied from the automatic roster when switched to Manual: ' || v_reason, (actor->>'id')::uuid);
          n := n + 1;
        end loop;
      end loop;
    end if;
    update public.facility_rosters set mode = 'manual', updated_by = (actor->>'id')::uuid, updated_at = pg_catalog.now() where facility_id = p_facility_id;
  else
    if not exists(select 1 from public.roster_crews where facility_id = p_facility_id) then
      return public.work_order_result_error('VALIDATION_ERROR', 'Set up the crews first (Supervisors and Technicians), then FMWorks can make the roster.'); end if;
    update public.roster_shift_assignments set active = false, ended_by = (actor->>'id')::uuid, ended_at = pg_catalog.now(), ended_reason = 'Switched to Automatic: ' || v_reason
    where facility_id = p_facility_id and active and (shift_date > cur.shift_date or (shift_date = cur.shift_date and cur.kind = 'day' and kind = 'night'));
    get diagnostics n = row_count;
    update public.facility_rosters set mode = 'automatic', updated_by = (actor->>'id')::uuid, updated_at = pg_catalog.now() where facility_id = p_facility_id;
  end if;
  insert into public.activity_logs(user_id, action, actor, note) values ((actor->>'id')::uuid, 'facility_roster_mode', coalesce(actor->>'display_name', actor->>'name'),
    pg_catalog.jsonb_build_object('facility_id', p_facility_id, 'mode', p_mode, 'shifts', n, 'reason', v_reason)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'mode', p_mode, 'shifts', n);
end;$function$;

-- Assign one shift by hand (any mode): a Supervisor and one or two Technicians of the facility; or, with no one
-- chosen, end the hand-set shift (Automatic: back to the generated crew; Manual: unassigned). Shifts already over
-- cannot be changed. No one works two shifts back to back (24 hours without rest).
create or replace function public.assign_roster_shift(p_facility_id uuid, p_date date, p_kind text, p_supervisor_id uuid, p_technicians uuid[], p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_reason text := pg_catalog.btrim(coalesce(p_reason, '')); cur record;
  v_techs uuid[] := coalesce(array(select t.x from unnest(coalesce(p_technicians, '{}')) with ordinality t(x, o) where t.x is not null group by t.x order by min(t.o)), '{}');
  i uuid; prev_d date; prev_k text; next_d date; next_k text; nb record; v_clash text;
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  if not public.roster_manager(p_facility_id) then
    return public.work_order_result_error('ACCESS_DENIED', 'The Facility Manager, the Facility Administrator or the Super-Administrator runs the roster.'); end if;
  if not exists(select 1 from public.facility_rosters where facility_id = p_facility_id) then
    return public.work_order_result_error('VALIDATION_ERROR', 'This facility has no roster yet. Choose Manual or set up the crews first.'); end if;
  if p_kind not in ('day','night') or p_date is null then return public.work_order_result_error('VALIDATION_ERROR', 'Choose the date and the shift.'); end if;
  if pg_catalog.length(v_reason) < 3 then return public.work_order_result_error('VALIDATION_ERROR', 'Give a reason for the change.'); end if;
  select * into cur from public.roster_shift_of(p_facility_id, pg_catalog.now());
  if p_date < cur.shift_date or (p_date = cur.shift_date and cur.kind = 'night' and p_kind = 'day') then
    return public.work_order_result_error('VALIDATION_ERROR', 'That shift is over; only the current and future shifts can be changed.'); end if;
  if p_date > (pg_catalog.now() at time zone 'Asia/Singapore')::date + 183 then
    return public.work_order_result_error('VALIDATION_ERROR', 'Shifts can be set up to six months ahead.'); end if;
  if p_supervisor_id is null and pg_catalog.cardinality(v_techs) = 0 then
    update public.roster_shift_assignments set active = false, ended_by = (actor->>'id')::uuid, ended_at = pg_catalog.now(), ended_reason = v_reason
    where facility_id = p_facility_id and shift_date = p_date and kind = p_kind and active;
    insert into public.activity_logs(user_id, action, actor, note) values ((actor->>'id')::uuid, 'roster_shift_cleared', coalesce(actor->>'display_name', actor->>'name'),
      pg_catalog.jsonb_build_object('facility_id', p_facility_id, 'shift_date', p_date, 'kind', p_kind, 'reason', v_reason)::text);
    return pg_catalog.jsonb_build_object('ok', true, 'cleared', true);
  end if;
  if p_supervisor_id is null or not public.active_facility_member(p_facility_id, 'supervisor', p_supervisor_id) then
    return public.work_order_result_error('INVALID_REFERENCE', 'Choose a Supervisor of this facility for the shift.'); end if;
  if pg_catalog.cardinality(v_techs) not between 1 and 2 then
    return public.work_order_result_error('VALIDATION_ERROR', 'Choose one or two Technicians (two is the rule; one only where the facility has fewer).'); end if;
  foreach i in array v_techs loop
    if not public.active_facility_member(p_facility_id, 'technician', i) then
      return public.work_order_result_error('INVALID_REFERENCE', 'Only Technicians of this facility may be rostered.'); end if;
  end loop;
  if p_kind = 'day' then prev_d := p_date - 1; prev_k := 'night'; next_d := p_date; next_k := 'night';
  else prev_d := p_date; prev_k := 'day'; next_d := p_date + 1; next_k := 'day'; end if;
  for nb in select * from public.roster_shift(p_facility_id, prev_d, prev_k) union all select * from public.roster_shift(p_facility_id, next_d, next_k) loop
    select string_agg(pr.display_name, ', ') into v_clash from public.profiles pr
    where pr.id = any(array_append(v_techs, p_supervisor_id)) and pr.id = any(array_append(nb.technician_ids, nb.supervisor_id));
    if v_clash is not null then
      return public.work_order_result_error('VALIDATION_ERROR', v_clash || ' would work two shifts back to back (24 hours without rest). Choose someone else or change the shift next to it first.'); end if;
  end loop;
  update public.roster_shift_assignments set active = false, ended_by = (actor->>'id')::uuid, ended_at = pg_catalog.now(), ended_reason = 'Replaced: ' || v_reason
  where facility_id = p_facility_id and shift_date = p_date and kind = p_kind and active;
  insert into public.roster_shift_assignments(facility_id, shift_date, kind, supervisor_id, technician_ids, reason, set_by)
  values (p_facility_id, p_date, p_kind, p_supervisor_id, v_techs, v_reason, (actor->>'id')::uuid);
  insert into public.activity_logs(user_id, action, actor, note) values ((actor->>'id')::uuid, 'roster_shift_assigned', coalesce(actor->>'display_name', actor->>'name'),
    pg_catalog.jsonb_build_object('facility_id', p_facility_id, 'shift_date', p_date, 'kind', p_kind, 'supervisor', p_supervisor_id, 'technicians', to_jsonb(v_techs), 'reason', v_reason)::text);
  return pg_catalog.jsonb_build_object('ok', true, 'technicians', pg_catalog.cardinality(v_techs));
end;$function$;

revoke all on function public.roster_crew_on(uuid, date, text), public.roster_pairs(uuid, date), public.roster_pair_month(uuid, integer, date), public.roster_shift(uuid, date, text), public.roster_manager(uuid), public.roster_shift_of(uuid, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.roster_period(uuid, date, integer), public.roster_on_duty(uuid, timestamptz), public.set_facility_roster(uuid, date, uuid[], uuid[], text), public.set_roster_mode(uuid, text, text), public.assign_roster_shift(uuid, date, text, uuid, uuid[], text) from public, anon, service_role;
grant execute on function public.roster_period(uuid, date, integer), public.roster_on_duty(uuid, timestamptz), public.set_facility_roster(uuid, date, uuid[], uuid[], text), public.set_roster_mode(uuid, text, text), public.assign_roster_shift(uuid, date, text, uuid, uuid[], text) to authenticated;
-- The daily run and the alerts (stage 2) call these on the server as well.
grant execute on function public.roster_crew_on(uuid, date, text), public.roster_pairs(uuid, date), public.roster_pair_month(uuid, integer, date), public.roster_shift(uuid, date, text), public.roster_shift_of(uuid, timestamptz) to service_role;

commit;
