-- Test script for 0058_access_levels.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks:
--   - the tables, the allowlist's new columns, the constraints (staff needs a level, nobody else has one, level
--     names, page keys and modes);
--   - the seeds: Support and Viewer, as in docs/access-management-design.md section 3.3; no admin has a level;
--   - every function's refusals: a non-admin actor, a bad email, an existing user, a volunteer, a missing level,
--     yourself, two admins demoting each other (the lock comes before the actor check), a level with users;
--   - the grid save: a new level, a rename, modes, Edit on Registrations forcing contact details on, the change
--     count, name rules, unknown pages, nothing to save;
--   - the log and the rights.
-- Test rows use emails starting "test0058-" and levels named "Test 0058 …". For the run the real admin rows are
-- deleted, so the test's admins are the only ones (the last-admin rule needs that). Everything is rolled back.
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

create or replace function pg_temp.yes(p_res jsonb, p_message text) returns boolean language sql as $$
  select coalesce((p_res->>'ok')::boolean, false) and p_res->>'message' = p_message
$$;

-- A level's grid as one object, {"page": "mode", …}.
create or replace function pg_temp.grid(p_level uuid) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(page, mode), '{}'::jsonb) from access_level_pages where level_id = p_level
$$;

-- One level for access_levels_save.
create or replace function pg_temp.lv(p_id uuid, p_name text, p_contact boolean, p_pages jsonb) returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'contact', p_contact, 'pages', p_pages)
$$;

do $$
declare
  a1 text := 'test0058-a1@test.local';
  a2 text := 'test0058-a2@test.local';
  a3 text := 'test0058-a3@test.local';
  s1 text := 'test0058-s1@test.local';
  vol text := 'test0058-vol@test.local';
  sup uuid;
  vie uuid;
  lx uuid;
  res jsonb;
  n int;
  d text;
  out text := '';
  fails int;
begin
  select id into sup from access_levels where name = 'Support';
  select id into vie from access_levels where name = 'Viewer';

  -- -------------------------------------------------------------------------------------------- 1. Tables and seeds
  out := out || pg_temp.chk('tables access_levels, access_level_pages, access_log; allowlist level_id, added_by, changed_at, changed_by',
    to_regclass('access_levels') is not null and to_regclass('access_level_pages') is not null
    and to_regclass('access_log') is not null
    and (select count(*) from information_schema.columns where table_name = 'admin_allowlist'
         and column_name in ('level_id', 'added_by', 'changed_at', 'changed_by')) = 4, null);
  out := out || pg_temp.chk('seed Support: Edit on the Support desk, View on the 7 others, no Configuration, contact off',
    sup is not null and not (select contact_details from access_levels where id = sup)
    and pg_temp.grid(sup) = '{"dashboard": "view", "registrations": "view", "inventory": "view", "corporate": "view",
      "expo": "view", "support": "edit", "floor": "view", "labels": "view"}'::jsonb, pg_temp.grid(sup));
  out := out || pg_temp.chk('seed Viewer: View on the 8 pages, no Configuration, contact off',
    vie is not null and not (select contact_details from access_levels where id = vie)
    and pg_temp.grid(vie) = '{"dashboard": "view", "registrations": "view", "inventory": "view", "corporate": "view",
      "expo": "view", "support": "view", "floor": "view", "labels": "view"}'::jsonb, pg_temp.grid(vie));
  out := out || pg_temp.chk('no admin row moved: no admin has a level',
    not exists (select 1 from admin_allowlist where role = 'admin' and level_id is not null), null);

  -- The run's own admins: the real ones are set aside (rolled back at the end).
  delete from admin_allowlist where role = 'admin';
  insert into admin_allowlist (email, role) values (a1, 'admin'), (a2, 'admin');
  insert into admin_allowlist (email, role, desk) values (vol, 'desk', null);

  -- -------------------------------------------------------------------------------------------- 2. Constraints
  begin
    insert into admin_allowlist (email, role) values ('test0058-x1@test.local', 'staff');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a staff row needs a level', d = 'refused', to_jsonb(d));
  begin
    insert into admin_allowlist (email, role, level_id) values ('test0058-x2@test.local', 'admin', vie);
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('an admin row has no level', d = 'refused', to_jsonb(d));
  begin
    insert into admin_allowlist (email, role, level_id) values ('test0058-x3@test.local', 'picker', vie);
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a volunteer row has no level', d = 'refused', to_jsonb(d));
  begin
    insert into access_levels (name) values ('ADMIN');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('no level is called Admin', d = 'refused', to_jsonb(d));
  begin
    insert into access_levels (name) values ('support');
    d := 'inserted';
  exception when unique_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('level names are unique ignoring case', d = 'refused', to_jsonb(d));
  begin
    insert into access_levels (name) values (repeat('x', 31));
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a level name is at most 30 characters', d = 'refused', to_jsonb(d));
  begin
    insert into access_level_pages (level_id, page, mode) values (vie, 'access', 'view');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('the Access tab is not a page of the grid', d = 'refused', to_jsonb(d));
  begin
    insert into access_level_pages (level_id, page, mode) values (vie, 'configuration', 'none');
    d := 'inserted';
  exception when check_violation then d := 'refused';
  end;
  out := out || pg_temp.chk('a mode is view or edit (No access = no row)', d = 'refused', to_jsonb(d));

  -- -------------------------------------------------------------------------------------------- 3. Add
  res := access_user_add('test0058-nobody@test.local', 'test0058-new@test.local', vie);
  out := out || pg_temp.chk('add: a non-admin actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_user_add(a1, 'not an email', vie);
  out := out || pg_temp.chk('add: a bad email refused', pg_temp.no(res, 'Type the email they sign in with (Google)'), res);
  res := access_user_add(a1, '  Test0058-S1@Test.Local ', vie);
  out := out || pg_temp.chk('add a Viewer: lower-cased, staff with the level, added by the actor',
    pg_temp.yes(res, s1 || ' added as Viewer. They sign in at tgcg.run/admin with Google.')
    and exists (select 1 from admin_allowlist where email = s1 and role = 'staff' and level_id = vie and added_by = a1), res);
  res := access_user_add(a1, s1, sup);
  out := out || pg_temp.chk('add: an existing user refused', pg_temp.no(res, s1 || ' is already a user'), res);
  res := access_user_add(a1, vol, vie);
  out := out || pg_temp.chk('add: a volunteer refused',
    pg_temp.no(res, 'That email is a volunteer: remove it on Volunteers first'), res);
  res := access_user_add(a1, 'test0058-gone@test.local', gen_random_uuid());
  out := out || pg_temp.chk('add: a missing level refused', pg_temp.no(res, 'That level no longer exists: reload the page'), res);
  res := access_user_add(a1, a3, null);
  out := out || pg_temp.chk('add an Admin (no level)',
    pg_temp.yes(res, a3 || ' added as Admin. They sign in at tgcg.run/admin with Google.')
    and exists (select 1 from admin_allowlist where email = a3 and role = 'admin' and level_id is null), res);

  -- -------------------------------------------------------------------------------------------- 4. Set
  res := access_user_set(s1, a2, vie);
  out := out || pg_temp.chk('set: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_user_set(a1, a1, vie);
  out := out || pg_temp.chk('set: your own level refused', pg_temp.no(res, 'You can''t change your own level'), res);
  res := access_user_set(a1, vol, vie);
  out := out || pg_temp.chk('set: a volunteer refused', pg_temp.no(res, 'That email is a volunteer: change it on Volunteers'), res);
  res := access_user_set(a1, 'test0058-nobody@test.local', vie);
  out := out || pg_temp.chk('set: not a user refused',
    pg_temp.no(res, 'test0058-nobody@test.local is not a user any more: reload the page'), res);
  res := access_user_set(a1, s1, gen_random_uuid());
  out := out || pg_temp.chk('set: a missing level refused', pg_temp.no(res, 'That level no longer exists: reload the page'), res);
  res := access_user_set(a1, s1, sup);
  out := out || pg_temp.chk('set Viewer → Support: level, changed_by, the log row {from, to}',
    pg_temp.yes(res, s1 || ' is now Support. It applies on their next click.')
    and exists (select 1 from admin_allowlist where email = s1 and level_id = sup and changed_by = a1 and changed_at is not null)
    and (select detail->>'from' || '→' || (detail->>'to') from access_log
         where target = s1 and action = 'user-level' order by id desc limit 1) = 'Viewer→Support', res);
  select count(*) into n from access_log where target = s1 and action = 'user-level';
  res := access_user_set(a1, s1, sup);
  out := out || pg_temp.chk('set to the same level: ok, no log row',
    pg_temp.yes(res, s1 || ' is already Support')
    and (select count(*) from access_log where target = s1 and action = 'user-level') = n, res);
  res := access_user_set(a1, s1, null);
  out := out || pg_temp.chk('set staff → Admin', pg_temp.yes(res, s1 || ' is now Admin. It applies on their next click.')
    and exists (select 1 from admin_allowlist where email = s1 and role = 'admin' and level_id is null), res);
  res := access_user_set(a1, s1, vie);
  out := out || pg_temp.chk('set Admin → Viewer (other admins left)',
    pg_temp.yes(res, s1 || ' is now Viewer. It applies on their next click.')
    and exists (select 1 from admin_allowlist where email = s1 and role = 'staff' and level_id = vie), res);
  -- Two admins demoting each other: whoever goes second waits for the lock, then finds they are no admin any more.
  res := access_user_set(a1, a3, vie);
  out := out || pg_temp.chk('race: the first demotion goes through', pg_temp.yes(res, a3 || ' is now Viewer. It applies on their next click.'), res);
  res := access_user_set(a3, a1, vie);
  out := out || pg_temp.chk('race: the second, by the one just demoted, is refused', pg_temp.no(res, 'Only admins can change access')
    and exists (select 1 from admin_allowlist where email = a1 and role = 'admin'), res);
  d := lower(pg_get_functiondef('access_actor_ok(text)'::regprocedure));
  out := out || pg_temp.chk('the admin rows are locked (for update) before the actor is checked',
    position('for update' in d) > 0 and position('for update' in d) < position('exists' in d), null);
  select count(*) into n
  from unnest(array['access_user_add(text,text,uuid)', 'access_user_set(text,text,uuid)', 'access_user_remove(text,text)',
                    'access_levels_save(text,jsonb)', 'access_level_delete(text,uuid)']) f
  where position('access_actor_ok(' in pg_get_functiondef(f::regprocedure)) > 0;
  out := out || pg_temp.chk('every write function checks the actor through that lock (5)', n = 5, to_jsonb(n));
  out := out || pg_temp.chk('the last admin can''t be changed or removed (in the functions)',
    pg_get_functiondef('access_user_set(text,text,uuid)'::regprocedure) like '%The last admin can''''t be changed%'
    and pg_get_functiondef('access_user_remove(text,text)'::regprocedure) like '%The last admin can''''t be removed%', null);

  -- -------------------------------------------------------------------------------------------- 5. Remove
  res := access_user_remove(s1, a2);
  out := out || pg_temp.chk('remove: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_user_remove(a1, a1);
  out := out || pg_temp.chk('remove: yourself refused', pg_temp.no(res, 'You can''t remove yourself'), res);
  res := access_user_remove(a1, vol);
  out := out || pg_temp.chk('remove: a volunteer refused', pg_temp.no(res, 'That email is a volunteer: remove it on Volunteers'), res);
  res := access_user_remove(a1, a2);
  out := out || pg_temp.chk('remove an admin (another is left)',
    pg_temp.yes(res, a2 || ' was removed. Their next click goes to Access denied.')
    and not exists (select 1 from admin_allowlist where email = a2), res);
  res := access_user_remove(a1, a2);
  out := out || pg_temp.chk('remove again: not a user', pg_temp.no(res, a2 || ' is not a user any more: reload the page'), res);

  -- -------------------------------------------------------------------------------------------- 6. The grid
  res := access_levels_save(s1, jsonb_build_array(pg_temp.lv(null, 'Test 0058 Expo', false, '{}')));
  out := out || pg_temp.chk('save: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'Test 0058 Expo', false,
    '{"expo": "edit", "support": "edit", "dashboard": "view"}')));
  select id into lx from access_levels where name = 'Test 0058 Expo';
  out := out || pg_temp.chk('save: a new level with its grid (1 change)',
    pg_temp.yes(res, 'Saved 1 change. It applies to the 0 users on their next click.')
    and pg_temp.grid(lx) = '{"expo": "edit", "support": "edit", "dashboard": "view"}'::jsonb
    and (select created_by = a1 and not contact_details from access_levels where id = lx), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', false,
    '{"expo": "edit", "support": "view", "registrations": "edit"}')));
  out := out || pg_temp.chk('save: rename, 3 modes, and Edit on Registrations forces contact details on (5 changes)',
    pg_temp.yes(res, 'Saved 5 changes. It applies to the 0 users on their next click.')
    and (select name = 'Test 0058 Crew' and contact_details and updated_by = a1 from access_levels where id = lx)
    and pg_temp.grid(lx) = '{"expo": "edit", "support": "view", "registrations": "edit"}'::jsonb, res);
  perform access_user_set(a1, s1, lx);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true,
    '{"expo": "edit", "support": "view", "registrations": "edit", "labels": "view"}')));
  out := out || pg_temp.chk('save: the users count', pg_temp.yes(res, 'Saved 1 change. It applies to the 1 user on their next click.'), res);
  select count(*) into n from access_log where action = 'levels-save';
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true,
    '{"expo": "edit", "support": "view", "registrations": "edit", "labels": "view"}')));
  out := out || pg_temp.chk('save: nothing changed, nothing logged', pg_temp.yes(res, 'Nothing to save: no change')
    and (select count(*) from access_log where action = 'levels-save') = n, res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'admin', false, '{}')));
  out := out || pg_temp.chk('save: "Admin" refused', pg_temp.no(res, '"Admin" is the fixed level: pick another name'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, repeat('x', 31), false, '{}')));
  out := out || pg_temp.chk('save: 31 characters refused', pg_temp.no(res, 'A level name is 1 to 30 characters'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, '  ', false, '{}')));
  out := out || pg_temp.chk('save: a blank name refused', pg_temp.no(res, 'A level name is 1 to 30 characters'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'viewer', false, '{}')));
  out := out || pg_temp.chk('save: a taken name refused', pg_temp.no(res, 'There is already a level called viewer'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(null, 'Test 0058 Twin', false, '{}'),
                                                  pg_temp.lv(null, 'test 0058 twin', false, '{}')));
  out := out || pg_temp.chk('save: the same name twice refused', pg_temp.no(res, 'There is already a level called test 0058 twin'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true, '{"access": "edit"}')));
  out := out || pg_temp.chk('save: an unknown page refused', pg_temp.no(res, 'Unknown page or mode: access edit'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Crew', true, '{"labels": "none"}')));
  out := out || pg_temp.chk('save: an unknown mode refused', pg_temp.no(res, 'Unknown page or mode: labels none'), res);
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(gen_random_uuid(), 'Test 0058 Ghost', false, '{}')));
  out := out || pg_temp.chk('save: a deleted level refused', pg_temp.no(res, 'A level was deleted meanwhile: reload the page'), res);
  -- A refusal in the second level leaves the first unsaved too (checks run before anything is written).
  res := access_levels_save(a1, jsonb_build_array(pg_temp.lv(lx, 'Test 0058 Renamed', true, '{}'),
                                                  pg_temp.lv(null, 'Admin', false, '{}')));
  out := out || pg_temp.chk('the refusals changed nothing',
    pg_temp.no(res, '"Admin" is the fixed level: pick another name')
    and (select name from access_levels where id = lx) = 'Test 0058 Crew'
    and pg_temp.grid(lx) = '{"expo": "edit", "support": "view", "registrations": "edit", "labels": "view"}'::jsonb
    and not exists (select 1 from access_levels where name like 'Test 0058 T%' or name like 'Test 0058 G%' or name like 'x%'), res);

  -- -------------------------------------------------------------------------------------------- 7. Delete
  res := access_level_delete(a1, lx);
  out := out || pg_temp.chk('delete: a level with users refused', pg_temp.no(res, 'Test 0058 Crew has 1 user: move them first'), res);
  begin
    delete from access_levels where id = lx;
    d := 'deleted';
  exception when restrict_violation or foreign_key_violation then d := 'refused';  -- 23001 from Postgres 15 on
  end;
  out := out || pg_temp.chk('the table refuses it too (on delete restrict)', d = 'refused', to_jsonb(d));
  res := access_level_delete(s1, vie);
  out := out || pg_temp.chk('delete: a staff actor refused', pg_temp.no(res, 'Only admins can change access'), res);
  perform access_user_set(a1, s1, vie);
  res := access_level_delete(a1, lx);
  out := out || pg_temp.chk('delete: no users left, deleted with its grid',
    pg_temp.yes(res, 'Test 0058 Crew was deleted.')
    and not exists (select 1 from access_levels where id = lx) and pg_temp.grid(lx) = '{}'::jsonb, res);

  -- -------------------------------------------------------------------------------------------- 8. The log
  out := out || pg_temp.chk('the log has every kind of change, by the actor',
    (select array_agg(distinct action order by action) from access_log where actor = a1)
      = array['level-delete', 'levels-save', 'user-add', 'user-level', 'user-remove'], null);

  -- -------------------------------------------------------------------------------------------- 9. Rights
  select coalesce(jsonb_agg(fn.sig), '[]'::jsonb) into res
  from (values
    ('access_refusal(text)'),
    ('access_actor_ok(text)'),
    ('access_user_add(text, text, uuid)'),
    ('access_user_set(text, text, uuid)'),
    ('access_user_remove(text, text)'),
    ('access_levels_save(text, jsonb)'),
    ('access_level_delete(text, uuid)')) fn(sig)
  where case when to_regprocedure(fn.sig) is null then true
             else not has_function_privilege('service_role', fn.sig, 'execute')
                  or has_function_privilege('anon', fn.sig, 'execute')
                  or has_function_privilege('authenticated', fn.sig, 'execute') end;
  out := out || pg_temp.chk('the new functions: service role only (7)', res = '[]'::jsonb, res);
  out := out || pg_temp.chk('the new tables: row level security on, no policies',
    (select bool_and(relrowsecurity) from pg_class where relname in ('access_levels', 'access_level_pages', 'access_log'))
    and not exists (select 1 from pg_policies where tablename in ('access_levels', 'access_level_pages', 'access_log')), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
