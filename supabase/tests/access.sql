-- Access rules, tested as the roles the app really uses. Any failure stops the run.
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
create schema t;
grant usage on schema t to public;
create table t.passed (name text);
grant insert, select on t.passed to public;

create function t.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', name; end if;
  insert into t.passed values (name);
end $$;
-- Runs a statement and returns how many rows it touched, or the error code if it was refused.
create function t.run(q text) returns text language plpgsql as $$
declare n integer;
begin
  execute q; get diagnostics n = row_count; return n::text;
exception when others then return sqlstate;
end $$;
create function t.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', case when id is null then '' else json_build_object('sub', id, 'role', 'authenticated')::text end, false)
$$;
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users values (:A, 'a@example.com'), (:B, 'b@example.com');

\o /dev/null
-- ---------- Every table ----------
select t.ok(count(*) = 3 and bool_and(relrowsecurity), 'every table has row-level rules switched on')
  from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r';
select t.ok(not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'PUBLIC')), 'signed-out visitors are granted no table');
select t.ok(not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege('anon', oid, 'execute')), 'signed-out visitors can call no function');

-- ---------- Setting up: both students save a plan, the server saves a link for each ----------
set role authenticated;
select t.sign_in(:A);
select t.ok(t.run($$insert into public.plans (user_id, data) values ('aaaaaaaa-0000-0000-0000-000000000001', '{"owner":"A"}')$$) = '1', 'a student can save a plan');
select t.sign_in(:B);
select t.ok(t.run($$insert into public.plans (user_id, data) values ('bbbbbbbb-0000-0000-0000-000000000002', '{"owner":"B"}')$$) = '1', 'a second student can save a plan');
set role service_role;
select public.save_calendar_link(:A, 'v1.secret-a', 'BEGIN:VCALENDAR A');
select public.save_calendar_link(:B, 'v1.secret-b', 'BEGIN:VCALENDAR B');

-- ---------- Student A against student B's data ----------
set role authenticated;
select t.sign_in(:A);
select t.ok((select count(*) = 1 and min(data ->> 'owner') = 'A' from public.plans), 'A sees only their own plan');
select t.ok((select count(*) = 0 from public.plans where user_id = :B), 'A cannot read B''s plan by asking for it');
select t.ok(t.run($$update public.plans set data = '{"owner":"hacked"}' where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$) = '0', 'A cannot change B''s plan');
select t.ok(t.run($$delete from public.plans where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$) = '0', 'A cannot delete B''s plan');
select t.ok(t.run($$insert into public.plans (user_id, data) values ('bbbbbbbb-0000-0000-0000-000000000002', '{}') on conflict (user_id) do update set data = excluded.data$$) = '42501', 'A cannot write over B''s plan with an upsert');
select t.ok(t.run($$update public.plans set user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$) = '42501', 'A cannot hand their plan to B');
select t.ok(t.run($$update public.plans set revision = 99$$) = '42501', 'a student cannot set the revision');
select t.ok((select count(*) = 1 and min(calendar) = 'BEGIN:VCALENDAR A' from public.calendar_links), 'A sees only their own calendar copy');
select t.ok(t.run($$delete from public.calendar_links where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$) = '0', 'A cannot remove B''s link');
select t.ok(t.run($$update public.calendar_links set calendar = 'x'$$) = '42501', 'a student cannot change a calendar copy');

-- ---------- The link is a secret ----------
select t.ok(t.run('select * from public.calendar_link_secrets') = '42501', 'a student cannot read any saved link, even their own');
select t.ok(t.run('select * from public.claim_calendar_links(10)') = '42501', 'a student cannot call the server''s refresh function');
select t.ok(t.run($$select public.save_calendar_link('bbbbbbbb-0000-0000-0000-000000000002', 'v1.x', 'x')$$) = '42501', 'a student cannot save a link for someone else');
select t.ok(t.run($$select public.record_calendar_check('bbbbbbbb-0000-0000-0000-000000000002', 'v1.x', 'x', null)$$) = '42501', 'a student cannot write a refresh result');

-- ---------- Signed out, and signed in without an id ----------
select t.sign_in(null);
select t.ok((select count(*) = 0 from public.plans), 'no id in the sign-in means no rows');
select t.ok(t.run('select public.delete_my_account()') = 'P0001', 'deleting an account needs a signed-in student');
set role anon;
select t.ok(t.run('select * from public.plans') = '42501', 'signed-out visitors cannot read plans');
select t.ok(t.run('select * from public.calendar_links') = '42501', 'signed-out visitors cannot read calendars');
select t.ok(t.run('select * from public.calendar_link_secrets') = '42501', 'signed-out visitors cannot read links');
select t.ok(t.run('select public.delete_my_account()') = '42501', 'signed-out visitors cannot delete accounts');

-- ---------- Two devices ----------
set role authenticated;
select t.sign_in(:A);
select t.ok(t.run($$update public.plans set data = '{"owner":"A","n":2}' where revision = 1$$) = '1', 'a save from the latest revision works');
select t.ok(t.run($$update public.plans set data = '{"owner":"A","n":3}' where revision = 1$$) = '0', 'a save from an old revision changes nothing');
select t.ok((select revision = 2 and data ->> 'n' = '2' from public.plans), 'the newer save is kept');
select t.ok(t.run($$update public.plans set data = '[]'$$) = '23514', 'a plan must be an object');
select t.ok(t.run($$update public.plans set data = jsonb_build_object('x', repeat('x', 2000001))$$) = '23514', 'an oversized plan is refused');

-- ---------- Refreshing links ----------
reset role;
update public.calendar_links set checked_at = now() - interval '9 hours', fetched_at = now() - interval '9 hours';
set role service_role;
select t.ok((select count(*) = 1 from public.claim_calendar_links(1)), 'the server claims only as many links as it asks for');
select t.ok((select count(*) = 1 from public.claim_calendar_links(10)), 'and the other one next');
select t.ok((select count(*) = 0 from public.claim_calendar_links(10)), 'a link is not tried again within 8 hours');
select public.record_calendar_check(:A, 'v1.secret-a', null, 'unreachable');
select t.ok((select calendar = 'BEGIN:VCALENDAR A' and problem = 'unreachable' and fetched_at < now() - interval '8 hours' from public.calendar_links where user_id = :A), 'a failed refresh keeps the last good copy and its date');
select public.record_calendar_check(:A, 'v1.secret-a', 'BEGIN:VCALENDAR A2', null);
select t.ok((select calendar = 'BEGIN:VCALENDAR A2' and problem is null and fetched_at > now() - interval '1 minute' from public.calendar_links where user_id = :A), 'a good refresh replaces the copy and clears the problem');
select public.record_calendar_check(:A, 'v1.replaced-link', 'BEGIN:VCALENDAR old', null);
select t.ok((select calendar = 'BEGIN:VCALENDAR A2' from public.calendar_links where user_id = :A), 'a result for a link that was replaced is ignored');
reset role;
update public.calendar_links set checked_at = now() - interval '9 hours', fetched_at = now() - interval '15 days' where user_id = :B;
set role service_role;
select t.ok((select count(*) = 0 from public.claim_calendar_links(10)), 'a link that has failed for 14 days is left alone');

-- ---------- Removing and deleting ----------
set role authenticated;
select t.sign_in(:A);
select t.ok(t.run('delete from public.calendar_links') = '1', 'a student can remove their link');
reset role;
select t.ok((select count(*) = 0 from public.calendar_link_secrets where user_id = :A), 'removing it also removes the encrypted link');
set role authenticated;
select t.sign_in(:B);
select public.delete_my_account();
reset role;
select t.ok((select count(*) = 1 from auth.users) and (select count(*) = 1 from public.plans) and (select count(*) = 0 from public.calendar_links)
  and (select count(*) = 0 from public.calendar_link_secrets), 'deleting an account removes everything of B''s and nothing of A''s');
\o
select count(*) || ' database checks passed' from t.passed;
