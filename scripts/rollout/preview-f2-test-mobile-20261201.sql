-- One-off Preview UAT data (owner, 1 Dec 2026 09:01): to test "Message on WhatsApp" with one phone, every Technician,
-- Supervisor and the Facility Manager of Facility 2 gets the owner's mobile 9155 5690 as work mobile (contact_number),
-- so each WhatsApp message opens the owner's own chat. Only the work mobile changes. Through the app's own function
-- (admin_update_profile) as the Super-Administrator (engchian.yeo@gmail.com); audited. Running it twice changes
-- nothing more. Before go-live: replace with real work mobiles or clear them.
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
create temp table test_mobile(name text, role text, before text, after text) on commit drop;
do $m$
declare admin uuid; fac uuid; p record; v_mobile constant text := '9155 5690';
begin
  if current_user <> 'postgres' then raise exception 'Run as postgres (set role postgres)'; end if;
  admin := nullif(current_setting('fmw.admin'), '')::uuid; fac := nullif(current_setting('fmw.fac2'), '')::uuid;
  if admin is null or not public.pilot_account_ready(admin) then raise exception 'Super-Administrator not found or not ready; nothing changed'; end if;
  if fac is null then raise exception 'No active facility named "Facility 2..."; nothing changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', admin::text, true), set_config('request.jwt.claim.role', 'authenticated', true);
  for p in select distinct pr.id, pr.display_name, m.membership_role, pr.contact_number
           from public.facility_memberships m join public.profiles pr on pr.id = m.profile_id
           where m.facility_id = fac and m.active and (m.effective_to is null or m.effective_to > now())
             and m.membership_role in ('technician','supervisor','facility_manager') and pr.is_active and pr.deleted_at is null
           order by m.membership_role, pr.display_name loop
    if p.contact_number is not distinct from v_mobile then
      insert into test_mobile values (p.display_name, p.membership_role, p.contact_number, 'unchanged'); continue; end if;
    perform public.admin_update_profile(p.id, jsonb_build_object('contact_number', v_mobile));
    insert into test_mobile values (p.display_name, p.membership_role, coalesce(p.contact_number, '(none)'), v_mobile);
  end loop;
  perform set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
end;
$m$;
\o
select role, name, before, after from test_mobile order by role, name;
\if :{?apply}
  \echo 'apply=yes: committing.'
  commit;
\else
  \echo 'Dry run only: rolled back. Run again with -v apply=yes to keep it.'
  rollback;
\endif
