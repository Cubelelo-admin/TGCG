-- Test script for 0084_adjustment_poc_case.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks: no adjustment's POC name is out of case (so "vinay" and "Vinay" are one POC on By Group POC); a new
-- adjustment typed "  vinay  " is stored "Vinay"; short ALL-CAPS words stay ("SBI staff" -> "SBI Staff"); a blank name
-- on a ₹0 adjustment is stored null; poc_totals has one row per name whatever the case typed.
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
  reg uuid;
  got text;
  n int;
  fails int;
begin
  select id into ev from events where slug = 'tgcg-2026';
  if ev is null then raise exception 'TEST REPORT: cannot run, no tgcg-2026 event'; end if;

  select count(*) into n from registration_adjustments
  where poc_name is not null and poc_name is distinct from tgcg_acronym_case(poc_name);
  out := out || pg_temp.chk('every adjustment POC name is in case', n = 0, to_jsonb(n));

  select r.id into reg from registrations r where r.event_id = ev and r.payment_status = 'paid' limit 1;
  if reg is null then
    out := out || pg_temp.chk('a paid runner to test with', false, null);
  else
    insert into registration_adjustments (registration_id, event_id, amount_inr, poc_name, created_by)
    values (reg, ev, 100, '  zztest   poc  ', 'test0084') returning poc_name into got;
    out := out || pg_temp.chk('"  zztest   poc  " is stored "Zztest Poc"', got = 'Zztest Poc', to_jsonb(got));

    insert into registration_adjustments (registration_id, event_id, amount_inr, poc_name, created_by)
    values (reg, ev, 100, 'ZZT staff', 'test0084') returning poc_name into got;
    out := out || pg_temp.chk('short ALL-CAPS words stay: "ZZT staff" -> "ZZT Staff"', got = 'ZZT Staff', to_jsonb(got));

    insert into registration_adjustments (registration_id, event_id, amount_inr, poc_name, created_by)
    values (reg, ev, 0, '   ', 'test0084') returning poc_name into got;
    out := out || pg_temp.chk('a blank name on a ₹0 adjustment is stored null', got is null, to_jsonb(got));

    insert into registration_adjustments (registration_id, event_id, amount_inr, poc_name, created_by)
    values (reg, ev, 100, 'ZZTEST  poc', 'test0084');
    select count(*) into n from poc_totals(ev) where lower(poc_name) = 'zztest poc';
    out := out || pg_temp.chk('"zztest poc" typed two ways is one POC on poc_totals', n = 1, to_jsonb(n));

    update registration_adjustments set poc_name = 'zztest  again' where created_by = 'test0084' and amount_inr = 0
    returning poc_name into got;
    out := out || pg_temp.chk('an edited name is put in case too', got = 'Zztest Again', to_jsonb(got));
  end if;

  out := out || pg_temp.chk('one Vinay on poc_totals',
    (select count(*) from poc_totals(ev) where lower(poc_name) = 'vinay') <= 1, null);

  fails := (length(out) - length(replace(out, 'FAIL ', ''))) / 5;
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
