-- M47 (owner, 1 Dec 2026 14:34): "include Facility 2 - Technician 1 for Ahmad Rahim and also for the rest of the staff
-- under Our team". A staff label (the person's post, e.g. "Facility 2 - Technician 1") kept beside the display name, so the
-- test names "(UAT)" can be matched to the posts used in earlier guides and logins. Shown on Our team under the name.
-- Set by the Super-Administrator (data script, logged); not used for any permission.
begin;
alter table public.profiles add column if not exists staff_label text
  check (staff_label is null or pg_catalog.length(pg_catalog.btrim(staff_label)) between 2 and 80);
comment on column public.profiles.staff_label is 'The person''s post, e.g. "Facility 2 - Technician 1"; shown beside the name on Our team. Display only.';
commit;
