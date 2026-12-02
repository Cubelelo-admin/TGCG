-- Test script for 0036_delete_registration.sql. Run AFTER the migration, in the Supabase SQL editor.
--
-- It checks:
--   - a reason under 3 characters is refused, and so is a registration whose kit was collected
--   - deleting a paid registration archives it (code, amount, channel, BIB, reason, snapshot),
--     removes the live row, gives back the category's sold_count and puts the BIB in bib_released
--   - the next registration paid in that category gets the lowest free BIB from the pool, which
--     is the deleted one when nothing lower was waiting
--   - deleting a pending registration works and frees no BIB
-- It makes a few test registrations (name "TEST DELETE ...") in the first category that draws
-- numbered BIBs. Then it RAISES AN ERROR ON PURPOSE: the error message is the test report, and
-- raising it rolls back every change. The registration-code sequence skips a few numbers.
--
-- Expected output: an error that starts with "TEST REPORT: 0 failed". Paste it back to Claude.

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail jsonb default null)
returns text language sql as $$
  select E'\n' || case when coalesce(p_ok, false) then 'PASS ' else 'FAIL ' end || p_name
    || case when coalesce(p_ok, false) then '' else '  ' || coalesce(p_detail::text, '(no detail)') end
$$;

create or replace function pg_temp.new_reg(p_event uuid, p_cat uuid, p_name text)
returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into registrations (
    event_id, ticket_category_id, amount_inr, full_name, email, phone, gender, city,
    date_of_birth, tshirt_size, emergency_phone, payment_method
  ) values (
    p_event, p_cat, 500, p_name, 'delete-test@test.local', '9000000001', 'female', 'Raipur',
    '1990-01-01', 'M', '9000000002', 'manual'
  ) returning id into v;
  return v;
end $$;

do $$
declare
  cat ticket_categories;
  sold0 int;
  a uuid;
  b uuid;
  c uuid;
  d uuid;
  bib_a text;
  next_free text;
  bib_c text;
  res jsonb;
  arch registrations_deleted;
  out text := '';
  fails int := 0;
  line text;
begin
  select * into cat from ticket_categories
  where bib_prefix is not null and bib_fixed_label is null
  order by sold_count desc limit 1;
  if cat.id is null then raise exception 'No category with numbered BIBs to test with'; end if;

  -- A paid registration with a BIB.
  a := pg_temp.new_reg(cat.event_id, cat.id, 'TEST DELETE A');
  update registrations set payment_status = 'paid' where id = a;
  select bib_number into bib_a from registrations where id = a;
  select sold_count into sold0 from ticket_categories where id = cat.id;

  line := pg_temp.chk('paid test registration got a BIB', bib_a is not null, null);
  out := out || line;

  -- Refusals.
  res := delete_registration(a, 'x', 'tester@test.local');
  line := pg_temp.chk('short reason refused', (res->>'ok')::boolean = false, res);
  out := out || line;

  b := pg_temp.new_reg(cat.event_id, cat.id, 'TEST DELETE B');
  update registrations set payment_status = 'paid', checked_in = true where id = b;
  res := delete_registration(b, 'duplicate entry', 'tester@test.local');
  line := pg_temp.chk('collected kit refused', (res->>'ok')::boolean = false and exists (select 1 from registrations where id = b), res);
  out := out || line;

  -- Delete the paid one.
  res := delete_registration(a, 'duplicate entry', 'tester@test.local');
  line := pg_temp.chk('delete ok', (res->>'ok')::boolean, res);
  out := out || line;
  line := pg_temp.chk('live row gone', not exists (select 1 from registrations where id = a), null);
  out := out || line;
  select * into arch from registrations_deleted where id = a;
  line := pg_temp.chk('archived with reason, admin, amount, channel and BIB',
    arch.id = a and arch.reason = 'duplicate entry' and arch.deleted_by = 'tester@test.local'
      and arch.amount_inr = 500 and arch.payment_method = 'manual' and arch.bib_number = bib_a
      and arch.bib_released and arch.payment_status = 'paid' and arch.snapshot ? 'registration',
    to_jsonb(arch) - 'snapshot');
  out := out || line;
  line := pg_temp.chk('sold_count given back',
    (select sold_count from ticket_categories where id = cat.id) = greatest(sold0 - 1, 0),
    jsonb_build_object('before', sold0, 'after', (select sold_count from ticket_categories where id = cat.id)));
  out := out || line;
  line := pg_temp.chk('BIB in the release pool',
    exists (select 1 from bib_released where event_id = cat.event_id and bib_number = bib_a), null);
  out := out || line;

  -- The next paid registration in the category takes the lowest free number from the pool.
  select min(bib_number) into next_free from bib_released r
  where r.event_id = cat.event_id and r.prefix = cat.bib_prefix
    and not exists (select 1 from registrations x where x.event_id = r.event_id and x.bib_number = r.bib_number);
  c := pg_temp.new_reg(cat.event_id, cat.id, 'TEST DELETE C');
  update registrations set payment_status = 'paid' where id = c;
  select bib_number into bib_c from registrations where id = c;
  line := pg_temp.chk('next registration reuses a freed BIB (' || coalesce(next_free, '?') || ')', bib_c = next_free,
    jsonb_build_object('got', bib_c, 'expected', next_free, 'deleted_bib', bib_a));
  out := out || line;
  if next_free = bib_a then
    out := out || E'\n     (it is the deleted BIB itself)';
  else
    out := out || E'\n     (an older freed number was lower, so the deleted BIB ' || bib_a || ' is next in line)';
  end if;

  -- A pending registration: deleted, no BIB freed.
  d := pg_temp.new_reg(cat.event_id, cat.id, 'TEST DELETE D');
  res := delete_registration(d, 'abandoned checkout', 'tester@test.local');
  line := pg_temp.chk('pending registration deleted, no BIB freed',
    (res->>'ok')::boolean and (res->>'bib') is null and not exists (select 1 from registrations where id = d), res);
  out := out || line;

  select count(*) into fails from regexp_matches(out, E'\nFAIL ', 'g');
  raise exception 'TEST REPORT: % failed%', fails, out;
end $$;
