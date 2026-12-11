-- 0059: Volunteer practice run (11 Dec 2026, docs/v-practice-run-design.md section 5).
--
-- A volunteer who finishes their role's practice run in the volunteer app (/v) is recorded here, so the practice leaves
-- their app on every phone they sign in on. An admin can clear it (Configuration → Volunteers, Practise again). Not per
-- event: a volunteer who practised stays practised.
--
--   kit_practice          new: one row per email and role: when that role's practice was finished.
--   new                   kit_practice_finish, kit_practice_reset.
--
-- A practice run writes no kit data: nothing else changes. 0001-0058 are not edited. Safe to re-run. Service role only,
-- like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
create table if not exists kit_practice (
  email text not null check (email <> '' and email = lower(email)),
  role text not null check (role in ('desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv')),
  finished_at timestamptz not null default now(),
  primary key (email, role)
);
alter table kit_practice enable row level security;

-- ---------------------------------------------------------------------------
-- 2. A practice finished
-- ---------------------------------------------------------------------------
-- Answers ok and finishedAt. clock_timestamp, not now(): a second finish in the same transaction still gets a later
-- time (the test).
create or replace function kit_practice_finish(p_email text, p_role text) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_at timestamptz;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'Sign in first'); end if;
  if v_role not in ('desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv') then
    return jsonb_build_object('ok', false, 'message', 'Not a volunteer role: ' || coalesce(p_role, '(none)'));
  end if;

  insert into kit_practice (email, role, finished_at) values (v_email, v_role, clock_timestamp())
  on conflict (email, role) do update set finished_at = excluded.finished_at
  returning finished_at into v_at;

  return jsonb_build_object('ok', true, 'finishedAt', v_at);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Practise again: the record for one role goes
-- ---------------------------------------------------------------------------
create or replace function kit_practice_reset(p_email text, p_role text) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_n int;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'No email'); end if;
  if v_role not in ('desk', 'picker', 'handover', 'restock', 'inbound', 'print', 'tv') then
    return jsonb_build_object('ok', false, 'message', 'Not a volunteer role: ' || coalesce(p_role, '(none)'));
  end if;

  delete from kit_practice where email = v_email and role = v_role;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'cleared', v_n > 0);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_practice_finish(text, text)',
    'kit_practice_reset(text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
