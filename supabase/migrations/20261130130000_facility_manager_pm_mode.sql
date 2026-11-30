-- M41 (owner, 30 Nov 2026 18:01): the Facility Manager may change his own facility's planned maintenance setting
-- (Off / Plan only / Full for critical equipment only / Full), with a reason, the Super-Administrator copied — as for the
-- per-facility procurement policy (D-82). The Super-Administrator may still change any facility; when he does, the
-- facility's Facility Manager is told. The copy is an in-app notice ("pm_mode_changed"), tied to the facility.
begin;

alter table public.notification_outbox add column if not exists facility_id uuid references public.sites(id) on delete restrict;
alter table public.notification_outbox drop constraint notification_outbox_target_check;
alter table public.notification_outbox add constraint notification_outbox_target_check check(
  work_order_id is not null or incident_id is not null or pm_occurrence_id is not null or facility_id is not null
);
create index if not exists notification_outbox_facility_idx on public.notification_outbox(facility_id, created_at desc) where facility_id is not null;

create or replace function public.admin_set_pm_mode(p_facility_id uuid, p_mode text, p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $function$
declare actor jsonb := public.work_order_actor(); v_actor uuid; v_previous text; v_reason text := pg_catalog.btrim(coalesce(p_reason, '')); v_site text; v_stamp text;
begin
  if actor is null then return public.pm_result_error('ACCESS_DENIED', 'Please sign in.'); end if;
  v_actor := (actor ->> 'id')::uuid;
  if not (actor ->> 'role' = 'administrator'
          or (actor ->> 'role' = 'facility_manager' and public.active_facility_member(p_facility_id, 'facility_manager', v_actor))) then
    return public.pm_result_error('ACCESS_DENIED', 'The Facility Manager of this facility or the Super-Administrator changes the planned maintenance setting.'); end if;
  if p_mode is null or p_mode not in ('off','plan_only','full','full_critical') then return public.pm_result_error('VALIDATION_ERROR', 'Choose Off, Plan only, Full or Full for critical equipment only.'); end if;
  if pg_catalog.length(v_reason) < 5 then return public.pm_result_error('VALIDATION_ERROR', 'Give a reason of at least 5 characters.'); end if;
  select name into v_site from public.sites where id = p_facility_id and is_active;
  if v_site is null then return public.pm_result_error('NOT_FOUND', 'Facility not found.'); end if;
  v_previous := public.facility_pm_mode(p_facility_id);
  if v_previous = p_mode then return pg_catalog.jsonb_build_object('ok', true, 'code', 'NO_CHANGE'); end if;
  insert into public.facility_settings(facility_id, pm_mode, updated_by, updated_at) values (p_facility_id, p_mode, v_actor, pg_catalog.now())
  on conflict (facility_id) do update set pm_mode = excluded.pm_mode, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into public.facility_settings_history(facility_id, previous, next, reason, changed_by)
  values (p_facility_id, pg_catalog.jsonb_build_object('pm_mode', v_previous), pg_catalog.jsonb_build_object('pm_mode', p_mode), v_reason, v_actor);
  -- Copy: every active Super-Administrator and the facility's Facility Manager(s), except the person who changed it.
  v_stamp := pg_catalog.to_char(pg_catalog.clock_timestamp() at time zone 'UTC', 'YYYYMMDDHH24MISSUS');
  insert into public.notification_outbox(facility_id, event_type, event_key, recipient_user_id, recipient_profile_id, recipient_email, channel, payload, delivery_status, provider, result_code)
  select p_facility_id, 'pm_mode_changed', 'pm_mode:' || p_facility_id::text || ':' || v_stamp, p.id, p.id, p.email, null,
    pg_catalog.jsonb_build_object('facility_id', p_facility_id, 'facility', v_site, 'previous', v_previous, 'next', p_mode, 'reason', v_reason,
      'changed_by', coalesce(actor ->> 'display_name', actor ->> 'name'), 'changed_by_role', actor ->> 'role'),
    'pending', 'in_app', 'IN_APP_ONLY'
  from public.profiles p
  where p.is_active and p.deleted_at is null and p.id <> v_actor
    and (p.role = 'administrator' or public.active_facility_member(p_facility_id, 'facility_manager', p.id));
  return pg_catalog.jsonb_build_object('ok', true, 'previous', v_previous, 'pm_mode', p_mode);
end;
$function$;
revoke all on function public.admin_set_pm_mode(uuid, text, text) from public, anon, service_role;
grant execute on function public.admin_set_pm_mode(uuid, text, text) to authenticated;

commit;
