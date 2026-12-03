-- Test script for 0039_other_registrations_hold_no_seat.sql. Run AFTER the migration, in the Supabase
-- SQL editor.
--
-- It checks, on two race categories of the live event:
--   - an Other Registration put in a race uses no seat; moving it to another race, cancelling it,
--     making it paid again and deleting it change no seat count, and it lands in the archive;
--   - turning an Other Registration into a real sale (payment_method manual) takes a seat, turning it
--     back gives it back;
--   - a normal registration still works as before: pending -> paid takes a seat, a category move
--     moves it, delete gives it back.
-- It also reports (INFO, not a failure) any category whose sold_count differs from its paid,
-- non-Other registrations, so drift from before 0039 is visible.
-- Then it RAISES AN ERROR ON PURPOSE: the error message is the report, and raising it rolls back
-- every change (BIBs and registration codes skip a few numbers).
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed".

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.sold(p_cat uuid)
returns int language sql as $$ select sold_count from ticket_categories where id = p_cat $$;

do $$
declare
  ev uuid;
  c1 uuid;
  c2 uuid;
  s1 int;
  s2 int;
  o uuid;
  n uuid;
  res jsonb;
  d record;
  out text := '';
  fails int;
begin
  -- Two race categories of the live event (BIB series, shown on the form).
  select event_id into ev from ticket_categories where bib_prefix is not null and not hidden_from_picker
  group by event_id order by count(*) desc limit 1;
  select id into c1 from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
  order by sort_order, id limit 1;
  select id into c2 from ticket_categories where event_id = ev and bib_prefix is not null and not hidden_from_picker
    and id <> c1 order by sort_order, id limit 1;
  if c2 is null then raise exception 'TEST REPORT: cannot run, need two race categories'; end if;
  s1 := pg_temp.sold(c1);
  s2 := pg_temp.sold(c2);

  out := out || pg_temp.chk('holds_seat rule',
    holds_seat('paid', 'razorpay') and holds_seat('paid', null) and not holds_seat('paid', 'other')
    and not holds_seat('pending', 'manual') and not holds_seat(null, null), null);

  -- 1. Other Registration in race c1
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             accepted_waiver, accepted_rules, kit_channel)
  values (ev, c1, 'paid', 0, 'Test Seat Other', 'other', true, true, 'expo') returning id into o;
  out := out || pg_temp.chk('Other in a race: no seat', pg_temp.sold(c1) = s1, to_jsonb(pg_temp.sold(c1) - s1));

  update registrations set ticket_category_id = c2 where id = o;
  out := out || pg_temp.chk('Other moved to another race: neither count changes',
    pg_temp.sold(c1) = s1 and pg_temp.sold(c2) = s2, jsonb_build_array(pg_temp.sold(c1) - s1, pg_temp.sold(c2) - s2));

  update registrations set payment_status = 'cancelled' where id = o;
  out := out || pg_temp.chk('Other cancelled: no seat given back', pg_temp.sold(c2) = s2, to_jsonb(pg_temp.sold(c2) - s2));

  update registrations set payment_status = 'paid' where id = o;
  out := out || pg_temp.chk('Other paid again: still no seat', pg_temp.sold(c2) = s2, to_jsonb(pg_temp.sold(c2) - s2));

  update registrations set payment_method = 'manual', manual_payment_mode = 'cash' where id = o;
  out := out || pg_temp.chk('Other turned into a real sale: takes a seat', pg_temp.sold(c2) = s2 + 1, to_jsonb(pg_temp.sold(c2) - s2));

  update registrations set payment_method = 'other', manual_payment_mode = null where id = o;
  out := out || pg_temp.chk('back to Other: seat given back', pg_temp.sold(c2) = s2, to_jsonb(pg_temp.sold(c2) - s2));

  res := delete_registration(o, 'test 0039', 'test');
  out := out || pg_temp.chk('Other deleted: no seat given back, archived',
    (res->>'ok')::boolean and pg_temp.sold(c2) = s2
    and exists (select 1 from registrations_deleted where id = o)
    and not exists (select 1 from registrations where id = o), res);

  -- 2. A normal registration, as before
  insert into registrations (event_id, ticket_category_id, payment_status, amount_inr, full_name, payment_method,
                             manual_payment_mode, accepted_waiver, accepted_rules, kit_channel)
  values (ev, c1, 'pending', 500, 'Test Seat Normal', 'manual', 'cash', true, true, 'expo') returning id into n;
  out := out || pg_temp.chk('normal pending: no seat yet', pg_temp.sold(c1) = s1, to_jsonb(pg_temp.sold(c1) - s1));

  update registrations set payment_status = 'paid' where id = n;
  out := out || pg_temp.chk('normal paid: takes a seat', pg_temp.sold(c1) = s1 + 1, to_jsonb(pg_temp.sold(c1) - s1));

  update registrations set ticket_category_id = c2 where id = n;
  out := out || pg_temp.chk('normal moved: seat moves',
    pg_temp.sold(c1) = s1 and pg_temp.sold(c2) = s2 + 1, jsonb_build_array(pg_temp.sold(c1) - s1, pg_temp.sold(c2) - s2));

  res := delete_registration(n, 'test 0039', 'test');
  out := out || pg_temp.chk('normal deleted: seat given back',
    (res->>'ok')::boolean and pg_temp.sold(c2) = s2, res);

  -- 3. Drift report (information only)
  for d in
    select tc.name, tc.sold_count,
           (select count(*) from registrations r
            where r.ticket_category_id = tc.id and holds_seat(r.payment_status::text, r.payment_method)) as seats
    from ticket_categories tc where tc.event_id = ev order by tc.sort_order, tc.name
  loop
    if d.sold_count <> d.seats then
      out := out || E'\nINFO drift: ' || d.name || ' sold_count ' || d.sold_count || ', seats held ' || d.seats;
    end if;
  end loop;

  fails := (length(out) - length(replace(out, E'\nFAIL ', ''))) / length(E'\nFAIL ');
  raise exception 'TEST REPORT: % failed (everything rolled back)%', fails, out;
end $$;
