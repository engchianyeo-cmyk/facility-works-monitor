-- One-off Preview UAT data (owner, 2 Dec 2026 22:14): "Provide names for the Facility 2 Supervisors and also keep their
-- original name." Like the Technicians (30 Nov, 1 Dec), each Facility 2 Supervisor named "Facility 2 - Supervisor N"
-- gets a clear made-up name ending "(UAT)" (all start with S for Supervisor), and the original name is kept as the
-- post shown under the name on Our team (staff_label, M47). 1 = Samuel Koh, 2 = Siti Rahman, 3 = Steven Raj,
-- 4 = Sharon Lee. Only the display name and the post change (email, password, role, crew on the Duty roster and
-- history stay). Display name through the app's own function (admin_update_profile) as the Super-Administrator
-- (engchian.yeo@gmail.com); both changes logged. Running it twice changes nothing more (only names still in the old
-- form are renamed). The output also lists every Facility 2 Supervisor as they stand.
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
create temp table uat_names(n int primary key, new_name text) on commit drop;
insert into uat_names values (1,'Samuel Koh (UAT)'),(2,'Siti Rahman (UAT)'),(3,'Steven Raj (UAT)'),(4,'Sharon Lee (UAT)');
create temp table uat_renamed(old_name text, new_name text, post text, email text) on commit drop;
do $m$
declare admin uuid; fac uuid; p record; v_new text; v_admin_name text; r jsonb;
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  if not exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'staff_label') then
    raise exception 'M47 (staff labels) is not applied yet; nothing changed'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  select display_name into v_admin_name from public.profiles where id = admin;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for p in select pr.id, pr.display_name, pr.email, (regexp_match(pr.display_name, '^Facility 2 - Supervisor ([1-4])$'))[1]::int n
           from public.profiles pr where pr.deleted_at is null and pr.role = 'supervisor'
             and pr.display_name ~ '^Facility 2 - Supervisor [1-4]$' and public.active_facility_member(fac, 'supervisor', pr.id) loop
    select new_name into v_new from uat_names where n = p.n;
    r := public.admin_update_profile(p.id, jsonb_build_object('display_name', v_new));
    if r is not null and jsonb_typeof(r) = 'object' and (r ? 'ok') and not coalesce((r ->> 'ok')::boolean, false) then
      raise exception '% not renamed, nothing changed: %', p.display_name, r; end if;
    perform set_config('fmworks.profile_admin_rpc', 'on', true);
    update public.profiles set staff_label = p.display_name where id = p.id;
    perform set_config('fmworks.profile_admin_rpc', 'off', true);
    insert into public.activity_logs(user_id, action, actor, note)
    values (admin, 'profile_staff_label_set', v_admin_name, jsonb_build_object('profile_id', p.id, 'name', v_new, 'staff_label', p.display_name,
      'reason', 'Supervisor given a test name; the original name kept as the post (owner, 2 Dec 2026)')::text);
    insert into uat_renamed values (p.display_name, v_new, p.display_name, p.email);
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select old_name, new_name, post as "kept as post", email from uat_renamed order by old_name;
\echo 'Facility 2 Supervisors now:'
select pr.display_name as name, pr.staff_label as post, pr.email from public.profiles pr
where pr.role = 'supervisor' and pr.deleted_at is null and public.active_facility_member(current_setting('fmw.fac2')::uuid, 'supervisor', pr.id)
order by pr.staff_label nulls last, pr.display_name;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
