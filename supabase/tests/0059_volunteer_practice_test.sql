-- Test script for 0059_volunteer_practice.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks:
--   - the table kit_practice: its columns and key (email, role); RLS on with no policies; lower-case emails only;
--   - kit_practice_finish: stored by lower-case email; a second finish keeps one row with a later time; an empty
--     email and a role outside the volunteer roles (admin, staff, none) refused, with nothing stored;
--   - kit_practice_reset: clears that role only; again: nothing to clear; an empty email and a bad role refused;
--   - the rights.
-- Test rows use the emails test0059-…@test.local. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.no(p_res jsonb, p_message text) returns boolean language sql as $$
  select not coalesce((p_res->>'ok')::boolean, true) and p_res->>'message' = p_message
$$;

do $$
declare
  a text := 'test0059-a@test.local';
  b text := 'test0059-b@test.local';
  res jsonb;
  t1 timestamptz;
  d text;
  out text := '';
  fails int;
begin
  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('table kit_practice (email, role, finished_at), key (email, role)',
    (select count(*) from information_schema.columns where table_name = 'kit_practice'
       and column_name in ('email', 'role', 'finished_at')) = 3
    and (select array_agg(att.attname::text order by att.attname)
         from pg_index i join pg_attribute att on att.attrelid = i.indrelid and att.attnum = any(i.indkey)
         where i.indrelid = 'kit_practice'::regclass and i.indisprimary) = array['email', 'role'], null);
  out := out || pg_temp.chk('RLS on, no policies: service role only',
    (select relrowsecurity from pg_class where oid = 'kit_practice'::regclass)
    and not exists (select 1 from pg_policies where tablename = 'kit_practice'), null);
  begin
    insert into kit_practice (email, role) values ('Test0059-X@test.local', 'desk');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('the table refuses an upper-case email', d = 'refused', to_jsonb(d));
  begin
    insert into kit_practice (email, role) values ('test0059-x@test.local', 'admin');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('the table refuses a role that is not a volunteer role', d = 'refused', to_jsonb(d));

  delete from kit_practice where email in (a, b);

  -- -------------------------------------------------------------------------------------------- 2. Finish
  res := kit_practice_finish('  Test0059-A@Test.Local ', 'Desk');
  out := out || pg_temp.chk('finish: stored by lower-case email and role, with its time',
    coalesce((res->>'ok')::boolean, false) and res->>'finishedAt' is not null
    and exists (select 1 from kit_practice where email = a and role = 'desk'), res);
  select finished_at into t1 from kit_practice where email = a and role = 'desk';
  res := kit_practice_finish(a, 'desk');
  out := out || pg_temp.chk('finish again: still one row, a later time',
    coalesce((res->>'ok')::boolean, false) and (select count(*) from kit_practice where email = a) = 1
    and (select finished_at > t1 from kit_practice where email = a and role = 'desk'), res);
  res := kit_practice_finish('', 'desk');
  out := out || pg_temp.chk('finish: an empty email refused', pg_temp.no(res, 'Sign in first'), res);
  res := kit_practice_finish(b, 'admin');
  out := out || pg_temp.chk('finish: admin is not a volunteer role', pg_temp.no(res, 'Not a volunteer role: admin'), res);
  res := kit_practice_finish(b, 'staff');
  out := out || pg_temp.chk('finish: staff is not a volunteer role', pg_temp.no(res, 'Not a volunteer role: staff'), res);
  res := kit_practice_finish(b, null);
  out := out || pg_temp.chk('finish: no role refused', pg_temp.no(res, 'Not a volunteer role: (none)'), res);
  out := out || pg_temp.chk('finish: nothing stored for a refusal',
    not exists (select 1 from kit_practice where email = b), null);

  -- -------------------------------------------------------------------------------------------- 3. Reset
  perform kit_practice_finish(a, 'picker');
  res := kit_practice_reset(' TEST0059-A@test.local', 'DESK');
  out := out || pg_temp.chk('reset: clears that role only',
    coalesce((res->>'ok')::boolean, false) and coalesce((res->>'cleared')::boolean, false)
    and not exists (select 1 from kit_practice where email = a and role = 'desk')
    and exists (select 1 from kit_practice where email = a and role = 'picker'), res);
  res := kit_practice_reset(a, 'desk');
  out := out || pg_temp.chk('reset again: nothing to clear',
    coalesce((res->>'ok')::boolean, false) and not coalesce((res->>'cleared')::boolean, true), res);
  res := kit_practice_reset('', 'desk');
  out := out || pg_temp.chk('reset: an empty email refused', pg_temp.no(res, 'No email'), res);
  res := kit_practice_reset(a, 'boss');
  out := out || pg_temp.chk('reset: a bad role refused, nothing cleared',
    pg_temp.no(res, 'Not a volunteer role: boss')
    and exists (select 1 from kit_practice where email = a and role = 'picker'), res);

  -- -------------------------------------------------------------------------------------------- 4. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_practice_finish(text, text)'),
    ('kit_practice_reset(text, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new functions: service role only (2)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
