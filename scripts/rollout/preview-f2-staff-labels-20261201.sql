-- One-off Preview UAT data (owner, 1 Dec 2026 14:34): show each Facility 2 person's post beside the name on Our team,
-- e.g. "Facility 2 - Technician 1" under "Ahmad Rahim (UAT)". Needs M47 (profiles.staff_label). The 8 test Technicians
-- were renamed on 30 Nov in post order (1 = Ahmad Rahim ... 8 = Hari Nair); Supervisors and the Facility Manager keep a
-- post equal to their name (so nothing extra shows for them). Only staff_label changes; each change is logged as the
-- Super-Administrator (engchian.yeo@gmail.com). Running it twice changes nothing more.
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
create temp table posts(name text primary key, post text) on commit drop;
insert into posts values ('Ahmad Rahim (UAT)','Facility 2 - Technician 1'),('Ben Tan (UAT)','Facility 2 - Technician 2'),
  ('Chandra Kumar (UAT)','Facility 2 - Technician 3'),('David Lim (UAT)','Facility 2 - Technician 4'),('Eric Wong (UAT)','Facility 2 - Technician 5'),
  ('Farid Ismail (UAT)','Facility 2 - Technician 6'),('Gary Ng (UAT)','Facility 2 - Technician 7'),('Hari Nair (UAT)','Facility 2 - Technician 8');
create temp table labelled(role text, name text, before text, after text) on commit drop;
do $m$
declare admin uuid; fac uuid; p record; v_post text; v_admin_name text;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if not exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'staff_label') then
    raise exception 'M47 (staff labels) is not applied yet; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  select display_name into v_admin_name from public.profiles where id = admin;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('fmworks.profile_admin_rpc', 'on', true);
  for p in select distinct pr.id, pr.display_name, pr.staff_label, m.membership_role from public.facility_memberships m join public.profiles pr on pr.id = m.profile_id
           where m.facility_id = fac and m.active and (m.effective_to is null or m.effective_to > now())
             and m.membership_role in ('facility_manager','supervisor','technician') and pr.is_active and pr.deleted_at is null
           order by m.membership_role, pr.display_name loop
    v_post := coalesce((select post from posts where name = p.display_name), p.display_name);
    if p.staff_label is not distinct from v_post then insert into labelled values (p.membership_role, p.display_name, p.staff_label, 'unchanged'); continue; end if;
    update public.profiles set staff_label = v_post where id = p.id;
    insert into public.activity_logs(user_id, action, actor, note)
    values (admin, 'profile_staff_label_set', v_admin_name, jsonb_build_object('profile_id', p.id, 'name', p.display_name, 'previous', p.staff_label, 'staff_label', v_post,
      'reason', 'Show the post beside the test name on Our team (owner, 1 Dec 2026)')::text);
    insert into labelled values (p.membership_role, p.display_name, coalesce(p.staff_label, '(none)'), v_post);
  end loop;
  perform set_config('fmworks.profile_admin_rpc', 'off', true), set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select role, name, before, after from labelled order by role, name;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
