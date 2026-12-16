-- Test script for 0071_poc_totals_distinct.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks, for tgcg-2026: every POC's count is its distinct paid runners (tagged to it, or with an adjustment it
-- collected), no runner counted twice; every POC's amount is still its registrations plus its adjustments (0024's
-- figure); a test runner tagged to a POC with an adjustment by the same POC counts once and adds both amounts; rights
-- stay service role only.
-- Everything is rolled back: it RAISES AN ERROR ON PURPOSE and the error message is the report.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

do $$
declare
  out text := '';
  ev uuid;
  bad jsonb;
  reg uuid;
  before_n bigint;
  before_amt numeric;
  after_n bigint;
  after_amt numeric;
  poc text;
  fails int;
begin
  select id into ev from events where slug = 'tgcg-2026';
  if ev is null then raise exception 'TEST REPORT: cannot run, no tgcg-2026 event'; end if;

  -- 1. Counts: distinct runners per POC.
  select jsonb_agg(jsonb_build_object('poc', t.poc_name, 'count', t.paid_count, 'distinct', d.n)) into bad
  from poc_totals(ev) t
  left join (
    select poc_name, count(distinct registration_id) as n from (
      select r.poc_name, r.id as registration_id from registrations r
      where r.event_id = ev and r.payment_status = 'paid' and r.poc_name is not null
      union
      select a.poc_name, a.registration_id from registration_adjustments a
      join registrations r on r.id = a.registration_id
      where a.event_id = ev and r.payment_status = 'paid' and a.poc_name is not null
    ) u group by poc_name
  ) d on d.poc_name = t.poc_name
  where d.n is distinct from t.paid_count;
  out := out || pg_temp.chk('every POC counts its distinct runners', bad is null, bad);

  -- 2. Amounts: unchanged from 0024 (registrations plus adjustments).
  select jsonb_agg(jsonb_build_object('poc', t.poc_name, 'amount', t.amount_inr, 'expected', e.amt)) into bad
  from poc_totals(ev) t
  left join (
    select poc_name, sum(amt) as amt from (
      select r.poc_name, r.amount_inr as amt from registrations r
      where r.event_id = ev and r.payment_status = 'paid' and r.poc_name is not null
      union all
      select a.poc_name, a.amount_inr from registration_adjustments a
      join registrations r on r.id = a.registration_id
      where a.event_id = ev and r.payment_status = 'paid' and a.poc_name is not null
    ) u group by poc_name
  ) e on e.poc_name = t.poc_name
  where e.amt is distinct from t.amount_inr;
  out := out || pg_temp.chk('every POC amount is its registrations plus its adjustments', bad is null, bad);

  -- 3. A runner tagged to a POC with that POC's adjustment: one runner, both amounts. Uses an existing paid runner
  -- with no POC, tagged and adjusted here (rolled back).
  select r.id into reg from registrations r
  where r.event_id = ev and r.payment_status = 'paid' and r.poc_name is null
    and not exists (select 1 from registration_adjustments a where a.registration_id = r.id)
  limit 1;
  if reg is null then
    out := out || pg_temp.chk('a paid runner with no POC to test with', false, null);
  else
    -- The name as stored (0027 normalises its case).
    update registrations set poc_name = 'Test Poc Seventyone' where id = reg returning poc_name into poc;
    select t.paid_count, t.amount_inr into before_n, before_amt from poc_totals(ev) t where t.poc_name = poc;
    insert into registration_adjustments (registration_id, event_id, amount_inr, poc_name, created_by)
    values (reg, ev, 300, poc, 'test0071');
    select t.paid_count, t.amount_inr into after_n, after_amt from poc_totals(ev) t where t.poc_name = poc;
    out := out || pg_temp.chk('tagged runner alone counts 1', before_n = 1, to_jsonb(before_n));
    out := out || pg_temp.chk('the same runner with the POC''s adjustment still counts 1', after_n = 1, to_jsonb(after_n));
    out := out || pg_temp.chk('and the adjustment is added to the amount', after_amt = before_amt + 300,
      jsonb_build_object('before', before_amt, 'after', after_amt));
  end if;

  -- 4. Rights.
  out := out || pg_temp.chk('anon can''t run poc_totals', not has_function_privilege('anon', 'poc_totals(uuid)', 'execute'), null);
  out := out || pg_temp.chk('authenticated can''t run poc_totals',
    not has_function_privilege('authenticated', 'poc_totals(uuid)', 'execute'), null);
  out := out || pg_temp.chk('service_role can', has_function_privilege('service_role', 'poc_totals(uuid)', 'execute'), null);

  fails := (length(out) - length(replace(out, 'FAIL ', ''))) / 5;
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
