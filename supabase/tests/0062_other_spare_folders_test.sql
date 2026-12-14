-- Test script for 0062_other_spare_folders.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- In the live event (the one with the most race categories) it checks the spare Other BIB folders
-- (design: docs/other-spare-folders-design.md; plan: docs/other-spare-folders-plan.md):
--   - the shape: kit_stock_settings.other_spare_folders, int, not null, default 3, check 0-20; kit_other_spare_folders;
--   - kit_bib_folder_list: race folders as 0054 made them; the first N Other folders always listed, named Other,
--     empty ones with 0 BIBs; N = 0 lists only filled ones; the spares follow the folder size; none past 39999;
--   - an empty spare can be put away and printed;
--   - kit_other_folders_save: refuses null, -1, 21; refuses dropping a put-away folder; stores; "already";
--     one kit_log line per change; a missing settings row is created;
--   - rights.
-- The event's settings, folders put away, a test location and a test print station are changed for the run, by
-- actor test0062. Everything is rolled back.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

-- 0054's list, as it was: the race folders must not change.
create or replace function pg_temp.old_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) language sql as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  )
  select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'BF-MISC'
              else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end,
         count(*)::int,
         (count(*) filter (where rr.channel is distinct from 'corporate'))::int,
         (count(*) filter (where rr.channel = 'corporate'))::int,
         array_agg(distinct rr.category order by rr.category)
  from rr cross join sz
  group by 1
$$;

-- Paid BIBs from p_lo to p_hi (the 3 series).
create or replace function pg_temp.paid_in(p_event_id uuid, p_lo int, p_hi int) returns int language sql as $$
  select count(*)::int from registrations
  where event_id = p_event_id and payment_status = 'paid' and bib_number ~ '^3\d{4}$'
    and bib_number::int between p_lo and p_hi
$$;

do $$
declare
  ev uuid;
  who text := 'test0062';
  res jsonb;
  ok boolean;
  n int;
  out text := '';
  fails int;
begin
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  if ev is null then raise exception 'TEST REPORT: cannot run, no event'; end if;

  delete from kit_bib_folders where event_id = ev;
  delete from kit_stock_settings where event_id = ev;
  insert into kit_stock_settings (event_id) values (ev);

  -- -------------------------------------------------------------------------------------------- 1. Shape
  out := out || pg_temp.chk('other_spare_folders: int, not null, default 3',
    exists (select 1 from information_schema.columns where table_name = 'kit_stock_settings'
            and column_name = 'other_spare_folders' and data_type = 'integer' and is_nullable = 'NO'
            and column_default = '3'), null);
  out := out || pg_temp.chk('a new settings row reads 3, folder size 100',
    (select other_spare_folders = 3 and bib_folder_size = 100 from kit_stock_settings where event_id = ev), null);
  begin
    update kit_stock_settings set other_spare_folders = 21 where event_id = ev;
    ok := false;
  exception when check_violation then
    ok := true;
  end;
  out := out || pg_temp.chk('21 written directly breaks the check', ok, null);
  out := out || pg_temp.chk('kit_other_spare_folders: 3', kit_other_spare_folders(ev) = 3, null);
  delete from kit_stock_settings where event_id = ev;
  out := out || pg_temp.chk('kit_other_spare_folders with no row: 3', kit_other_spare_folders(ev) = 3, null);
  insert into kit_stock_settings (event_id) values (ev);

  -- -------------------------------------------------------------------------------------------- 2. Race folders
  select count(*) into n from (
    (select * from kit_bib_folder_list(ev) where code not like 'BF-3%'
     except select * from pg_temp.old_list(ev) where code not like 'BF-3%')
    union all
    (select * from pg_temp.old_list(ev) where code not like 'BF-3%'
     except select * from kit_bib_folder_list(ev) where code not like 'BF-3%')) d;
  out := out || pg_temp.chk('race folders as 0054 made them', n = 0, to_jsonb(n));

  -- -------------------------------------------------------------------------------------------- 3. Spares, 3 of 100
  out := out || pg_temp.chk('BF-30001-30100, BF-30101-30200, BF-30201-30300 listed with their BIB counts',
    (select count(*) from kit_bib_folder_list(ev) f
     where (f.code = 'BF-30001-30100' and f.bibs = pg_temp.paid_in(ev, 30001, 30100))
        or (f.code = 'BF-30101-30200' and f.bibs = pg_temp.paid_in(ev, 30101, 30200))
        or (f.code = 'BF-30201-30300' and f.bibs = pg_temp.paid_in(ev, 30201, 30300))) = 3,
    (select jsonb_agg(f) from kit_bib_folder_list(ev) f where f.code like 'BF-3%'));
  out := out || pg_temp.chk('every 3-series folder is named Other',
    not exists (select 1 from kit_bib_folder_list(ev) f where f.code like 'BF-3%' and f.categories <> array['Other']),
    (select jsonb_agg(f) from kit_bib_folder_list(ev) f where f.code like 'BF-3%'));
  out := out || pg_temp.chk('an empty folder: 0 expo, 0 corporate',
    not exists (select 1 from kit_bib_folder_list(ev) f where f.bibs = 0 and (f.expo <> 0 or f.corporate <> 0)), null);

  -- -------------------------------------------------------------------------------------------- 4. None
  update kit_stock_settings set other_spare_folders = 0 where event_id = ev;
  out := out || pg_temp.chk('N = 0: only filled 3-series folders',
    not exists (select 1 from kit_bib_folder_list(ev) f where f.bibs = 0)
    and (select count(*) from kit_bib_folder_list(ev) f where f.code like 'BF-3%')
        = (select count(*) from pg_temp.old_list(ev) f where f.code like 'BF-3%'), null);

  -- -------------------------------------------------------------------------------------------- 5. Folder size
  update kit_stock_settings set other_spare_folders = 3, bib_folder_size = 50 where event_id = ev;
  out := out || pg_temp.chk('size 50: BF-30001-30050, BF-30051-30100, BF-30101-30150',
    (select count(*) from kit_bib_folder_list(ev) f
     where f.code in ('BF-30001-30050', 'BF-30051-30100', 'BF-30101-30150')) = 3, null);
  update kit_stock_settings set other_spare_folders = 20, bib_folder_size = 1000 where event_id = ev;
  out := out || pg_temp.chk('size 1000, 20 spares: 10 folders, the last BF-39001-39999',
    (select count(*) from kit_bib_folder_list(ev) f where f.code like 'BF-3%') = 10
    and exists (select 1 from kit_bib_folder_list(ev) f where f.code = 'BF-39001-39999')
    and not exists (select 1 from kit_bib_folder_list(ev) f where f.code like 'BF-3%' and f.code > 'BF-39001-39999'),
    (select jsonb_agg(f.code) from kit_bib_folder_list(ev) f where f.code like 'BF-3%'));
  update kit_stock_settings set other_spare_folders = 5, bib_folder_size = 100 where event_id = ev;

  -- -------------------------------------------------------------------------------------------- 6. Put away, print
  insert into kit_locations (event_id, code, name, created_by) values (ev, 'LOC-T062', 'Test 0062 shelf', who);
  res := kit_stock_place(ev, 'BF-30401-30500', 'LOC-T062', who);
  out := out || pg_temp.chk('an empty spare (BF-30401-30500) can be put away',
    (res->>'ok')::boolean
    and exists (select 1 from kit_bib_folders where event_id = ev and code = 'BF-30401-30500'), res);
  insert into kit_print_stations (event_id, name, last_seen_by) values (ev, 'T062', who);
  res := kit_print_send(ev, 'T062', 'bib_folder', array['BF-30401-30500'], who);
  out := out || pg_temp.chk('an empty spare can be printed', (res->>'ok')::boolean, res);
  res := kit_stock_place(ev, 'BF-30601-30700', 'LOC-T062', who);
  out := out || pg_temp.chk('a folder past the spares is still refused',
    not (res->>'ok')::boolean and res->>'message' like 'BF-30601-30700 is not a BIB folder%', res);

  -- -------------------------------------------------------------------------------------------- 7. Save
  res := kit_other_folders_save(ev, null, who);
  out := out || pg_temp.chk('null refused', not (res->>'ok')::boolean and res->>'message' = 'Spare Other folders: 0 to 20', res);
  res := kit_other_folders_save(ev, -1, who);
  out := out || pg_temp.chk('-1 refused', not (res->>'ok')::boolean and res->>'message' = 'Spare Other folders: 0 to 20', res);
  res := kit_other_folders_save(ev, 21, who);
  out := out || pg_temp.chk('21 refused, value still 5',
    not (res->>'ok')::boolean and kit_other_spare_folders(ev) = 5, res);
  res := kit_other_folders_save(ev, 3, who);
  out := out || pg_temp.chk('dropping a put-away folder refused, value still 5, not touched',
    not (res->>'ok')::boolean
    and res->>'message' = 'BF-30401-30500 is put away: keep at least 5 spare Other folders'
    and (select other_spare_folders = 5 and updated_by is distinct from who from kit_stock_settings where event_id = ev),
    res);
  res := kit_other_folders_save(ev, 6, who);
  out := out || pg_temp.chk('6 stored',
    (res->>'ok')::boolean and res->>'message' = 'Spare Other folders now 6: print the new folder labels'
    and (select other_spare_folders = 6 and updated_by = who from kit_stock_settings where event_id = ev), res);
  res := kit_other_folders_save(ev, 6, who);
  out := out || pg_temp.chk('the same value: ok, already',
    (res->>'ok')::boolean and res->>'message' = 'Spare Other folders are already 6', res);
  delete from kit_bib_folders where event_id = ev and code = 'BF-30401-30500';
  res := kit_other_folders_save(ev, 0, who);
  out := out || pg_temp.chk('0 stored once nothing is put away',
    (res->>'ok')::boolean
    and res->>'message' = 'No spare Other folders now: a folder appears once an Other BIB is in it'
    and kit_other_spare_folders(ev) = 0, res);
  select count(*) into n from kit_log where event_id = ev and action = 'other-folders' and actor = who;
  out := out || pg_temp.chk('one kit_log line per change (2)',
    n = 2 and exists (select 1 from kit_log where event_id = ev and action = 'other-folders' and actor = who
                      and detail = 'spare Other folders 5 → 6'), to_jsonb(n));

  -- -------------------------------------------------------------------------------------------- 8. No row
  delete from kit_stock_settings where event_id = ev;
  res := kit_other_folders_save(ev, 4, who);
  out := out || pg_temp.chk('no settings row: created with 4, folder size keeps its default 100',
    (res->>'ok')::boolean
    and (select other_spare_folders = 4 and bib_folder_size = 100 from kit_stock_settings where event_id = ev), res);

  -- -------------------------------------------------------------------------------------------- 9. Rights
  out := out || pg_temp.chk('kit_other_folders_save: service role only',
    not has_function_privilege('anon', 'kit_other_folders_save(uuid, int, text)', 'execute')
    and not has_function_privilege('authenticated', 'kit_other_folders_save(uuid, int, text)', 'execute')
    and has_function_privilege('service_role', 'kit_other_folders_save(uuid, int, text)', 'execute'), null);
  out := out || pg_temp.chk('kit_other_spare_folders: service role only',
    not has_function_privilege('anon', 'kit_other_spare_folders(uuid)', 'execute')
    and has_function_privilege('service_role', 'kit_other_spare_folders(uuid)', 'execute'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
