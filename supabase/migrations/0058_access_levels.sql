-- 0058: Access levels (11 Dec 2026, docs/access-management-design.md section 5).
--
-- Until now an email on admin_allowlist was either 'admin' (every page, every action, every runner's contact
-- details) or a volunteer role that only uses the volunteer app (/v). Now:
--   1. access_levels: a named level with a runner contact-details switch; access_level_pages: its mode per page,
--      view or edit (no row = No access). Seeded: Support (Edit on the Support desk, View on the 7 other pages, no
--      Configuration) and Viewer (View on the 8 pages, no Configuration), both with contact details off.
--   2. admin_allowlist: the role 'staff' (a dashboard user with a level), level_id (on delete restrict: a level
--      with users can't be deleted), added_by, changed_at, changed_by. Admin is not a row in access_levels: it is
--      the role 'admin', as before. Every admin row stays admin: on the day this ships nothing changes for anyone.
--   3. access_log: who added, changed or removed a user, saved the grid or deleted a level. The dashboard's Users
--      table shows the newest level change per user; nothing shows the whole log.
--   4. Every write goes through a function that takes the actor's email. Each first locks every admin row (in
--      email order) and only then checks that the actor is an admin (access_actor_ok), so two admins changing
--      access at once queue, and the second sees the first's change: two admins demoting each other can't leave
--      none. Nobody changes or removes themselves; the last admin can't be changed or removed; Edit on
--      Registrations forces contact details on. Answers: {ok, message} in the screens' words.
--
-- Frozen tests: none changes (checked on PGlite, 11 Dec 2026: every frozen test from 0030 to 0057, before and after:
-- the same report and the same FAIL lines; the old failures are those of 0055 and earlier, by design).
-- 0001-0057 are not edited. Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. Levels and their pages
-- ---------------------------------------------------------------------------
create table if not exists access_levels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_details boolean not null default false,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint access_levels_name_check
    check (name = btrim(name) and char_length(name) between 1 and 30 and lower(name) <> 'admin')
);
create unique index if not exists access_levels_name_key on access_levels (lower(name));

create table if not exists access_level_pages (
  level_id uuid not null references access_levels (id) on delete cascade,
  page text not null,
  mode text not null,
  primary key (level_id, page),
  constraint access_level_pages_page_check check (page in ('dashboard', 'registrations', 'inventory', 'corporate',
    'expo', 'support', 'floor', 'labels', 'configuration')),
  constraint access_level_pages_mode_check check (mode in ('view', 'edit'))
);

-- ---------------------------------------------------------------------------
-- 2. The allowlist: staff with a level
-- ---------------------------------------------------------------------------
alter table admin_allowlist add column if not exists level_id uuid references access_levels (id) on delete restrict;
alter table admin_allowlist add column if not exists added_by text;
alter table admin_allowlist add column if not exists changed_at timestamptz;
alter table admin_allowlist add column if not exists changed_by text;

alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'staff', 'desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv'));
alter table admin_allowlist drop constraint if exists admin_allowlist_level_check;
alter table admin_allowlist add constraint admin_allowlist_level_check check ((role = 'staff') = (level_id is not null));
create index if not exists admin_allowlist_level_id_idx on admin_allowlist (level_id);

-- ---------------------------------------------------------------------------
-- 3. The log
-- ---------------------------------------------------------------------------
create table if not exists access_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null,
  action text not null,
  target text,
  detail jsonb not null default '{}'::jsonb,
  constraint access_log_action_check
    check (action in ('user-add', 'user-level', 'user-remove', 'levels-save', 'level-delete'))
);
create index if not exists access_log_target_idx on access_log (target, at desc);

-- Service role only (server side), as admin_allowlist: row level security on, no policies.
alter table access_levels enable row level security;
alter table access_level_pages enable row level security;
alter table access_log enable row level security;

-- ---------------------------------------------------------------------------
-- 4. Seeds: Support and Viewer (only when the level is new: a re-run never undoes an admin's grid)
-- ---------------------------------------------------------------------------
do $$
declare
  v uuid;
begin
  insert into access_levels (name, contact_details, created_by, updated_by) values ('Support', false, '0058', '0058')
  on conflict ((lower(name))) do nothing
  returning id into v;
  if v is not null then
    insert into access_level_pages (level_id, page, mode)
    select v, p, case when p = 'support' then 'edit' else 'view' end
    from unnest(array['dashboard', 'registrations', 'inventory', 'corporate', 'expo', 'support', 'floor', 'labels']) p;
  end if;

  v := null;
  insert into access_levels (name, contact_details, created_by, updated_by) values ('Viewer', false, '0058', '0058')
  on conflict ((lower(name))) do nothing
  returning id into v;
  if v is not null then
    insert into access_level_pages (level_id, page, mode)
    select v, p, 'view'
    from unnest(array['dashboard', 'registrations', 'inventory', 'corporate', 'expo', 'support', 'floor', 'labels']) p;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Helpers
-- ---------------------------------------------------------------------------
create or replace function access_refusal(p_message text) returns jsonb as $$
  select jsonb_build_object('ok', false, 'message', p_message)
$$ language sql immutable;

-- Locks every admin row (in email order) and then answers whether the actor is an admin. Under read committed the
-- check after the lock sees whatever a transaction we waited for committed.
create or replace function access_actor_ok(p_actor text) returns boolean as $$
begin
  perform 1 from admin_allowlist where role = 'admin' order by email for update;
  return exists (select 1 from admin_allowlist where email = lower(btrim(coalesce(p_actor, ''))) and role = 'admin');
end $$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Users
-- ---------------------------------------------------------------------------
-- p_level null = Admin.
create or replace function access_user_add(p_actor text, p_email text, p_level uuid) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role text;
  v_level text := 'Admin';
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 200 then
    return access_refusal('Type the email they sign in with (Google)');
  end if;
  select role into v_role from admin_allowlist where email = v_email for update;
  if found then
    if v_role in ('admin', 'staff') then
      return access_refusal(v_email || ' is already a user');
    end if;
    return access_refusal('That email is a volunteer: remove it on Volunteers first');
  end if;
  if p_level is not null then
    select name into v_level from access_levels where id = p_level for share;
    if not found then
      return access_refusal('That level no longer exists: reload the page');
    end if;
  end if;

  insert into admin_allowlist (email, role, level_id, added_by)
  values (v_email, case when p_level is null then 'admin' else 'staff' end, p_level, v_actor);
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'user-add', v_email, jsonb_build_object('level', v_level, 'level_id', p_level));
  return jsonb_build_object('ok', true,
    'message', v_email || ' added as ' || v_level || '. They sign in at tgcg.run/admin with Google.');
end $$ language plpgsql;

create or replace function access_user_set(p_actor text, p_email text, p_level uuid) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row admin_allowlist%rowtype;
  v_from text;
  v_to text := 'Admin';
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  select * into v_row from admin_allowlist where email = v_email for update;
  if not found then
    return access_refusal(v_email || ' is not a user any more: reload the page');
  end if;
  if v_row.role not in ('admin', 'staff') then
    return access_refusal('That email is a volunteer: change it on Volunteers');
  end if;
  if v_email = v_actor then
    return access_refusal('You can''t change your own level');
  end if;
  if p_level is not null then
    select name into v_to from access_levels where id = p_level for share;
    if not found then
      return access_refusal('That level no longer exists: reload the page');
    end if;
  end if;
  if (p_level is null and v_row.role = 'admin') or (p_level is not null and v_row.level_id = p_level) then
    return jsonb_build_object('ok', true, 'message', v_email || ' is already ' || v_to);
  end if;
  if v_row.role = 'admin' and (select count(*) from admin_allowlist where role = 'admin') <= 1 then
    return access_refusal('The last admin can''t be changed');
  end if;

  v_from := case when v_row.role = 'admin' then 'Admin'
                 else coalesce((select name from access_levels where id = v_row.level_id), '?') end;
  update admin_allowlist
  set role = case when p_level is null then 'admin' else 'staff' end,
      level_id = p_level,
      changed_at = now(),
      changed_by = v_actor
  where email = v_email;
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'user-level', v_email, jsonb_build_object('from', v_from, 'to', v_to, 'level_id', p_level));
  return jsonb_build_object('ok', true, 'message', v_email || ' is now ' || v_to || '. It applies on their next click.');
end $$ language plpgsql;

create or replace function access_user_remove(p_actor text, p_email text) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_row admin_allowlist%rowtype;
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  select * into v_row from admin_allowlist where email = v_email for update;
  if not found then
    return access_refusal(v_email || ' is not a user any more: reload the page');
  end if;
  if v_row.role not in ('admin', 'staff') then
    return access_refusal('That email is a volunteer: remove it on Volunteers');
  end if;
  if v_email = v_actor then
    return access_refusal('You can''t remove yourself');
  end if;
  if v_row.role = 'admin' and (select count(*) from admin_allowlist where role = 'admin') <= 1 then
    return access_refusal('The last admin can''t be removed');
  end if;

  delete from admin_allowlist where email = v_email;
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'user-remove', v_email, jsonb_build_object('level',
    case when v_row.role = 'admin' then 'Admin' else (select name from access_levels where id = v_row.level_id) end));
  return jsonb_build_object('ok', true, 'message', v_email || ' was removed. Their next click goes to Access denied.');
end $$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Levels
-- ---------------------------------------------------------------------------
-- p_levels: [{id (null = new), name, contact, pages: {page: 'view' | 'edit'}}], only the new and changed levels.
-- Pass 1 checks everything and writes nothing; pass 2 writes. Contact details are forced on where Registrations
-- is Edit. A change: a new level = 1; per level, its name, its contact switch, each page whose mode differs.
create or replace function access_levels_save(p_actor text, p_levels jsonb) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v jsonb;
  v_id uuid;
  v_name text;
  v_pages jsonb;
  v_contact boolean;
  v_bad text;
  v_old access_levels%rowtype;
  v_n int;
  v_changes int := 0;
  v_ids uuid[] := '{}';
  v_users int;
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  if jsonb_typeof(p_levels) is distinct from 'array' or jsonb_array_length(p_levels) = 0 then
    return jsonb_build_object('ok', true, 'message', 'Nothing to save: no change');
  end if;

  -- Pass 1
  for v in select value from jsonb_array_elements(p_levels) loop
    v_name := btrim(coalesce(v->>'name', ''));
    if char_length(v_name) < 1 or char_length(v_name) > 30 then
      return access_refusal('A level name is 1 to 30 characters');
    end if;
    if lower(v_name) = 'admin' then
      return access_refusal('"Admin" is the fixed level: pick another name');
    end if;
    v_pages := coalesce(v->'pages', '{}'::jsonb);
    if jsonb_typeof(v_pages) <> 'object' then
      return access_refusal('Unknown page grid');
    end if;
    v_bad := null;
    select key || ' ' || value into v_bad from jsonb_each_text(v_pages)
    where key not in ('dashboard', 'registrations', 'inventory', 'corporate', 'expo', 'support', 'floor', 'labels',
                      'configuration')
       or value not in ('view', 'edit')
    limit 1;
    if v_bad is not null then
      return access_refusal('Unknown page or mode: ' || v_bad);
    end if;
    v_id := nullif(v->>'id', '')::uuid;
    if v_id is not null and not exists (select 1 from access_levels where id = v_id) then
      return access_refusal('A level was deleted meanwhile: reload the page');
    end if;
    -- A name taken by a level this save doesn't touch.
    if exists (select 1 from access_levels l
               where lower(l.name) = lower(v_name) and l.id is distinct from v_id
                 and l.id not in (select nullif(x->>'id', '')::uuid from jsonb_array_elements(p_levels) x
                                  where nullif(x->>'id', '') is not null)) then
      return access_refusal('There is already a level called ' || v_name);
    end if;
  end loop;
  v_bad := null;
  select n into v_bad
  from (select lower(btrim(x->>'name')) n from jsonb_array_elements(p_levels) x) s
  group by n having count(*) > 1 limit 1;
  if v_bad is not null then
    return access_refusal('There is already a level called ' || v_bad);
  end if;

  -- Pass 2
  begin
    for v in select value from jsonb_array_elements(p_levels) loop
      v_name := btrim(v->>'name');
      v_pages := coalesce(v->'pages', '{}'::jsonb);
      v_contact := coalesce((v->>'contact')::boolean, false) or coalesce(v_pages->>'registrations' = 'edit', false);
      v_id := nullif(v->>'id', '')::uuid;
      if v_id is null then
        insert into access_levels (name, contact_details, created_by, updated_by)
        values (v_name, v_contact, v_actor, v_actor)
        returning id into v_id;
        v_n := 1;
      else
        select * into v_old from access_levels where id = v_id for update;
        select count(*) into v_n
        from (select page, mode from access_level_pages where level_id = v_id) o
        full join (select key as page, value as mode from jsonb_each_text(v_pages)) w using (page)
        where o.mode is distinct from w.mode;
        v_n := v_n + (v_old.name <> v_name)::int + (v_old.contact_details <> v_contact)::int;
        if v_n > 0 then
          update access_levels
          set name = v_name, contact_details = v_contact, updated_at = now(), updated_by = v_actor
          where id = v_id;
          delete from access_level_pages where level_id = v_id;
        end if;
      end if;
      if v_n > 0 then
        insert into access_level_pages (level_id, page, mode) select v_id, key, value from jsonb_each_text(v_pages);
        v_changes := v_changes + v_n;
        v_ids := v_ids || v_id;
      end if;
    end loop;
  exception when unique_violation then
    -- Two levels swapping names in one save hit the index half way (pass 1 lets it through).
    return access_refusal('Two levels can''t swap names in one save: rename one, save, then the other');
  end;

  if v_changes = 0 then
    return jsonb_build_object('ok', true, 'message', 'Nothing to save: no change');
  end if;
  select count(*) into v_users from admin_allowlist where level_id = any (v_ids);
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'levels-save', null, jsonb_build_object('changes', v_changes, 'levels', p_levels));
  return jsonb_build_object('ok', true, 'message',
    'Saved ' || v_changes || ' change' || case when v_changes = 1 then '' else 's' end
    || '. It applies to the ' || v_users || ' user' || case when v_users = 1 then '' else 's' end
    || ' on their next click.');
end $$ language plpgsql;

create or replace function access_level_delete(p_actor text, p_level uuid) returns jsonb as $$
declare
  v_actor text := lower(btrim(coalesce(p_actor, '')));
  v_old access_levels%rowtype;
  v_users int;
begin
  if not access_actor_ok(v_actor) then
    return access_refusal('Only admins can change access');
  end if;
  select * into v_old from access_levels where id = p_level for update;
  if not found then
    return jsonb_build_object('ok', true, 'message', 'That level was already deleted');
  end if;
  select count(*) into v_users from admin_allowlist where level_id = p_level;
  if v_users > 0 then
    return access_refusal(v_old.name || ' has ' || v_users || ' user' || case when v_users = 1 then '' else 's' end
      || ': move them first');
  end if;

  delete from access_levels where id = p_level;
  insert into access_log (actor, action, target, detail)
  values (v_actor, 'level-delete', null, jsonb_build_object('name', v_old.name, 'level_id', p_level));
  return jsonb_build_object('ok', true, 'message', v_old.name || ' was deleted.');
end $$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 8. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'access_refusal(text)',
    'access_actor_ok(text)',
    'access_user_add(text, text, uuid)',
    'access_user_set(text, text, uuid)',
    'access_user_remove(text, text)',
    'access_levels_save(text, jsonb)',
    'access_level_delete(text, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
