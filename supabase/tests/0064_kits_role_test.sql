-- Test script for 0064_kits_role.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks the Kits volunteer role (design: docs/short-codes-design.md section 7; plan: docs/kits-role-plan.md):
--   - the shape: admin_allowlist_role_check and kit_practice_role_check list every role, kits among them;
--   - admin_allowlist: a kits volunteer is accepted, a made-up role refused, staff without a level still refused;
--   - kit_practice: a kits row is accepted;
--   - kit_practice_finish / kit_practice_reset: kits accepted (trimmed, any case), a made-up role refused, every
--     older volunteer role still accepted;
--   - the rights.
-- Test rows use the emails test0064-…@test.local. Everything is rolled back.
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

-- The roles a check constraint allows, sorted: the quoted words of its definition.
create or replace function pg_temp.roles_of(p_con text) returns text[] language sql as $$
  select coalesce(array_agg(m[1] order by m[1]), '{}')
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z]+)''', 'g') m
  where c.conname = p_con
$$;

do $$
declare
  a text := 'test0064-a@test.local';
  b text := 'test0064-b@test.local';
  c text := 'test0064-c@test.local';
  r text;
  res jsonb;
  bad jsonb := '[]'::jsonb;
  d text;
  out text := '';
  fails int;
begin
  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('admin_allowlist_role_check: admin, staff and the 8 volunteer roles, kits among them',
    pg_temp.roles_of('admin_allowlist_role_check')
      = array['admin', 'desk', 'handover', 'inbound', 'kits', 'picker', 'print', 'restock', 'staff', 'tv'],
    to_jsonb(pg_temp.roles_of('admin_allowlist_role_check')));
  out := out || pg_temp.chk('kit_practice_role_check: the 8 volunteer roles, kits among them',
    pg_temp.roles_of('kit_practice_role_check')
      = array['desk', 'handover', 'inbound', 'kits', 'picker', 'print', 'restock', 'tv'],
    to_jsonb(pg_temp.roles_of('kit_practice_role_check')));
  out := out || pg_temp.chk('admin_allowlist_level_check (0058) still there',
    exists (select 1 from pg_constraint where conname = 'admin_allowlist_level_check'), null);

  delete from admin_allowlist where email in (a, b, c);
  delete from kit_practice where email in (a, b, c);

  -- -------------------------------------------------------------------------------------------- 2. The allowlist
  begin
    insert into admin_allowlist (email, role) values (a, 'kits');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('admin_allowlist: a kits volunteer is accepted', d = 'inserted', to_jsonb(d));
  begin
    insert into admin_allowlist (email, role) values (b, 'kitter');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('admin_allowlist: a made-up role is refused', d = 'refused', to_jsonb(d));
  begin
    insert into admin_allowlist (email, role) values (c, 'staff');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('admin_allowlist: staff without a level is still refused', d = 'refused', to_jsonb(d));

  -- -------------------------------------------------------------------------------------------- 3. The practice table
  begin
    insert into kit_practice (email, role) values (b, 'kits');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('kit_practice: a kits row is accepted', d = 'inserted', to_jsonb(d));
  begin
    insert into kit_practice (email, role) values (c, 'kitter');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('kit_practice: a made-up role is refused', d = 'refused', to_jsonb(d));
  delete from kit_practice where email in (a, b, c);

  -- -------------------------------------------------------------------------------------------- 4. Finish and reset
  res := kit_practice_finish(a, 'kits');
  out := out || pg_temp.chk('finish kits: ok, with its time, one row',
    coalesce((res->>'ok')::boolean, false) and res->>'finishedAt' is not null
    and (select count(*) from kit_practice where email = a and role = 'kits') = 1, res);
  res := kit_practice_finish(' TEST0064-A@test.local ', ' KITS ');
  out := out || pg_temp.chk('finish " KITS ": trimmed and lower-cased onto the same row',
    coalesce((res->>'ok')::boolean, false) and (select count(*) from kit_practice where email = a) = 1, res);
  res := kit_practice_finish(b, 'kitter');
  out := out || pg_temp.chk('finish: a made-up role refused, nothing stored',
    pg_temp.no(res, 'Not a volunteer role: kitter') and not exists (select 1 from kit_practice where email = b), res);
  res := kit_practice_finish(b, 'admin');
  out := out || pg_temp.chk('finish: admin is still not a volunteer role', pg_temp.no(res, 'Not a volunteer role: admin'), res);

  foreach r in array array['desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv'] loop
    res := kit_practice_finish(c, r);
    if not coalesce((res->>'ok')::boolean, false) then bad := bad || jsonb_build_object(r, res); end if;
  end loop;
  out := out || pg_temp.chk('finish: every older volunteer role still accepted (7)',
    bad = '[]'::jsonb and (select count(*) from kit_practice where email = c) = 7, bad);

  perform kit_practice_finish(a, 'inbound');
  res := kit_practice_reset(a, 'Kits');
  out := out || pg_temp.chk('reset kits: clears kits only',
    coalesce((res->>'ok')::boolean, false) and coalesce((res->>'cleared')::boolean, false)
    and not exists (select 1 from kit_practice where email = a and role = 'kits')
    and exists (select 1 from kit_practice where email = a and role = 'inbound'), res);
  res := kit_practice_reset(a, 'kits');
  out := out || pg_temp.chk('reset kits again: nothing to clear',
    coalesce((res->>'ok')::boolean, false) and not coalesce((res->>'cleared')::boolean, true), res);
  res := kit_practice_reset(a, 'kitter');
  out := out || pg_temp.chk('reset: a made-up role refused', pg_temp.no(res, 'Not a volunteer role: kitter'), res);

  -- -------------------------------------------------------------------------------------------- 5. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('kit_practice_finish(text, text)'),
    ('kit_practice_reset(text, text)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the practice functions: service role only (2)', res = '[]'::jsonb, res);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
