-- Test script for 0068_drop_pack.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks: no PACK stock row and no open PACK alert in any event; kit_seed_stock makes no PACK even with corporate
-- runners, and deletes one put back (resolving its open alert); desk kit stacks are still seeded; PACK stays a
-- reserved code; rights stay service role only. Everything is rolled back: it RAISES AN ERROR ON PURPOSE and the
-- error message is the report.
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
  cat uuid;
  a uuid;
  res jsonb;
  fails int;
begin
  out := out || pg_temp.chk('no PACK stock row in any event', not exists (select 1 from kit_stock where code = 'PACK'), null);
  out := out || pg_temp.chk('no open PACK alert',
    not exists (select 1 from kit_bin_alerts where bin_code = 'PACK' and status = 'open'), null);

  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into cat from ticket_categories where event_id = ev order by sort_order, id limit 1;
  if ev is null or cat is null then raise exception 'TEST REPORT: cannot run, no event'; end if;

  -- A corporate runner, so 0063's seed would have made PACK.
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             tshirt_size, accepted_waiver, accepted_rules, kit_channel, kit_group, poc_name)
  values (ev, cat, 'paid', 0, 'Test 0068 Corp', 'manual', 'M', true, true, 'corporate', 'Test 0068 Co', 'Test 0068 Co');
  if not exists (select 1 from kit_pigeonholes where event_id = ev and retired_at is null) then
    perform kit_setup_desks(ev, array['A'], 8, 'test0068');
  end if;
  res := kit_seed_stock(ev);
  out := out || pg_temp.chk('seed with corporate runners makes no PACK',
    (res->>'ok')::boolean and not exists (select 1 from kit_stock where event_id = ev and code = 'PACK'), res);
  out := out || pg_temp.chk('seed still makes the desk kit stacks',
    exists (select 1 from kit_stock s join kit_pigeonholes h on h.event_id = s.event_id and s.code = kit_desk_stack(h.station)
            where s.event_id = ev and h.retired_at is null), null);

  -- A PACK put back, with an open alert: the seed removes both.
  insert into kit_stock (event_id, code, kind) values (ev, 'PACK', 'bag');
  insert into kit_bin_alerts (event_id, bin_code, status, raised_by, reports)
  values (ev, 'PACK', 'open', 'system', 1) returning id into a;
  res := kit_seed_stock(ev);
  out := out || pg_temp.chk('seed deletes a PACK row left over',
    not exists (select 1 from kit_stock where event_id = ev and code = 'PACK'), res);
  out := out || pg_temp.chk('and resolves its open alert',
    (select status = 'resolved' and resolved_by = 'system' from kit_bin_alerts where id = a), null);

  out := out || pg_temp.chk('PACK stays a reserved code', kit_code_kind('PACK') = 'pack', to_jsonb(kit_code_kind('PACK')));
  out := out || pg_temp.chk('rights: kit_seed_stock stays service role only',
    not has_function_privilege('anon', 'kit_seed_stock(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'kit_seed_stock(uuid)', 'execute'), null);

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
