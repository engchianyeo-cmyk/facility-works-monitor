-- M53 (UAT 3 Dec 2026, FW-2026-0012): after the shift handover moved the job to Chandra Kumar, the Work Order page
-- still named Ahmad Rahim as Lead Technician, because the handovers (manual and automatic, M41/M52) change
-- assigned_technician_id but not the stored name in assigned_to. From now on, whenever the Technician changes and
-- the same statement does not set a new name itself, the name follows the Technician. Open jobs are corrected.

begin;

create or replace function public.work_order_lead_name_follows()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_technician_id is not null
     and new.assigned_technician_id is distinct from old.assigned_technician_id
     and new.assigned_to is not distinct from old.assigned_to then
    select coalesce(p.display_name, new.assigned_to) into new.assigned_to from public.profiles p where p.id = new.assigned_technician_id;
  end if;
  return new;
end;
$$;
revoke all on function public.work_order_lead_name_follows() from public, anon, authenticated;

drop trigger if exists work_order_lead_name_follows on public.work_orders;
create trigger work_order_lead_name_follows before update of assigned_technician_id on public.work_orders
for each row execute function public.work_order_lead_name_follows();

-- Correct open jobs whose stored name is not their Lead Technician's (logged).
do $$
declare w record;
begin
  for w in select o.id, o.status, o.assigned_to as old_name, p.display_name as new_name
           from public.work_orders o join public.profiles p on p.id = o.assigned_technician_id
           where o.status in ('draft','submitted','approved','assigned','in_progress','completed')
             and p.display_name is not null and o.assigned_to is distinct from p.display_name loop
    update public.work_orders set assigned_to = w.new_name where id = w.id;
    insert into public.activity_logs(work_order_id, action, from_status, to_status, actor, note)
    values (w.id, 'work_order_lead_name_corrected', w.status, w.status, 'FMWorks (M53)',
      pg_catalog.jsonb_build_object('previous_name', w.old_name, 'name', w.new_name)::text);
  end loop;
end;
$$;

commit;
