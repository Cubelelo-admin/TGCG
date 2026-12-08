-- Child runners in the kit flow (docs/child-runner-kit-design.md; plan: docs/child-runner-kit-plan.md).
--
-- A child runner (category Child Runner (Below 12), BIB label SUPERHERO) gets a SUPERHERO BIB and nothing else.
-- Corporate orders count children apart and pack their SUPERHERO BIBs like bottles. Each expo desk keeps a counted
-- KID- stack, and the volunteer scans the common SUPERHERO code once per child at handover.
--
--   item checks           'superhero' joins kit_inv_items, kit_stock_boxes, kit_order_needs, kit_box_lines,
--                         kit_order_shorts, kit_tasks, kit_order_lines and kit_stock. Each old check is found by its
--                         definition and replaced by a named one.
--   kit_inv_items         code: the SUPERHERO BIB's barcode (superhero row only); a weighed SUPERHERO BIB refused.
--   kit_stock_settings    hero_cap (default 20): a desk stack's full size.
--   kit_orders            heroes_by_runner {reg id: 0|1}, like bags_by_runner.
--   kit_expo_handover     new: 0038's kit_handover plus the SUPERHERO scans. kit_handover stays, unused.
--   kit_hero_code_learn, kit_hero_code, kit_seed_hero_stacks, kit_hero_stack_save   new.
--   replaced              kit_inv_item_name, kit_inv_item_save, kit_tshirt_code_learn, kit_default_items,
--                         kit_check_items, kit_items_count, kit_build_lines, kit_order_edit, kit_stock_threshold,
--                         kit_seed_stock, kit_corp_order_preview, kit_corp_order_create, kit_dispatch,
--                         kit_corp_to_come, kit_corp_short_report, kit_stock_box_create (7 inputs).
--   data                  open expo orders get heroes_by_runner; desks already set up get their KID- stacks.
--
-- Choices (plan):
--   A  A child is a runner whose BIB is SUPERHERO (the category's fixed label). No new column.
--   B  One item key, superhero ("SUPERHERO BIB"), in every item list.
--   C  Kit items {bib, tshirt, bags, superhero}: a child gets superhero 1 when BIB is ticked, never a T-shirt or bag.
--   D  kit_expo_handover: 0038's checks, then the SUPERHERO checks, then the runner's QR (needed whenever the order
--      hands over anything, a child alone included).
--   E  KID-<desk> stacks (kind superhero) when the event has a SUPERHERO category; alert below
--      ceil(hero_cap x threshold_pct / 100). kit_stock_save_settings (5 inputs) is unchanged.
--   F  heroes_by_runner on expo orders; the handover writes one done superhero line per child from KID-<desk>.
--   G  The SUPERHERO code in kit_inv_items.code; kit_tshirt_code_learn refuses it and KID- labels.
--   H  Corporate preview and create: children apart from T-shirts; a superhero need and task.
--      Task order: T-shirt, BIB, SUPERHERO BIB, Bottle, Bag, Napkin, Bib clip set.
--   I  A superhero task is offered to pickers who have bib.
--   J  Packing: Part 2's functions, unchanged; never weighed.
--   K  Lines read "3 × SUPERHERO BIB".
--   L  Shorts and top-ups accept superhero.
--   M  Other registrations: the child category (app).   N  Exceptions desk (app).
--   O  Not touched: online registration, bulk import, kit_corp_lock, 0041-0045 group boxes, expo pickers, folders.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
-- The item key (choice B). Each old check is found by its definition (0030, 0037, 0046, 0047 and 0048 made them
-- inline), dropped, and added again by a fixed name with 'superhero'. A re-run finds and replaces the named ones.
do $$
declare
  t record;
  c record;
begin
  for t in select * from (values
    ('kit_inv_items', '^CHECK \(\(item = ANY \(ARRAY\[', 'kit_inv_items_item_check',
     $c$check (item in ('tshirt', 'bib', 'bag', 'bottle', 'napkin', 'clip', 'kit', 'superhero'))$c$),
    ('kit_inv_items', '^CHECK \(\(\(NOT weigh\) OR \(item <> ALL \(ARRAY\[', 'kit_inv_items_weigh_check',
     $c$check (not weigh or item not in ('tshirt', 'bib', 'superhero'))$c$),
    ('kit_stock_boxes', '^CHECK \(\(item = ANY \(ARRAY\[', 'kit_stock_boxes_item_check',
     $c$check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'kit', 'superhero'))$c$),
    ('kit_order_needs', '^CHECK \(\(item = ANY \(ARRAY\[', 'kit_order_needs_item_check',
     $c$check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero'))$c$),
    ('kit_box_lines', '^CHECK \(\(item = ANY \(ARRAY\[', 'kit_box_lines_item_check',
     $c$check (item in ('bib', 'tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero'))$c$),
    ('kit_order_shorts', '^CHECK \(\(item = ANY \(ARRAY\[', 'kit_order_shorts_item_check',
     $c$check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero'))$c$),
    ('kit_tasks', '^CHECK \(\(kind = ANY \(ARRAY\[', 'kit_tasks_kind_check',
     $c$check (kind in ('bib', 'tshirt', 'pack', 'special', 'bag', 'bottle', 'napkin', 'clip', 'superhero'))$c$),
    ('kit_order_lines', '^CHECK \(\(kind = ANY \(ARRAY\[', 'kit_order_lines_kind_check',
     $c$check (kind in ('bib', 'tshirt', 'pack', 'superhero'))$c$),
    ('kit_stock', '^CHECK \(\(kind = ANY \(ARRAY\[', 'kit_stock_kind_check',
     $c$check (kind in ('tshirt', 'bag', 'superhero'))$c$)
  ) v(tbl, pat, name, def) loop
    for c in
      select conname from pg_constraint
      where conrelid = t.tbl::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ t.pat
    loop
      execute format('alter table %I drop constraint %I', t.tbl, c.conname);
    end loop;
    execute format('alter table %I drop constraint if exists %I', t.tbl, t.name);
    execute format('alter table %I add constraint %I %s', t.tbl, t.name, t.def);
  end loop;
end $$;

-- The SUPERHERO code (choice G).
alter table kit_inv_items add column if not exists code text;
alter table kit_inv_items drop constraint if exists kit_inv_items_code_check;
alter table kit_inv_items add constraint kit_inv_items_code_check check (code is null or item = 'superhero');

-- Desk stacks (choice E).
alter table kit_stock_settings add column if not exists hero_cap int not null default 20
  check (hero_cap between 1 and 10000);

-- Expo orders (choice F).
alter table kit_orders add column if not exists heroes_by_runner jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------------------
-- 2. The item and its code (choices B, G, J)
-- ---------------------------------------------------------------------------
create or replace function kit_inv_item_name(p_item text)
returns text as $$
  select case p_item
    when 'tshirt' then 'T-shirt' when 'bib' then 'BIB' when 'bag' then 'Bag' when 'bottle' then 'Bottle'
    when 'napkin' then 'Napkin' when 'clip' then 'Bib clip set' when 'kit' then 'Kit'
    when 'superhero' then 'SUPERHERO BIB' end
$$ language sql immutable;

-- 0046's, plus: a SUPERHERO BIB is never weighed. Saving keeps a learned code.
create or replace function kit_inv_item_save(
  p_event_id uuid, p_item text, p_lot_sizes int[], p_weigh boolean, p_unit_g numeric, p_tolerance_pct numeric,
  p_admin text
) returns jsonb as $$
declare
  v_name text := kit_inv_item_name(p_item);
  v_lots int[];
  v_weigh boolean := coalesce(p_weigh, false);
  v_unit numeric := case when p_unit_g > 0 and p_unit_g < 1000000 then p_unit_g end;
  v_tol numeric := coalesce(p_tolerance_pct, 2);
begin
  if v_name is null then
    return jsonb_build_object('ok', false, 'message', 'Unknown item');
  end if;
  if exists (select 1 from unnest(coalesce(p_lot_sizes, '{}')) x where x is null or x not between 1 and 10000) then
    return jsonb_build_object('ok', false, 'message', 'Lot sizes are 1 to 10000, at most 6 of them');
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into v_lots from unnest(coalesce(p_lot_sizes, '{}')) x;
  if cardinality(v_lots) > 6 then
    return jsonb_build_object('ok', false, 'message', 'Lot sizes are 1 to 10000, at most 6 of them');
  end if;
  if v_weigh and p_item = 'superhero' then
    return jsonb_build_object('ok', false, 'message', 'SUPERHERO BIBs are counted, not weighed');
  end if;
  if v_weigh and p_item in ('tshirt', 'bib') then
    return jsonb_build_object('ok', false, 'message', 'T-shirts and BIBs carry a code: they are scanned, not weighed');
  end if;
  if v_weigh and v_unit is null then
    return jsonb_build_object('ok', false, 'message', 'Type the weight of one ' || v_name || ' in grams');
  end if;
  if v_tol not between 0 and 50 then
    return jsonb_build_object('ok', false, 'message', 'The tolerance must be between 0% and 50%');
  end if;

  insert into kit_inv_items (event_id, item, lot_sizes, weigh, unit_g, tolerance_pct, updated_by, updated_at)
  values (p_event_id, p_item, v_lots, v_weigh, v_unit, v_tol, p_admin, now())
  on conflict (event_id, item) do update
  set lot_sizes = excluded.lot_sizes, weigh = excluded.weigh, unit_g = excluded.unit_g,
      tolerance_pct = excluded.tolerance_pct, updated_by = excluded.updated_by, updated_at = now();

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, p_item, 'inv-item',
    v_name || ': lots ' || coalesce(nullif(array_to_string(v_lots, ', '), ''), 'none')
      || case when v_weigh then ' · weigh ' || v_unit || ' g ± ' || v_tol || '%' else '' end,
    p_admin);
  return jsonb_build_object('ok', true, 'message', 'Saved: ' || v_name);
end;
$$ language plpgsql;

-- The event's SUPERHERO BIB code, or null.
create or replace function kit_hero_code(p_event_id uuid)
returns text as $$
  select code from kit_inv_items where event_id = p_event_id and item = 'superhero'
$$ language sql stable;

-- An admin scans one SUPERHERO BIB; its barcode is stored on the superhero item row.
create or replace function kit_hero_code_learn(p_event_id uuid, p_code text, p_admin text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_size text;
  v_old text;
begin
  if v_code = '' or length(v_code) > 200 then
    return jsonb_build_object('ok', false, 'message', 'Scan the barcode on a SUPERHERO BIB');
  end if;
  if v_code ~ '^(SB|LOC|BF|Z|KB|MF|TS|BAG|KID|CT|O)-' then
    return jsonb_build_object('ok', false, 'message', 'That is one of our labels: scan the barcode on a SUPERHERO BIB');
  end if;
  select size into v_size from kit_tshirt_codes where event_id = p_event_id and code = v_code;
  if v_size is not null then
    return jsonb_build_object('ok', false, 'message', 'That is the T-shirt size ' || v_size || ' code: scan a SUPERHERO BIB');
  end if;
  if v_code ~ '^\d+$' and exists (select 1 from registrations where event_id = p_event_id and bib_number = v_code) then
    return jsonb_build_object('ok', false, 'message', 'That is BIB ' || v_code || ' of a runner: scan a SUPERHERO BIB');
  end if;

  v_old := kit_hero_code(p_event_id);
  if v_old = v_code then
    return jsonb_build_object('ok', true, 'message', 'Already learned');
  end if;

  insert into kit_inv_items (event_id, item, lot_sizes, code, updated_by, updated_at)
  values (p_event_id, 'superhero', '{}', v_code, p_admin, now())
  on conflict (event_id, item) do update set code = excluded.code, updated_by = excluded.updated_by, updated_at = now();

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'hero-code',
    case when v_old is not null then 'replaced (was ' || v_old || ')' else 'learned' end, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when v_old is not null then 'SUPERHERO BIB code replaced' else 'SUPERHERO BIB code learned' end);
end;
$$ language plpgsql;

-- 0046's, plus KID- in our labels and the event's SUPERHERO code refused.
create or replace function kit_tshirt_code_learn(p_event_id uuid, p_size text, p_code text, p_admin text)
returns jsonb as $$
declare
  v_size text := upper(trim(coalesce(p_size, '')));
  v_code text := upper(trim(coalesce(p_code, '')));
  v_other text;
  v_old text;
begin
  if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
    return jsonb_build_object('ok', false, 'message', 'Unknown size');
  end if;
  if v_code = '' or length(v_code) > 200 then
    return jsonb_build_object('ok', false, 'message', 'Scan the QR on the T-shirt');
  end if;
  if v_code ~ '^\d+$' then
    return jsonb_build_object('ok', false, 'message', 'That is a number, like a BIB barcode: scan the QR on the T-shirt');
  end if;
  if v_code ~ '^(SB|LOC|BF|Z|KB|MF|TS|BAG|KID|CT|O)-' then
    return jsonb_build_object('ok', false, 'message', 'That is one of our labels: scan the QR on the T-shirt');
  end if;
  if v_code = kit_hero_code(p_event_id) then
    return jsonb_build_object('ok', false, 'message', 'That is the SUPERHERO BIB code: scan the QR on the T-shirt');
  end if;

  select size into v_other from kit_tshirt_codes where event_id = p_event_id and code = v_code;
  if v_other is not null and v_other <> v_size then
    return jsonb_build_object('ok', false, 'message', 'This code is already size ' || v_other);
  end if;
  if v_other = v_size then
    return jsonb_build_object('ok', true, 'message', 'Already learned: size ' || v_size);
  end if;

  delete from kit_tshirt_codes where event_id = p_event_id and size = v_size returning code into v_old;
  insert into kit_tshirt_codes (event_id, code, size, learned_by, learned_at)
  values (p_event_id, v_code, v_size, p_admin, now());

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'tshirt-code',
    'size ' || v_size || case when v_old is not null then ' (was ' || v_old || ')' else '' end, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when v_old is not null then 'Size ' || v_size || ': code replaced' else 'Size ' || v_size || ' learned' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Kit items (choice C)
-- ---------------------------------------------------------------------------
-- What a runner collects by default: {bib: 0|1, tshirt: {SIZE: 1}, bags: 0|1, superhero: 0|1}.
-- A child (BIB SUPERHERO) gets a SUPERHERO BIB when BIB is ticked, and nothing else.
create or replace function kit_default_items(p_reg uuid)
returns jsonb as $$
  select jsonb_build_object(
    'bib', case when r.kit_bib and r.bib_number is not null and r.bib_number <> 'SUPERHERO' then 1 else 0 end,
    'tshirt', case when r.kit_tshirt and r.tshirt_size is not null and r.bib_number is distinct from 'SUPERHERO'
                   then jsonb_build_object(upper(r.tshirt_size), 1) else '{}'::jsonb end,
    'bags', case when r.kit_bag and r.bib_number is distinct from 'SUPERHERO' then 1 else 0 end,
    'superhero', case when r.kit_bib and r.bib_number = 'SUPERHERO' then 1 else 0 end)
  from registrations r where r.id = p_reg
$$ language sql stable;

-- 0038's checks, plus superhero: 0 or 1, a child's only item.
create or replace function kit_check_items(p_reg uuid, p_items jsonb)
returns text as $$
declare
  r registrations;
  k text;
  v jsonb;
  n int := 0;
  v_child boolean;
begin
  select * into r from registrations where id = p_reg;
  if not found then return 'Runner not found'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'object' then
    return r.full_name || ': bad item list';
  end if;
  for k in select jsonb_object_keys(p_items) loop
    if k not in ('bib', 'tshirt', 'bags', 'superhero') then return 'Unknown item ' || k; end if;
  end loop;
  if coalesce(p_items->>'bib', '0') !~ '^[01]$' then
    return r.full_name || ': BIB is 0 or 1';
  end if;
  if p_items->>'bib' = '1' and (r.bib_number is null or r.bib_number = 'SUPERHERO') then
    return r.full_name || ' has no BIB number';
  end if;
  if p_items ? 'tshirt' then
    if jsonb_typeof(p_items->'tshirt') <> 'object' then return r.full_name || ': bad T-shirt list'; end if;
    for k, v in select key, value from jsonb_each(p_items->'tshirt') loop
      if upper(k) not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
        return 'Unknown T-shirt size ' || k;
      end if;
      if v::text !~ '^\d+$' then return r.full_name || ': bad T-shirt quantity'; end if;
      n := n + v::text::int;
    end loop;
    if n > 5 then return r.full_name || ': at most 5 T-shirts'; end if;
  end if;
  if coalesce(p_items->>'bags', '0') !~ '^\d+$' or coalesce((p_items->>'bags')::int, 0) > 5 then
    return r.full_name || ': 0 to 5 bags';
  end if;

  v_child := r.bib_number is not distinct from 'SUPERHERO';
  if coalesce(p_items->>'superhero', '0') !~ '^[01]$' then
    return r.full_name || ': SUPERHERO BIB is 0 or 1';
  end if;
  if p_items->>'superhero' = '1' and not v_child then
    return r.full_name || ' isn''t a child runner: no SUPERHERO BIB';
  end if;
  if v_child and n > 0 then
    return r.full_name || ' is a child runner: no T-shirt';
  end if;
  if v_child and coalesce((p_items->>'bags')::int, 0) > 0 then
    return r.full_name || ' is a child runner: no kit bag';
  end if;
  return null;
end;
$$ language plpgsql stable;

create or replace function kit_items_count(p_items jsonb)
returns int as $$
  select coalesce((p_items->>'bib')::int, 0)
    + coalesce((select sum(value::text::int) from jsonb_each(coalesce(p_items->'tshirt', '{}'::jsonb)))::int, 0)
    + coalesce((p_items->>'bags')::int, 0)
    + coalesce((p_items->>'superhero')::int, 0)
$$ language sql immutable;

-- ---------------------------------------------------------------------------
-- 4. Expo orders (choices D, F)
-- ---------------------------------------------------------------------------
-- 0038's, plus the runner's SUPERHERO BIB count on the order (never picked).
create or replace function kit_build_lines(p_order uuid, p_reg uuid, p_status text, p_items jsonb default null)
returns void as $$
declare
  r registrations;
  v_items jsonb;
  v_done timestamptz := case when p_status = 'done' then now() end;
  s record;
begin
  select * into r from registrations where id = p_reg;
  v_items := coalesce(p_items, kit_default_items(p_reg));
  if coalesce((v_items->>'bib')::int, 0) = 1 and r.bib_number is not null and r.bib_number <> 'SUPERHERO' then
    insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, done_at)
    values (p_order, p_reg, 'bib', kit_bib_bin(p_reg), p_status, v_done);
  end if;
  for s in select upper(key) as size, value::text::int as qty
           from jsonb_each(coalesce(v_items->'tshirt', '{}'::jsonb)) loop
    insert into kit_order_lines (order_id, registration_id, kind, size, bin_code, status, done_at)
    select p_order, p_reg, 'tshirt', s.size, 'TS-' || s.size, p_status, v_done
    from generate_series(1, s.qty);
  end loop;
  update kit_orders
  set bags_by_runner = bags_by_runner || jsonb_build_object(p_reg::text, coalesce((v_items->>'bags')::int, 0)),
      heroes_by_runner = heroes_by_runner || jsonb_build_object(p_reg::text, coalesce((v_items->>'superhero')::int, 0))
  where id = p_order;
end;
$$ language plpgsql;

-- 0038's, plus SUPERHERO BIBs in heroes_by_runner; an order with no line, no bag and no SUPERHERO BIB is empty.
create or replace function kit_order_edit(p_order uuid, p_items jsonb, p_email text, p_is_admin boolean default false)
returns jsonb as $$
declare
  v_order kit_orders;
  v_task kit_tasks;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_runners uuid[];
  v_key text;
  v_reg uuid;
  v_it jsonb;
  v_msg text;
  v_size text;
  v_want int;
  v_have int;
  v_line uuid;
  v_ptask uuid;
begin
  select * into v_order from kit_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Order not found'); end if;
  if v_order.status <> 'picking' then
    return jsonb_build_object('ok', false, 'message', 'Order ' || v_order.code || ' is ' || v_order.status || ': it can''t be edited');
  end if;
  select * into v_task from kit_tasks
  where order_id = p_order and kind = 'special' and status in ('queued', 'accepted') limit 1 for update;
  if not found or (not p_is_admin and (v_task.status <> 'accepted' or v_task.taken_by is distinct from v_email)) then
    return jsonb_build_object('ok', false, 'message', 'Take the special task first');
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'object' then
    return jsonb_build_object('ok', false, 'message', 'Bad item list');
  end if;

  select array_agg(x) into v_runners from kit_order_runners(p_order) x;
  for v_key in select jsonb_object_keys(p_items) loop
    if v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not (v_key::uuid = any (v_runners)) then
      return jsonb_build_object('ok', false, 'message', 'Edited items for a runner who is not in this order');
    end if;
    v_msg := kit_check_items(v_key::uuid, p_items->v_key);
    if v_msg is not null then return jsonb_build_object('ok', false, 'message', v_msg); end if;
  end loop;

  begin   -- a sub-block = a savepoint: an edit that would empty the order changes nothing
    for v_key in select jsonb_object_keys(p_items) loop
      v_reg := v_key::uuid;
      v_it := p_items->v_key;

      -- BIB
      select count(*) into v_have from kit_order_lines
      where order_id = p_order and registration_id = v_reg and kind = 'bib' and status <> 'cancelled';
      v_want := coalesce((v_it->>'bib')::int, 0);
      if v_want < v_have then
        update kit_order_lines set status = 'cancelled'
        where order_id = p_order and registration_id = v_reg and kind = 'bib' and status <> 'cancelled';
      elsif v_want > v_have then
        insert into kit_order_lines (order_id, task_id, registration_id, kind, bin_code, status, picked_at, done_at)
        values (p_order, v_task.id, v_reg, 'bib', kit_bib_bin(v_reg), 'done', now(), now());
      end if;

      -- T-shirts, size by size
      for v_size in
        select upper(key) from jsonb_each(coalesce(v_it->'tshirt', '{}'::jsonb))
        union
        select size from kit_order_lines
        where order_id = p_order and registration_id = v_reg and kind = 'tshirt' and status <> 'cancelled'
      loop
        v_want := coalesce((select sum(value::text::int) from jsonb_each(coalesce(v_it->'tshirt', '{}'::jsonb))
                            where upper(key) = v_size), 0);
        select count(*) into v_have from kit_order_lines
        where order_id = p_order and registration_id = v_reg and kind = 'tshirt' and size = v_size
          and status <> 'cancelled';
        while v_have < v_want loop
          -- Insert unpicked, then mark picked: the stock trigger fires on UPDATE only.
          insert into kit_order_lines (order_id, task_id, registration_id, kind, size, bin_code, status)
          values (p_order, v_task.id, v_reg, 'tshirt', v_size, 'TS-' || v_size, 'pending')
          returning id into v_line;
          update kit_order_lines set picked_at = now(), status = 'done', done_at = now() where id = v_line;
          v_have := v_have + 1;
        end loop;
        while v_have > v_want loop
          select id into v_line from kit_order_lines
          where order_id = p_order and registration_id = v_reg and kind = 'tshirt' and size = v_size
            and status <> 'cancelled'
          order by (picked_at is null) desc, (status = 'pending') desc
          limit 1;
          update kit_order_lines set status = 'cancelled' where id = v_line;
          v_have := v_have - 1;
        end loop;
      end loop;

      -- Bags and the SUPERHERO BIB
      update kit_orders
      set bags_by_runner = bags_by_runner || jsonb_build_object(v_key, coalesce((v_it->>'bags')::int, 0)),
          heroes_by_runner = heroes_by_runner || jsonb_build_object(v_key, coalesce((v_it->>'superhero')::int, 0))
      where id = p_order;
    end loop;

    if not exists (select 1 from kit_order_lines where order_id = p_order and status <> 'cancelled')
       and (select coalesce(sum(value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner)
            where o.id = p_order) = 0
       and (select coalesce(sum(value::text::int), 0) from kit_orders o, jsonb_each(o.heroes_by_runner)
            where o.id = p_order) = 0 then
      raise exception 'kit_order_edit:empty';
    end if;
  exception when raise_exception then
    if sqlerrm = 'kit_order_edit:empty' then
      return jsonb_build_object('ok', false, 'message', 'Nothing left in the order: cancel it instead');
    end if;
    raise;
  end;

  -- Picker tasks left with nothing to pick: cancelled, their picker freed.
  for v_ptask in
    select k.id from kit_tasks k
    where k.order_id = p_order and k.kind <> 'special' and k.status in ('queued', 'offered', 'accepted')
      and not exists (select 1 from kit_order_lines l where l.task_id = k.id and l.status <> 'cancelled')
  loop
    update kit_pickers set current_task_id = null, free_since = now() where current_task_id = v_ptask;
    update kit_tasks set status = 'cancelled', picker_id = null, offer_expires_at = null where id = v_ptask;
  end loop;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'order_edit', v_order.code || ' ' || p_items::text, v_email);
  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true, 'message', 'Order ' || v_order.code || ' updated');
end;
$$ language plpgsql;

-- 0038's kit_handover, plus the SUPERHERO scans: the code once per child, taken off the desk's KID- stack.
-- Checks: no open order, not ready, bag box, bag count (0038's), the SUPERHERO code and count, the runner's QR.
create or replace function kit_expo_handover(
  p_event_id uuid, p_code text, p_bag_code text, p_bags int, p_hero_code text, p_heroes int,
  p_runner_code text, p_admin text
) returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bag text := upper(trim(coalesce(p_bag_code, '')));
  v_hero text := upper(trim(coalesce(p_hero_code, '')));
  v_runner text := upper(trim(coalesce(p_runner_code, '')));
  v_hint text := 'Scan the barcode on a SUPERHERO BIB once for each child.';
  v_order kit_orders;
  v_box text;
  v_stack text;
  v_bags int;
  v_heroes int;
  v_learned text;
  v_all uuid[];
  v_left int;
  v_hleft int;
  v_res jsonb;
begin
  select o.* into v_order
  from kit_orders o left join kit_pigeonholes h on h.id = o.pigeonhole_id
  where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
    and (o.code = v_code or upper(h.label) = v_code)
  order by o.created_at desc limit 1
  for update of o;
  if not found then
    return jsonb_build_object('ok', false, 'result', 'no-order', 'message', 'No open order for ' || v_code);
  end if;
  if v_order.status <> 'ready' then
    return jsonb_build_object('ok', false, 'result', 'not-ready',
      'message', 'Order ' || v_order.code || ' is not ready yet: '
        || case when exists (select 1 from kit_tasks where order_id = v_order.id and kind = 'special'
                             and status in ('queued', 'accepted'))
                then 'waiting on the special task' else 'still being picked' end);
  end if;

  v_box := 'BAG-' || v_order.station;
  v_stack := 'KID-' || v_order.station;
  select coalesce(sum(value::text::int), 0) into v_bags from jsonb_each(v_order.bags_by_runner);
  select coalesce(sum(value::text::int), 0) into v_heroes from jsonb_each(v_order.heroes_by_runner);
  select coalesce(array_agg(x), '{}') into v_all from kit_order_runners(v_order.id) x;

  if v_bags > 0 and v_bag <> v_box then
    return jsonb_build_object('ok', false, 'result', 'wrong-bag',
      'message', case when v_bag = '' then 'Scan the bag box ' || v_box else 'Wrong bag box: ' || v_bag end,
      'hint', 'Bags for this desk come from ' || v_box || '.');
  end if;
  if coalesce(p_bags, 0) <> v_bags then
    return jsonb_build_object('ok', false, 'result', 'bag-count',
      'message', 'This order needs ' || v_bags || case when v_bags = 1 then ' bag' else ' bags' end
        || ', not ' || coalesce(p_bags, 0),
      'hint', 'Scan ' || v_box || ' once for each bag you hand over.');
  end if;

  -- The SUPERHERO BIBs: the event's common code, scanned once per child.
  if v_heroes > 0 then
    v_learned := kit_hero_code(p_event_id);
    if v_learned is null then
      return jsonb_build_object('ok', false, 'result', 'no-hero-code',
        'message', 'The SUPERHERO BIB code isn''t learned yet: an admin learns it in Stock & desks');
    end if;
    if v_hero = '' then
      return jsonb_build_object('ok', false, 'result', 'wrong-hero', 'message', 'Scan the SUPERHERO BIB',
        'hint', v_hint);
    end if;
    if v_hero <> v_learned then
      return jsonb_build_object('ok', false, 'result', 'wrong-hero', 'message', 'That isn''t the SUPERHERO BIB code',
        'hint', v_hint);
    end if;
  end if;
  if coalesce(p_heroes, 0) <> v_heroes then
    return jsonb_build_object('ok', false, 'result', 'hero-count',
      'message', 'This order needs ' || v_heroes || case when v_heroes = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end
        || ', not ' || coalesce(p_heroes, 0),
      'hint', v_hint);
  end if;

  -- The runner's QR: needed whenever the order hands over anything (a child alone included).
  if (v_bags > 0 or v_heroes > 0
      or exists (select 1 from kit_order_lines where order_id = v_order.id and status <> 'cancelled'))
     and (v_runner = '' or not exists (
       select 1 from registrations r left join registration_groups g on g.id = r.group_id
       where r.id = any (v_all) and (upper(r.registration_code) = v_runner or upper(g.booking_code) = v_runner)
     )) then
    return jsonb_build_object('ok', false, 'result', 'wrong-runner',
      'message', case when v_runner = '' then 'Scan the runner''s QR' else 'Not a runner of ' || v_order.code || ': ' || v_runner end,
      'hint', 'Scan the QR on the runner''s ticket (or their booking).');
  end if;

  -- The bags: one done pack line per bag, taken off the bag box.
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
  select v_order.id, e.key::uuid, 'pack', v_box, 'done', now(), now()
  from jsonb_each(v_order.bags_by_runner) e, generate_series(1, e.value::text::int);
  if v_bags > 0 then
    v_left := kit_stock_adjust(p_event_id, v_box, -v_bags, p_admin);
  end if;

  -- The SUPERHERO BIBs: one done line per child, taken off the KID- stack.
  insert into kit_order_lines (order_id, registration_id, kind, bin_code, status, picked_at, done_at)
  select v_order.id, e.key::uuid, 'superhero', v_stack, 'done', now(), now()
  from jsonb_each(v_order.heroes_by_runner) e, generate_series(1, e.value::text::int);
  if v_heroes > 0 then
    v_hleft := kit_stock_adjust(p_event_id, v_stack, -v_heroes, p_admin);
  end if;

  v_res := kit_fulfil_order(p_event_id, v_order.code, null, p_admin);
  if not coalesce((v_res->>'ok')::boolean, false) then
    raise exception 'kit_expo_handover: fulfil refused %: %', v_order.code, v_res->>'message';
  end if;

  return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Handed over ' || v_order.code,
    'code', v_order.code, 'bags', v_bags, 'bagsLeft', v_left, 'heroes', v_heroes, 'heroesLeft', v_hleft,
    'registrationIds', to_jsonb(v_all));
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Desk stacks (choice E)
-- ---------------------------------------------------------------------------
-- The refill level for a kind: count below this = alert. Defaults when the event has no settings row.
create or replace function kit_stock_threshold(p_event_id uuid, p_kind text)
returns int as $$
  select ceil(
    (case p_kind when 'tshirt' then coalesce(s.tshirt_cap, 40)
                 when 'superhero' then coalesce(s.hero_cap, 20)
                 else coalesce(s.bag_cap, 30) end)
    * coalesce(s.threshold_pct, 30) / 100.0)::int
  from (select 1) one
  left join kit_stock_settings s on s.event_id = p_event_id
$$ language sql stable;

-- KID-<desk> for each desk with a current pigeonhole, when the event has a SUPERHERO category. An empty stack of a
-- desk that is gone is removed (its open alert resolved). Answers the number added.
create or replace function kit_seed_hero_stacks(p_event_id uuid)
returns int as $$
declare
  v_added int := 0;
  v_code text;
begin
  if exists (select 1 from ticket_categories where event_id = p_event_id and bib_fixed_label = 'SUPERHERO') then
    insert into kit_stock (event_id, code, kind, station)
    select distinct p_event_id, 'KID-' || h.station, 'superhero', h.station
    from kit_pigeonholes h
    where h.event_id = p_event_id and h.retired_at is null
    on conflict (event_id, code) do nothing;
    get diagnostics v_added = row_count;
  end if;

  for v_code in
    delete from kit_stock s
    where s.event_id = p_event_id and s.kind = 'superhero' and s.count = 0
      and not exists (select 1 from kit_pigeonholes h
                      where h.event_id = p_event_id and h.retired_at is null and h.station = s.station)
    returning s.code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

  for v_code in select code from kit_stock where event_id = p_event_id and kind = 'superhero' loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;
  return v_added;
end;
$$ language plpgsql;

-- 0044's, plus the KID- stacks (counted in added).
create or replace function kit_seed_stock(p_event_id uuid)
returns jsonb as $$
declare
  v_added int := 0;
  v_n int;
  v_code text;
begin
  insert into kit_stock (event_id, code, kind, size)
  select distinct p_event_id, 'TS-' || upper(r.tshirt_size), 'tshirt', upper(r.tshirt_size)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_tshirt
    and nullif(trim(r.tshirt_size), '') is not null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind, station)
  select distinct p_event_id, 'BAG-' || h.station, 'bag', h.station
  from kit_pigeonholes h
  where h.event_id = p_event_id and h.retired_at is null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind)
  select p_event_id, 'PACK', 'bag'
  where exists (select 1 from registrations r
                where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate')
     or exists (select 1 from kit_boxes b where b.event_id = p_event_id and b.kind = 'group_box')
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  for v_code in
    delete from kit_stock s
    where s.event_id = p_event_id and s.kind = 'bag' and s.count = 0 and s.station is not null
      and not exists (select 1 from kit_pigeonholes h
                      where h.event_id = p_event_id and h.retired_at is null and h.station = s.station)
    returning s.code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

  v_added := v_added + kit_seed_hero_stacks(p_event_id);

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added);
end;
$$ language plpgsql;

-- The full size of a desk's SUPERHERO stack. 0037's kit_stock_save_settings (5 inputs) is unchanged.
create or replace function kit_hero_stack_save(p_event_id uuid, p_cap int, p_admin text)
returns jsonb as $$
declare
  v_code text;
  v_level int;
begin
  if p_cap is null or p_cap not between 1 and 10000 then
    return jsonb_build_object('ok', false, 'message', 'The stack size must be between 1 and 10000');
  end if;

  insert into kit_stock_settings (event_id, hero_cap, updated_by, updated_at)
  values (p_event_id, p_cap, p_admin, now())
  on conflict (event_id) do update
  set hero_cap = excluded.hero_cap, updated_by = excluded.updated_by, updated_at = now();

  for v_code in select code from kit_stock where event_id = p_event_id and kind = 'superhero' loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  v_level := kit_stock_threshold(p_event_id, 'superhero');
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'stock', 'settings: SUPERHERO stack ' || p_cap || ', alert below ' || v_level, p_admin);
  return jsonb_build_object('ok', true, 'message', 'Saved. Alert below ' || v_level
    || case when v_level = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 6. Corporate (choices H, I, L)
-- ---------------------------------------------------------------------------
-- 0047's preview, with children apart: never "no size", no T-shirt, a SUPERHERO BIB count and its task.
create or replace function kit_corp_order_preview(p_event_id uuid, p_group text) returns jsonb as $$
declare
  v_group text := trim(coalesce(p_group, ''));
  v_code text;
  v_runners int;
  v_left_out int;
  v_no_bib int;
  v_no_size int;
  v_bibs int;
  v_pack int;
  v_hero int;
  v_tshirts jsonb;
  v_runs jsonb;
  v_tasks int;
begin
  select count(*) filter (where not g.checked_in), count(*) filter (where g.checked_in)
  into v_runners, v_left_out
  from kit_corp_order_regs(p_event_id, v_group) g;
  if v_runners + v_left_out = 0 then
    return kit_corp_no(v_group || ' has no corporate runners');
  end if;
  select code into v_code from kit_orders where event_id = p_event_id and kind = 'corporate' and kit_group = v_group;
  if v_code is not null then
    return kit_corp_no(v_group || ' already has order ' || v_code);
  end if;

  select
    count(*) filter (where r.kit_bib and g.bib_number is null),
    count(*) filter (where r.kit_tshirt and r.bib_number is distinct from 'SUPERHERO'
                     and nullif(trim(coalesce(g.tshirt_size, '')), '') is null),
    count(*) filter (where (g.items->>'bib')::int = 1 and g.bib_number ~ '^\d{1,9}$'),
    count(*) filter (where coalesce((g.items->>'bags')::int, 0) > 0),
    count(*) filter (where coalesce((g.items->>'superhero')::int, 0) = 1)
  into v_no_bib, v_no_size, v_bibs, v_pack, v_hero
  from kit_corp_order_regs(p_event_id, v_group) g join registrations r on r.id = g.id
  where not g.checked_in;

  select coalesce(jsonb_object_agg(s, n order by kit_size_rank(s)), '{}') into v_tshirts
  from (select upper(k) s, sum(v::text::int) n
        from kit_corp_order_regs(p_event_id, v_group) g, jsonb_each(g.items->'tshirt') t(k, v)
        where not g.checked_in group by upper(k)) x;

  select coalesce(jsonb_agg(jsonb_build_object('from', lo, 'to', hi, 'count', n) order by lo), '[]') into v_runs
  from (select min(b) lo, max(b) hi, count(*) n
        from (select b, b - row_number() over (order by b) grp
              from (select g.bib_number::int b from kit_corp_order_regs(p_event_id, v_group) g
                    where not g.checked_in and (g.items->>'bib')::int = 1 and g.bib_number ~ '^\d{1,9}$') s) t
        group by grp) runs;

  v_tasks := (case when v_bibs > 0 then 1 else 0 end)
           + (case when v_tshirts <> '{}' then 1 else 0 end)
           + (case when v_hero > 0 then 1 else 0 end)
           + (case when v_pack > 0 then 4 else 0 end);

  return jsonb_build_object('ok', true, 'company', v_group, 'runners', v_runners, 'leftOut', v_left_out,
    'noBib', v_no_bib, 'noSize', v_no_size, 'bibs', v_bibs, 'bibRuns', v_runs, 'tshirts', v_tshirts,
    'pack', v_pack, 'superhero', v_hero, 'tasks', v_tasks,
    'canCreate', v_no_bib = 0 and v_no_size = 0 and v_tasks > 0);
end;
$$ language plpgsql stable;

-- 0047's create, plus the superhero need; tasks in choice H's order.
create or replace function kit_corp_order_create(p_event_id uuid, p_group text, p_admin text) returns jsonb as $$
declare
  v_group text := trim(coalesce(p_group, ''));
  v_p jsonb;
  v_order uuid;
  v_code text;
  v_n int;
  v_tasks int;
begin
  perform pg_advisory_xact_lock(hashtext('kit_corp_order:' || p_event_id::text || ':' || v_group));
  v_p := kit_corp_order_preview(p_event_id, v_group);
  if not (v_p->>'ok')::boolean then return v_p; end if;
  v_n := (v_p->>'noBib')::int;
  if v_n > 0 then
    return kit_corp_no(v_n || case when v_n = 1 then ' runner of ' || v_group || ' has'
                                   else ' runners of ' || v_group || ' have' end || ' no BIB number yet: fix them first');
  end if;
  v_n := (v_p->>'noSize')::int;
  if v_n > 0 then
    return kit_corp_no(v_n || case when v_n = 1 then ' runner of ' || v_group || ' has'
                                   else ' runners of ' || v_group || ' have' end || ' no T-shirt size yet: fix them first');
  end if;
  v_tasks := (v_p->>'tasks')::int;
  if v_tasks = 0 then return kit_corp_no('Nothing to pack for ' || v_group); end if;

  v_code := 'O-' || lpad(nextval('kit_order_seq')::text, 4, '0');
  insert into kit_orders (event_id, code, station, status, kind, kit_group, created_by)
  values (p_event_id, v_code, 'CORP', 'picking', 'corporate', v_group, p_admin)
  returning id into v_order;

  insert into kit_order_runners (order_id, registration_id)
  select v_order, g.id from kit_corp_order_regs(p_event_id, v_group) g where not g.checked_in;

  if (v_p->>'bibs')::int > 0 then
    insert into kit_order_needs (order_id, item, qty, created_by) values (v_order, 'bib', (v_p->>'bibs')::int, p_admin);
  end if;
  insert into kit_order_needs (order_id, item, size, qty, created_by)
  select v_order, 'tshirt', key, value::text::int, p_admin from jsonb_each(v_p->'tshirts');
  if (v_p->>'superhero')::int > 0 then
    insert into kit_order_needs (order_id, item, qty, created_by)
    values (v_order, 'superhero', (v_p->>'superhero')::int, p_admin);
  end if;
  if (v_p->>'pack')::int > 0 then
    insert into kit_order_needs (order_id, item, qty, created_by)
    select v_order, i, (v_p->>'pack')::int, p_admin from unnest(array['bag', 'bottle', 'napkin', 'clip']) i;
  end if;

  insert into kit_tasks (order_id, kind)
  select v_order, item from (select distinct item from kit_order_needs where order_id = v_order) n
  order by array_position(array['tshirt', 'bib', 'superhero', 'bottle', 'bag', 'napkin', 'clip'], item);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'corp-order', v_code || ' for ' || v_group || ': ' || (v_p->>'runners') || ' runners', p_admin);
  perform kit_dispatch(p_event_id);

  return jsonb_build_object('ok', true, 'orderId', v_order, 'code', v_code, 'message',
    v_code || ' created for ' || v_group || ': ' || v_tasks || case when v_tasks = 1 then ' task' else ' tasks' end);
end;
$$ language plpgsql;

-- 0047's dispatch; a corporate superhero task goes to a picker who has bib (choice I).
create or replace function kit_dispatch(p_event_id uuid)
returns int as $$
declare
  t record;
  v_picker uuid;
  v_offers int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('kit_dispatch:' || p_event_id::text)) then
    return 0;
  end if;

  with expired as (
    update kit_tasks k
    set status = 'queued',
        declined_by = k.declined_by || k.picker_id,
        declined_at = now(),
        picker_id = null, offered_at = null, offer_expires_at = null
    from kit_orders o
    where o.id = k.order_id and o.event_id = p_event_id
      and k.status = 'offered' and k.offer_expires_at < now()
    returning k.declined_by as declined
  )
  update kit_pickers p
  set current_task_id = null, free_since = now(), active = false
  from expired e
  where p.id = e.declined[array_upper(e.declined, 1)];

  -- Corporate: only a picker who has the item (a SUPERHERO BIB: bib).
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'corporate'
    order by k.queued_at, k.id
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and (case when t.kind = 'superhero' then 'bib' else t.kind end) = any (p.specialties)
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(),
          offer_expires_at = now() + interval '60 seconds'
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  -- Expo: as 0038.
  for t in
    select k.id, k.kind, k.queued_at, k.declined_by, k.declined_at
    from kit_tasks k join kit_orders o on o.id = k.order_id
    where o.event_id = p_event_id and k.status = 'queued' and o.status = 'picking' and o.kind = 'expo'
      and k.kind <> 'special'
    order by k.queued_at
    for update of k skip locked
  loop
    select p.id into v_picker
    from kit_pickers p
    where p.event_id = p_event_id and p.active and p.current_task_id is null
      and (t.kind = any (p.specialties) or t.queued_at < now() - interval '90 seconds')
      and (not (p.id = any (t.declined_by)) or t.declined_at is null
           or t.declined_at <= now() - interval '60 seconds')
    order by (p.id = any (t.declined_by)), (t.kind = any (p.specialties)) desc, p.free_since
    limit 1
    for update skip locked;

    if v_picker is not null then
      update kit_tasks
      set status = 'offered', picker_id = v_picker, offered_at = now(),
          offer_expires_at = now() + interval '60 seconds'
      where id = t.id;
      update kit_pickers set current_task_id = t.id where id = v_picker;
      v_offers := v_offers + 1;
    end if;
  end loop;

  return v_offers;
end;
$$ language plpgsql;

-- The items of the order's tasks still open, by name, in choice H's order (null = none).
create or replace function kit_corp_to_come(p_order uuid) returns text as $$
  select string_agg(kit_inv_item_name(kind), ', '
                    order by array_position(array['tshirt', 'bib', 'superhero', 'bottle', 'bag', 'napkin', 'clip'], kind))
  from (select distinct kind from kit_tasks where order_id = p_order and status not in ('done', 'cancelled')) k
$$ language sql stable;

-- 0048's, plus superhero (typed "superhero" or "SUPERHERO BIB", any case).
create or replace function kit_corp_short_report(
  p_order uuid, p_item text, p_size text, p_qty int, p_note text, p_source text, p_actor text
) returns jsonb as $$
declare
  v_order kit_orders;
  v_item text := lower(replace(trim(coalesce(p_item, '')), '-', ''));
  v_size text;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 200), '');
  v_reached int;
  v_what text;
  v_id uuid;
begin
  select * into v_order from kit_orders where id = p_order and kind = 'corporate' for update;
  if not found then return kit_corp_no('Order not found'); end if;
  if regexp_replace(v_item, '\s+', ' ', 'g') = 'superhero bib' then v_item := 'superhero'; end if;
  if v_item = 'bib' then return kit_corp_no('A missing BIB is sorted at the exceptions desk at the expo'); end if;
  if v_item not in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero') then return kit_corp_no('Unknown item'); end if;
  if v_item = 'tshirt' then
    v_size := upper(trim(coalesce(p_size, '')));
    if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then return kit_corp_no('Pick the T-shirt size'); end if;
  end if;
  if p_qty is null or p_qty < 1 then return kit_corp_no('Type how many are missing'); end if;
  if coalesce(p_source, '') not in ('desk', 'admin') then return kit_corp_no('Unknown source'); end if;

  v_reached := kit_corp_reached(v_order.id, v_item, v_size);
  if v_reached = 0 then
    return kit_corp_no('No ' || kit_inv_item_name(v_item) || coalesce(' ' || v_size, '') || ' has reached the desk yet');
  end if;
  if p_qty > v_reached then
    return kit_corp_no('Only ' || kit_corp_what(v_item, v_size, v_reached)
      || case when v_reached = 1 then ' has' else ' have' end || ' reached the desk');
  end if;

  insert into kit_order_shorts (order_id, item, size, qty, note, source, reported_by)
  values (v_order.id, v_item, v_size, p_qty, v_note, p_source, p_actor)
  returning id into v_id;

  v_what := kit_corp_what(v_item, v_size, p_qty);
  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'short',
    v_order.code || ' ' || v_order.kit_group || ': ' || v_what || ' (' || p_source || ')'
      || coalesce(' · ' || v_note, ''),
    p_actor);

  return jsonb_build_object('ok', true, 'shortId', v_id,
    'message', 'Short recorded: ' || v_what || ' for ' || v_order.kit_group);
end;
$$ language plpgsql;

-- 0047's 7-input stock box create, plus superhero (never For expo). The 6-input wrapper is unchanged.
create or replace function kit_stock_box_create(
  p_event_id uuid, p_item text, p_size text, p_lot int, p_count int, p_for_expo boolean, p_admin text
) returns jsonb as $$
declare
  v_item text := lower(trim(coalesce(p_item, '')));
  v_size text;
  v_n bigint;
  v_code text;
  v_codes text[] := '{}';
  v_what text;
  v_expo boolean := coalesce(p_for_expo, false);
begin
  if v_item = 'bib' then
    return jsonb_build_object('ok', false, 'message', 'BIBs stay in their folders: no stock boxes');
  end if;
  if v_item = 'kit' then
    return jsonb_build_object('ok', false, 'message', 'Kit boxes are made with Make kits');
  end if;
  if v_item not in ('tshirt', 'bag', 'bottle', 'napkin', 'clip', 'superhero') then
    return jsonb_build_object('ok', false, 'message', 'Unknown item');
  end if;
  if v_item = 'tshirt' then
    v_size := upper(trim(coalesce(p_size, '')));
    if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
      return jsonb_build_object('ok', false, 'message', 'Pick the T-shirt size');
    end if;
  end if;
  if v_expo and v_item <> 'tshirt' then
    return jsonb_build_object('ok', false, 'message', 'Only T-shirt boxes are set aside for the expo');
  end if;
  if p_lot is null or p_lot not between 1 and 10000 then
    return jsonb_build_object('ok', false, 'message', 'A box holds 1 to 10000');
  end if;
  if p_count is null or p_count not between 1 and 200 then
    return jsonb_build_object('ok', false, 'message', 'Make 1 to 200 boxes at a time');
  end if;

  v_what := p_lot || ' × ' || kit_inv_item_name(v_item) || coalesce(' ' || v_size, '');
  for i in 1 .. p_count loop
    v_n := nextval('kit_stock_box_seq');
    v_code := 'SB-' || lpad(v_n::text, greatest(6, length(v_n::text)), '0');
    insert into kit_stock_boxes (event_id, code, item, size, qty_in, qty_left, created_by, for_expo)
    values (p_event_id, v_code, v_item, v_size, p_lot, p_lot, p_admin, v_expo);
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_code, 'stock-create', v_what || case when v_expo then ' · for expo' else '' end, p_admin);
    v_codes := v_codes || v_code;
  end loop;

  return jsonb_build_object('ok', true, 'codes', to_jsonb(v_codes), 'message',
    p_count || case when p_count = 1 then ' box of ' else ' boxes of ' end || v_what || ' made'
    || case when v_expo then ' for the expo' else '' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Open expo orders and the desks already set up
-- ---------------------------------------------------------------------------
-- Open expo orders: a child with BIB ticked gets 1 (choice F). A re-run skips orders already filled.
update kit_orders o
set heroes_by_runner = coalesce((
  select jsonb_object_agg(k, case when r.kit_bib and r.bib_number = 'SUPERHERO' then 1 else 0 end)
  from jsonb_object_keys(o.bags_by_runner) k join registrations r on r.id = k::uuid
), '{}'::jsonb)
where o.kind = 'expo' and o.status in ('picking', 'ready') and o.heroes_by_runner = '{}'::jsonb;

-- KID- stacks for desks already set up (choice E), with their alerts.
do $$
declare
  e uuid;
begin
  for e in select id from events loop
    perform kit_seed_hero_stacks(e);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 8. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_inv_item_name(text)',
    'kit_inv_item_save(uuid, text, int[], boolean, numeric, numeric, text)',
    'kit_hero_code(uuid)',
    'kit_hero_code_learn(uuid, text, text)',
    'kit_tshirt_code_learn(uuid, text, text, text)',
    'kit_default_items(uuid)',
    'kit_check_items(uuid, jsonb)',
    'kit_items_count(jsonb)',
    'kit_build_lines(uuid, uuid, text, jsonb)',
    'kit_order_edit(uuid, jsonb, text, boolean)',
    'kit_expo_handover(uuid, text, text, int, text, int, text, text)',
    'kit_stock_threshold(uuid, text)',
    'kit_seed_hero_stacks(uuid)',
    'kit_seed_stock(uuid)',
    'kit_hero_stack_save(uuid, int, text)',
    'kit_corp_order_preview(uuid, text)',
    'kit_corp_order_create(uuid, text, text)',
    'kit_dispatch(uuid)',
    'kit_corp_to_come(uuid)',
    'kit_corp_short_report(uuid, text, text, int, text, text, text)',
    'kit_stock_box_create(uuid, text, text, int, int, boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
