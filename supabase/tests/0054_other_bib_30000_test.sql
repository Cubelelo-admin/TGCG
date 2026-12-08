-- Test script for 0054_other_bib_30000.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- Checks that Other Registrations now take BIBs from the 30000 series (30001+) and file them by their own number,
-- that race runners keep their category's series, and that no Other Registration outside a kit order still holds a
-- 7xxxx BIB. It makes test registrations (Test 0054 …) in the first race category of an event.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back every change.
-- (0038's test checks the 7 series in three places: from 0054 on those three fail by design, this test replaces them.)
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
  v_acat uuid;
  v_prefix text;
  v_cat uuid;
  v_grp uuid;
  o1 uuid;
  o2 uuid;
  o3 uuid;
  a uuid;
  v_bib text;
  v_bib2 text;
  v_seven text;
  v_n int;
  out text := '';
  fails int;
begin
  -- 1. Before any test row: the categories and the renumbering.
  select count(*) into v_n from ticket_categories where name = 'Other' and bib_prefix is distinct from '3';
  out := out || pg_temp.chk('every "Other" category has prefix 3', v_n = 0, to_jsonb(v_n));
  select count(*) into v_n from ticket_categories where bib_prefix = '3' and name <> 'Other';
  out := out || pg_temp.chk('no race category uses prefix 3', v_n = 0, to_jsonb(v_n));
  select count(*) into v_n
  from registrations g
  where g.payment_method = 'other' and g.payment_status = 'paid' and g.kit_bib and g.bib_number ~ '^7\d{4}$'
    and not exists (select 1 from kit_order_runners kr where kr.registration_id = g.id)
    and not exists (select 1 from kit_order_lines l where l.registration_id = g.id and l.status <> 'cancelled');
  out := out || pg_temp.chk('no Other Registration outside a kit order holds a 7xxxx BIB', v_n = 0, to_jsonb(v_n));

  -- 2. A race category with a numbered series (the first by sort order), and its event.
  select tc.event_id, tc.id, tc.bib_prefix into ev, v_acat, v_prefix
  from ticket_categories tc
  where tc.bib_prefix ~ '^\d+$' and tc.bib_fixed_label is null and tc.name <> 'Other' and tc.is_active
  order by tc.sort_order, tc.id limit 1;
  if ev is null then raise exception 'TEST REPORT: cannot run, no race category with a BIB series'; end if;

  v_cat := admin_other_category(ev);
  out := out || pg_temp.chk('Other category: hidden, ₹0, series 3',
    (select not is_active and price_inr = 0 and bib_prefix = '3' and hidden_from_picker
     from ticket_categories where id = v_cat), null);
  out := out || pg_temp.chk('asking again gives the same category', admin_other_category(ev) = v_cat, null);

  -- 3. Other Registrations: o1 in the race category, o2 in Other, o3 with BIB unticked. a: a race runner.
  insert into registration_groups (event_id, organizer_full_name, attendee_count, amount_total_inr)
  values (ev, 'Test 0054 Other', 3, 0) returning id into v_grp;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             group_id, accepted_waiver, accepted_rules, kit_channel)
  values (ev, v_acat, 'paid', 0, 'Test 0054 Other One', 'other', v_grp, true, true, 'expo') returning id into o1;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             group_id, accepted_waiver, accepted_rules, kit_channel)
  values (ev, v_cat, 'paid', 0, 'Test 0054 Other Two', 'other', v_grp, true, true, 'expo') returning id into o2;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             group_id, accepted_waiver, accepted_rules, kit_channel, kit_bib)
  values (ev, v_cat, 'paid', 0, 'Test 0054 Other Three', 'other', v_grp, true, true, 'expo', false)
  returning id into o3;
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, email, phone,
                             gender, city, date_of_birth, tshirt_size, emergency_phone, accepted_waiver, accepted_rules)
  values (ev, v_acat, 'paid', 500, 'Test 0054 Runner', 'test0054@test.local', '9000005401', 'female', 'Raipur',
          '1990-01-01', 'M', '9111111111', true, true)
  returning id into a;

  select bib_number into v_bib from registrations where id = o1;
  out := out || pg_temp.chk('Other Registration in a race category: 3xxxx BIB', v_bib ~ '^3\d{4}$', to_jsonb(v_bib));
  select bib_number into v_bib2 from registrations where id = o2;
  out := out || pg_temp.chk('Other Registration in Other: 3xxxx BIB, the next one',
    v_bib2 ~ '^3\d{4}$' and v_bib2 <> v_bib, to_jsonb(v_bib2));
  out := out || pg_temp.chk('BIB unticked: no BIB number', (select bib_number is null from registrations where id = o3), null);
  out := out || pg_temp.chk('race runner keeps the category''s series',
    (select bib_number ~ '^\d{5}$' and left(bib_number, length(v_prefix)) = v_prefix from registrations where id = a),
    (select to_jsonb(bib_number) from registrations where id = a));

  -- 4. Folders: a 3xxxx BIB by its own number.
  out := out || pg_temp.chk('3xxxx BIB filed by its own number (BF-3…)',
    kit_bib_bin(o1) = kit_bib_folder_code('3', v_bib, kit_bib_folder_size(ev)) and kit_bib_bin(o1) like 'BF-3%',
    to_jsonb(kit_bib_bin(o1)));
  out := out || pg_temp.chk('the folder list holds that folder',
    exists (select 1 from kit_bib_folder_list(ev) f where f.code = kit_bib_bin(o1) and f.bibs >= 1), null);
  out := out || pg_temp.chk('race runner filed by the category''s series',
    kit_bib_bin(a) like 'BF-' || v_prefix || '%', to_jsonb(kit_bib_bin(a)));

  -- 5. A 7xxxx BIB typed in by hand still files under BF-7; clearing it gives a 3xxxx number.
  select '7' || lpad(n::text, 4, '0') into v_seven
  from generate_series(9999, 9000, -1) n
  where not exists (select 1 from registrations r where r.event_id = ev and r.bib_number = '7' || lpad(n::text, 4, '0'))
  limit 1;
  update registrations set bib_number = v_seven where id = o2;
  out := out || pg_temp.chk('hand-typed 7xxxx BIB kept and filed under BF-7',
    (select bib_number = v_seven from registrations where id = o2) and kit_bib_bin(o2) like 'BF-7%',
    to_jsonb(kit_bib_bin(o2)));
  update registrations set bib_number = null where id = o2;
  out := out || pg_temp.chk('cleared: the next 3xxxx BIB (as 0054 renumbers)',
    (select bib_number ~ '^3\d{4}$' and bib_number <> v_bib from registrations where id = o2),
    (select to_jsonb(bib_number) from registrations where id = o2));

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
