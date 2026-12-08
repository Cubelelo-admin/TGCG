-- Test script for 0052_category_registration_switch.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- Checks the three new columns, that every category is still open after the migration, and that a category can be
-- switched off and on again (on one category, rolled back).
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
  cat uuid;
  v_n int;
  out text := '';
  fails int;
begin
  -- 1. Shape.
  out := out || pg_temp.chk('public_open: boolean, not null, default true',
    exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ticket_categories'
            and column_name = 'public_open' and data_type = 'boolean' and is_nullable = 'NO'
            and column_default = 'true'), null);
  out := out || pg_temp.chk('public_open_changed_by (text) and public_open_changed_at (timestamptz)',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'ticket_categories'
     and ((column_name = 'public_open_changed_by' and data_type = 'text')
          or (column_name = 'public_open_changed_at' and data_type = 'timestamp with time zone'))) = 2, null);

  -- 2. Nothing switched off by the migration (run before anyone switches a category off).
  select count(*) into v_n from ticket_categories where not public_open;
  out := out || pg_temp.chk('every category is open', v_n = 0, to_jsonb(v_n));
  out := out || pg_temp.chk('no change recorded yet',
    not exists (select 1 from ticket_categories where public_open_changed_by is not null or public_open_changed_at is not null),
    null);

  -- 3. Off and on again (rolled back with the report).
  select id into cat from ticket_categories where is_active order by sort_order, id limit 1;
  if cat is null then raise exception 'TEST REPORT: cannot run, no active category'; end if;
  update ticket_categories set public_open = false, public_open_changed_by = 'test0052', public_open_changed_at = now()
  where id = cat;
  out := out || pg_temp.chk('switched off, with who and when',
    (select not public_open and public_open_changed_by = 'test0052' and public_open_changed_at is not null
     from ticket_categories where id = cat), null);
  out := out || pg_temp.chk('still active (bulk import, Other registrations and edits keep it)',
    (select is_active from ticket_categories where id = cat), null);
  update ticket_categories set public_open = true where id = cat;
  out := out || pg_temp.chk('switched on again', (select public_open from ticket_categories where id = cat), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
