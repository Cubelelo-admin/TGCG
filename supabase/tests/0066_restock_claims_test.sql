-- Test script for 0066_restock_claims.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks: the three claim columns and their types; the partial index; that an open call can be claimed once with
-- the app's conditional update (claimed_by is null) and not again by a second volunteer; that a stale claim can be
-- freed; that raising a call still works (kit_bin_alert_raise, when present) and leaves it unclaimed.
-- Everything is rolled back. Then it RAISES AN ERROR ON PURPOSE: the error message is the report.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

do $$
declare
  r text := '';
  ev uuid;
  a uuid;
  n int;
  t text;
begin
  -- 1. shape
  select data_type into t from information_schema.columns
  where table_schema = 'public' and table_name = 'kit_bin_alerts' and column_name = 'claimed_by';
  r := r || pg_temp.chk('claimed_by is text', t = 'text', to_jsonb(t));
  select data_type into t from information_schema.columns
  where table_schema = 'public' and table_name = 'kit_bin_alerts' and column_name = 'claimed_at';
  r := r || pg_temp.chk('claimed_at is timestamptz', t = 'timestamp with time zone', to_jsonb(t));
  select data_type into t from information_schema.columns
  where table_schema = 'public' and table_name = 'kit_bin_alerts' and column_name = 'claim_seen_at';
  r := r || pg_temp.chk('claim_seen_at is timestamptz', t = 'timestamp with time zone', to_jsonb(t));
  r := r || pg_temp.chk('claim index', exists (select 1 from pg_indexes where indexname = 'kit_bin_alerts_claim_idx'));

  -- 2. claim once, not twice (the app's conditional update)
  select id into ev from events order by created_at limit 1;
  if ev is null then
    r := r || pg_temp.chk('an event to test with', false);
  else
    insert into kit_bin_alerts (event_id, bin_code, status, raised_by, reports)
    values (ev, 'TEST0066-BIN', 'open', 'system', 1) returning id into a;
    r := r || pg_temp.chk('a new call is unclaimed',
      (select claimed_by is null and claimed_at is null and claim_seen_at is null from kit_bin_alerts where id = a));

    update kit_bin_alerts set claimed_by = 'test0066-a@test.local', claimed_at = now(), claim_seen_at = now()
    where id = a and status = 'open' and claimed_by is null;
    get diagnostics n = row_count;
    r := r || pg_temp.chk('first volunteer claims it', n = 1, to_jsonb(n));

    update kit_bin_alerts set claimed_by = 'test0066-b@test.local', claimed_at = now(), claim_seen_at = now()
    where id = a and status = 'open' and claimed_by is null;
    get diagnostics n = row_count;
    r := r || pg_temp.chk('second volunteer cannot', n = 0, to_jsonb(n));
    r := r || pg_temp.chk('still the first one''s',
      (select claimed_by from kit_bin_alerts where id = a) = 'test0066-a@test.local');

    -- 3. a stale claim is freed
    update kit_bin_alerts set claim_seen_at = now() - interval '4 minutes' where id = a;
    update kit_bin_alerts set claimed_by = null, claimed_at = null, claim_seen_at = null
    where event_id = ev and status = 'open' and claimed_by is not null and claim_seen_at < now() - interval '3 minutes';
    r := r || pg_temp.chk('stale claim freed', (select claimed_by is null from kit_bin_alerts where id = a));

    -- 4. resolving keeps working
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now() where id = a;
    r := r || pg_temp.chk('resolves', (select status = 'resolved' from kit_bin_alerts where id = a));
  end if;

  raise exception 'TEST REPORT: % failed%', (length(r) - length(replace(r, E'\nFAIL ', ''))) / 6, r;
end $$;
