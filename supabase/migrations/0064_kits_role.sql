-- 0064: The Kits volunteer role (15 Dec 2026, docs/short-codes-design.md section 7; plan docs/kits-role-plan.md).
--
-- The people who make kits get their own role and screen on the volunteer app (/v): Make kits leaves Inbound and gets
-- its own Put away for kit boxes. The kit build functions (0050) check no role: the API decides who may call them, so
-- the database only has to allow the role.
--
--   admin_allowlist          role check: kits added (0058's list + kits).
--   kit_practice             role check: kits added (0059's list + kits).
--   kit_practice_finish,
--   kit_practice_reset       0059's bodies, kits accepted.
--
-- Nothing is moved or deleted: no volunteer changes role, no practice record goes (choices J, M). 0001-0063 are not
-- edited. Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The role is allowed
-- ---------------------------------------------------------------------------
alter table admin_allowlist drop constraint if exists admin_allowlist_role_check;
alter table admin_allowlist add constraint admin_allowlist_role_check
  check (role in ('admin', 'staff', 'desk', 'picker', 'handover', 'restock', 'inbound', 'kits', 'print', 'tv'));

alter table kit_practice drop constraint if exists kit_practice_role_check;
alter table kit_practice add constraint kit_practice_role_check
  check (role in ('desk', 'picker', 'handover', 'restock', 'inbound', 'kits', 'print', 'tv'));

-- ---------------------------------------------------------------------------
-- 2. A practice finished (0059, kits added)
-- ---------------------------------------------------------------------------
create or replace function kit_practice_finish(p_email text, p_role text) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_at timestamptz;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'Sign in first'); end if;
  if v_role not in ('desk', 'picker', 'handover', 'restock', 'inbound', 'kits', 'print', 'tv') then
    return jsonb_build_object('ok', false, 'message', 'Not a volunteer role: ' || coalesce(p_role, '(none)'));
  end if;

  insert into kit_practice (email, role, finished_at) values (v_email, v_role, clock_timestamp())
  on conflict (email, role) do update set finished_at = excluded.finished_at
  returning finished_at into v_at;

  return jsonb_build_object('ok', true, 'finishedAt', v_at);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Practise again (0059, kits added)
-- ---------------------------------------------------------------------------
create or replace function kit_practice_reset(p_email text, p_role text) returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_role text := lower(trim(coalesce(p_role, '')));
  v_n int;
begin
  if v_email = '' then return jsonb_build_object('ok', false, 'message', 'No email'); end if;
  if v_role not in ('desk', 'picker', 'handover', 'restock', 'inbound', 'kits', 'print', 'tv') then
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
