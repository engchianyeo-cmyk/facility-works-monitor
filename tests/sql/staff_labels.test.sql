\set ON_ERROR_STOP on
-- M47 (owner, 1 Dec 2026): the staff label (post) beside a person's name on Our team. Rolls back.
begin;
create function pg_temp.assert_true(value boolean,message text) returns void language plpgsql as $$
begin if value is not true then raise exception 'Staff label regression: %',message; end if; end;$$;
select pg_temp.assert_true(exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='staff_label'),'profiles.staff_label exists');
insert into auth.users(id,email,raw_user_meta_data) values ('1d470000-0000-4000-8000-000000000001','m47.1@example.test','{"display_name":"Ahmad Rahim (UAT)"}');
select set_config('fmworks.profile_admin_rpc','on',true);
update public.profiles set staff_label='Facility 2 - Technician 1' where id='1d470000-0000-4000-8000-000000000001';
select pg_temp.assert_true((select staff_label='Facility 2 - Technician 1' from public.profiles where id='1d470000-0000-4000-8000-000000000001'),'a post is kept');
do $$ begin
  begin update public.profiles set staff_label=' ' where id='1d470000-0000-4000-8000-000000000001'; raise exception 'Staff label regression: a blank post was accepted';
  exception when check_violation then null; end;
end $$;
select 'staff_labels tests passed' as result;
rollback;
