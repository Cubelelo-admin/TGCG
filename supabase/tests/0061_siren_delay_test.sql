-- Test script for 0061_siren_delay.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the picker siren delay
-- (design: docs/siren-delay-design.md; plan: docs/siren-delay-plan.md):
--   - the shape: kit_stock_settings.siren_after_s, int, not null, default 10, check 0-60;
--   - kit_siren_settings: refuses null, -1 and 61; stores 0, 60 and 10; the same value answers "already";
--     one kit_log line per change; a missing settings row is created (the other settings keep their defaults);
--   - rights.
-- The event's settings row is changed for the run, by actor test0061. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

do $$
declare
  ev uuid;
  who text := 'test0061';
  res jsonb;
  logs int;
  ok boolean;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  if ev is null then raise exception 'TEST REPORT: cannot run, no event'; end if;

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('siren_after_s: int, not null, default 10',
    exists (select 1 from information_schema.columns where table_name = 'kit_stock_settings'
            and column_name = 'siren_after_s' and data_type = 'integer' and is_nullable = 'NO'
            and column_default = '10'), null);
  out := out || pg_temp.chk('check constraint 0 to 60',
    exists (select 1 from pg_constraint where conname = 'kit_stock_settings_siren_after_s_check'
            and pg_get_constraintdef(oid) like '%0%' and pg_get_constraintdef(oid) like '%60%'), null);
  delete from kit_stock_settings where event_id = ev;
  insert into kit_stock_settings (event_id) values (ev);
  out := out || pg_temp.chk('a new settings row reads 10',
    (select siren_after_s = 10 from kit_stock_settings where event_id = ev), null);
  begin
    update kit_stock_settings set siren_after_s = 61 where event_id = ev;
    ok := false;
  exception when check_violation then
    ok := true;
  end;
  out := out || pg_temp.chk('61 written directly breaks the check', ok, null);

  -- -------------------------------------------------------------------------------------------- 2. Refusals
  res := kit_siren_settings(ev, null, who);
  out := out || pg_temp.chk('null refused', not (res->>'ok')::boolean and res->>'message' = 'Siren after 0 to 60 seconds', res);
  res := kit_siren_settings(ev, -1, who);
  out := out || pg_temp.chk('-1 refused', not (res->>'ok')::boolean and res->>'message' = 'Siren after 0 to 60 seconds', res);
  res := kit_siren_settings(ev, 61, who);
  out := out || pg_temp.chk('61 refused, value still 10',
    not (res->>'ok')::boolean and (select siren_after_s = 10 from kit_stock_settings where event_id = ev), res);

  -- -------------------------------------------------------------------------------------------- 3. Stores
  res := kit_siren_settings(ev, 0, who);
  out := out || pg_temp.chk('0 stored: straight away',
    (res->>'ok')::boolean and res->>'message' = 'The siren now starts straight away'
    and (select siren_after_s = 0 and updated_by = who from kit_stock_settings where event_id = ev), res);
  res := kit_siren_settings(ev, 60, who);
  out := out || pg_temp.chk('60 stored',
    (res->>'ok')::boolean and res->>'message' = 'The siren now starts after 60 s unanswered'
    and (select siren_after_s = 60 from kit_stock_settings where event_id = ev), res);
  res := kit_siren_settings(ev, 10, who);
  out := out || pg_temp.chk('10 stored', (res->>'ok')::boolean
    and (select siren_after_s = 10 from kit_stock_settings where event_id = ev), res);
  select count(*) into logs from kit_log where event_id = ev and action = 'siren-settings' and actor = who;
  out := out || pg_temp.chk('one kit_log line per change (3)',
    logs = 3 and exists (select 1 from kit_log where event_id = ev and action = 'siren-settings' and actor = who
                         and detail = 'siren after 60 s'), to_jsonb(logs));
  res := kit_siren_settings(ev, 10, who);
  out := out || pg_temp.chk('the same value: ok, already, no new log line',
    (res->>'ok')::boolean and res->>'message' like '%already%'
    and (select count(*) from kit_log where event_id = ev and action = 'siren-settings' and actor = who) = 3, res);

  -- -------------------------------------------------------------------------------------------- 4. No row
  delete from kit_stock_settings where event_id = ev;
  res := kit_siren_settings(ev, 25, who);
  out := out || pg_temp.chk('no settings row: created with 25, alert_after_s keeps its default 60',
    (res->>'ok')::boolean
    and (select siren_after_s = 25 and alert_after_s = 60 from kit_stock_settings where event_id = ev), res);

  -- -------------------------------------------------------------------------------------------- 5. Rights
  out := out || pg_temp.chk('kit_siren_settings: service role only',
    not has_function_privilege('anon', 'kit_siren_settings(uuid, int, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_siren_settings(uuid, int, text)', 'execute')
    and has_function_privilege('service_role', 'kit_siren_settings(uuid, int, text)', 'execute'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
