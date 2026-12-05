begin;
-- M55 (owner, 4 Dec 2026, Copied parties on a Facility 2 Work Order): "A copied party is not an active user" stopped
-- every save, and "Exclude any staff from Facility One".
-- 1. Only people ADDED in this save are checked; people already copied stay even if they have not signed in yet (the
--    Checking Technician is copied automatically and may not have signed in).
-- 2. A person added must be on the staff of the Work Order's facility (or a Super-Administrator), and must have signed
--    in at least once; the message names him.
-- 3. People copied automatically are never removed by a save: the Lead Technician, the Checking Technician and Finance.

create or replace function public.set_work_order_copied_parties(p_work_order_id uuid, p_profile_ids uuid[])
returns jsonb language plpgsql security definer set search_path=pg_catalog as $function$
declare actor jsonb:=public.work_order_actor(); w public.work_orders%rowtype; party uuid; previous uuid[]; v_name text; kept uuid[];
begin
  if actor is null then return public.work_order_result_error('ACCESS_DENIED','An active authenticated profile is required.'); end if;
  select * into w from public.work_orders where id=p_work_order_id for update;
  if not found then return public.work_order_result_error('NOT_FOUND','Work order not found.'); end if;
  if w.status in ('closed','cancelled') then return public.work_order_result_error('TERMINAL_IMMUTABLE','Closed and cancelled work orders are immutable.'); end if;
  if not (public.work_order_preparer_permitted(w.id)
    or (actor->>'role' in ('approver','supervisor','facility_manager','administrator') and public.approval_facility_permitted(w.facility_id))) then
    return public.work_order_result_error('ACCESS_DENIED','Only the preparer or an approval authority may change copied parties.'); end if;
  if coalesce(pg_catalog.array_length(p_profile_ids,1),0)>50 then return public.work_order_result_error('VALIDATION_ERROR','At most 50 copied parties.'); end if;
  select pg_catalog.array_agg(profile_id order by profile_id) into previous from public.work_order_copied_parties where work_order_id=w.id;
  foreach party in array coalesce(p_profile_ids,'{}'::uuid[]) loop
    if party = any(coalesce(previous,'{}'::uuid[])) then continue; end if;
    select coalesce(p.display_name,'This person') into v_name from public.profiles p where p.id=party;
    if not public.pilot_account_ready(party) then
      return public.work_order_result_error('INACTIVE_REFERENCE', coalesce(v_name,'This person')||' has not signed in to FMWorks yet, so cannot be copied yet. Untick him and save again.'); end if;
    if not (exists(select 1 from public.profiles p where p.id=party and p.role='administrator')
      or exists(select 1 from public.facility_memberships m where m.profile_id=party and m.facility_id=w.facility_id and m.active
        and m.effective_from<=pg_catalog.now() and (m.effective_to is null or m.effective_to>pg_catalog.now()))) then
      return public.work_order_result_error('VALIDATION_ERROR', coalesce(v_name,'This person')||' is not on the staff of this Work Order''s facility.'); end if;
  end loop;
  delete from public.work_order_copied_parties c where c.work_order_id=w.id
    and not (c.profile_id = any(coalesce(p_profile_ids,'{}'::uuid[])))
    and c.profile_id is distinct from w.second_technician_id
    and c.profile_id is distinct from w.assigned_technician_id
    and not exists(select 1 from public.profiles p where p.id=c.profile_id and p.role='finance');
  insert into public.work_order_copied_parties(work_order_id,profile_id,added_by)
    select w.id,x,(actor->>'id')::uuid from pg_catalog.unnest(coalesce(p_profile_ids,'{}'::uuid[])) x on conflict do nothing;
  select pg_catalog.array_agg(profile_id order by profile_id) into kept from public.work_order_copied_parties where work_order_id=w.id;
  insert into public.activity_logs(user_id,work_order_id,action,from_status,to_status,actor,note)
  values((actor->>'id')::uuid,w.id,'work_order_copied_parties_changed',w.status,w.status,coalesce(actor->>'display_name','Unknown user'),
    pg_catalog.jsonb_build_object('previous',previous,'copied_party_ids',kept,'requested',p_profile_ids)::text);
  return pg_catalog.jsonb_build_object('ok',true,'copied_party_ids',to_jsonb(coalesce(kept,'{}'::uuid[])));
end;$function$;
revoke all on function public.set_work_order_copied_parties(uuid,uuid[]) from public, anon, service_role;
grant execute on function public.set_work_order_copied_parties(uuid,uuid[]) to authenticated;

commit;
