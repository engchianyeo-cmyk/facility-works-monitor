-- F2-68 (owner, 8 Dec 2026): "This is a NO NO" — a Finance notice must never be thrown away silently.
-- The 7 Dec notices for FW-2026-0007 were discarded because the recipient was Finance but not a member of the
-- Work Order's facility. The notice is still not delivered to that person (the facility guard stays), but it is
-- no longer lost: every active Super-Administrator gets an in-app/email alert naming the Work Order and the facility.
-- Additive and idempotent: replaces one function; the existing triggers keep using it.

begin;

create or replace function public.guard_finance_facility_recipient() returns trigger
language plpgsql security definer set search_path = pg_catalog as $function$
declare
  person uuid;
  fac uuid;
  fac_name text;
  original_event text;
  original_role text;
  admin record;
begin
  if TG_TABLE_NAME = 'work_order_copied_parties' then person := NEW.profile_id;
  else person := coalesce(NEW.recipient_profile_id, NEW.recipient_user_id); end if;
  if person is null or NEW.work_order_id is null then return NEW; end if;
  select p.role into original_role from public.profiles p where p.id = person and p.role in ('finance','facility_administrator');
  if original_role is null then return NEW; end if;
  select w.facility_id into fac from public.work_orders w where w.id = NEW.work_order_id;
  if fac is null or exists(select 1 from public.profiles p where p.id = person
       and public.active_facility_member(fac, p.role, p.id)) then return NEW; end if;

  -- Not a member of this Work Order's facility. Do not deliver the original row, but tell every active
  -- Super-Administrator, with enough detail to fix the staffing and check the invoice.
  select s.name into fac_name from public.sites s where s.id = fac;
  if TG_TABLE_NAME = 'work_order_copied_parties' then original_event := 'work_order_copied_party_not_delivered';
  else original_event := NEW.event_type; end if;
  begin
    for admin in
      select p.id, p.email from public.profiles p
      where p.role = 'administrator' and p.is_active and p.deleted_at is null and coalesce(p.email, '') <> ''
    loop
      insert into public.notification_outbox(
        work_order_id, event_type, event_key, recipient_user_id, recipient_profile_id, recipient_email,
        channel, payload, delivery_status)
      values (
        NEW.work_order_id, 'finance_notice_undeliverable',
        'finance_notice_undeliverable:' || NEW.work_order_id::text || ':' || original_event || ':' || person::text || ':' || admin.id::text,
        admin.id, admin.id, admin.email, 'email',
        jsonb_build_object(
          'work_order_id', NEW.work_order_id,
          'facility_id', fac,
          'facility', fac_name,
          'original_event', original_event,
          'original_recipient_id', person,
          'original_recipient_role', original_role,
          'table', TG_TABLE_NAME,
          'message', 'A Finance notice could not be delivered because this facility has no Finance member.'),
        'pending')
      on conflict do nothing;
    end loop;
  exception when others then
    -- Never block the Work Order action because the alert could not be written; leave a visible warning instead.
    raise warning 'finance_notice_undeliverable alert failed for work order %: %', NEW.work_order_id, sqlerrm;
  end;
  return null;   -- the original notice is not delivered to a non-member, but it is no longer lost silently
end;$function$;
revoke all on function public.guard_finance_facility_recipient() from public, anon, authenticated, service_role;

-- The triggers created in 20261115120000 keep pointing at this function. Re-create them only if missing, so the
-- migration also works on a database where that earlier migration was applied but the triggers were dropped.
drop trigger if exists guard_finance_facility_recipient on public.notification_outbox;
create trigger guard_finance_facility_recipient before insert on public.notification_outbox
  for each row execute function public.guard_finance_facility_recipient();
drop trigger if exists guard_finance_facility_recipient on public.work_order_copied_parties;
create trigger guard_finance_facility_recipient before insert on public.work_order_copied_parties
  for each row execute function public.guard_finance_facility_recipient();

commit;
