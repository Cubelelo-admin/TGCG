-- Corporate packing counts the stock boxes down, and the PACK label is back (docs/corporate-packing-stock-design.md,
-- agreed 3 Dec 2026: same T-shirt size boxes as the expo; PACK is a counted bag box).
--
--   kit_scan        replaced (0040): an accepted T-shirt or pack item takes 1 off TS-<size> or PACK through
--                   kit_stock_adjust (0037), exactly like an expo pick: never below 0, refill alert below the level,
--                   a box that was never seeded is left alone. The count never refuses a scan. The message adds what
--                   is left; the return adds stockCode, stockLeft, stockLow.
--   kit_seed_stock  replaced (0037): TS boxes for the sizes of every paid runner who gets a T-shirt (expo or
--                   corporate); a PACK bag box (no desk) when the event has paid corporate runners or group boxes;
--                   the tidy-up of empty bag boxes of gone desks skips PACK.
--   kit_swap_size   replaced (0030): refused once the runner's T-shirt is packed in a box.
--   seeding         kit_seed_stock runs once for every event that already has stock boxes (desks set up).
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Pick & pack scan
-- ---------------------------------------------------------------------------
create or replace function kit_scan(p_box_code text, p_code text, p_admin text)
returns jsonb as $$
declare
  v_box kit_boxes;
  v_code text := upper(trim(p_code));
  v_item uuid;
  v_total int;
  v_done int;
  v_status text;
  v_shelf text;
  v_other text;
  v_what text;
  v_message text;
  v_added int := 1;
  v_next text;
  v_run record;
  v_other_end text;
  v_filled int;
  v_stock text;
  v_left int;
  v_low boolean := false;
begin
  select * into v_box from kit_boxes where code = upper(trim(p_box_code)) for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown box label');
  end if;
  if v_box.status <> 'open' then
    return jsonb_build_object('ok', false, 'message', 'This box is already ' || replace(v_box.status, '_', ' '));
  end if;

  if v_code like 'TS-%' then
    v_what := 'T-shirt ' || substr(v_code, 4);
    select id into v_item from kit_items
    where box_id = v_box.id and kind = 'tshirt' and size = substr(v_code, 4) and scanned_at is null
    limit 1;
    if v_item is null then
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'unexpected ' || v_code, p_admin);
      return jsonb_build_object('ok', false, 'message', 'Not needed: this box has no unscanned ' || v_what);
    end if;
    v_stock := v_code;
  elsif v_code = 'PACK' then
    v_what := 'accessory pack';
    select id into v_item from kit_items
    where box_id = v_box.id and kind = 'pack' and scanned_at is null limit 1;
    if v_item is null then
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'unexpected PACK', p_admin);
      return jsonb_build_object('ok', false, 'message', 'Not needed: all accessory packs for this box are already in');
    end if;
    v_stock := 'PACK';
  else
    v_what := 'BIB ' || v_code;
    select i.id into v_item
    from kit_items i join registrations r on r.id = i.registration_id
    where i.box_id = v_box.id and i.kind = 'bib' and upper(r.bib_number) = v_code and i.scanned_at is null
    limit 1;
    if v_item is null then
      -- Say why: already in, belongs to another box, or unknown.
      if exists (
        select 1 from kit_items i join registrations r on r.id = i.registration_id
        where i.box_id = v_box.id and i.kind = 'bib' and upper(r.bib_number) = v_code
      ) then
        return jsonb_build_object('ok', false, 'message', 'BIB ' || v_code || ' is already scanned into this box');
      end if;
      select b.code into v_other
      from kit_items i join registrations r on r.id = i.registration_id join kit_boxes b on b.id = i.box_id
      where i.kind = 'bib' and upper(r.bib_number) = v_code and r.event_id = v_box.event_id limit 1;
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'wrong BIB ' || v_code, p_admin);
      return jsonb_build_object('ok', false, 'message',
        case when v_other is not null
          then 'WRONG BOX: BIB ' || v_code || ' belongs in ' || v_other
          else 'Unknown BIB ' || v_code end);
    end if;
  end if;

  update kit_items set scanned_at = now(), scanned_by = p_admin where id = v_item;
  v_message := 'Added ' || v_what;

  -- 0044: the T-shirt or the bag leaves its stock box, like an expo pick. Never refuses the scan.
  if v_stock is not null then
    v_left := kit_stock_adjust(v_box.event_id, v_stock, -1, p_admin);
    if v_left is not null then
      v_low := v_left < kit_stock_threshold(v_box.event_id, case when v_stock = 'PACK' then 'bag' else 'tshirt' end);
      v_message := v_message || ' · ' || v_stock || ': ' || v_left || ' left'
        || case when v_low then ', low: refill alert sent' else '' end;
    end if;
  end if;

  -- Range mode: this BIB is one end of the box's run.
  if v_what like 'BIB %' then
    select * into v_run from kit_box_bib_runs(v_box.id) x
    where x.range_mode and v_code in (x.first_bib, x.last_bib);
    if found then
      v_other_end := case when v_code = v_run.first_bib then v_run.last_bib else v_run.first_bib end;
      if exists (
        select 1 from kit_items i join registrations r on r.id = i.registration_id
        where i.box_id = v_box.id and i.kind = 'bib' and r.bib_number = v_other_end and i.scanned_at is not null
      ) then
        update kit_items i set scanned_at = now(), scanned_by = p_admin
        from registrations r
        where r.id = i.registration_id and i.box_id = v_box.id and i.kind = 'bib' and i.scanned_at is null
          and (case when r.bib_number ~ '^[1-9][0-9]{0,8}$' then r.bib_number::bigint end)
              between v_run.first_bib::bigint and v_run.last_bib::bigint;
        get diagnostics v_filled = row_count;
        v_added := 1 + v_filled;
        v_message := 'Added ' || v_run.first_bib || '–' || v_run.last_bib
          || ': all ' || v_run.bib_count || ' BIBs are in';
        insert into kit_log (event_id, box_code, action, detail, actor)
        values (v_box.event_id, v_box.code, 'scan_range',
          v_run.first_bib || '–' || v_run.last_bib || ': ' || v_added || ' added, '
            || (v_run.scanned_count - 1) || ' already in', p_admin);
      else
        v_next := v_other_end;
        v_message := 'Added BIB ' || v_code || '. Now scan ' || v_other_end || ' to add '
          || v_run.first_bib || '–' || v_run.last_bib || ' (' || v_run.bib_count || ' BIBs)';
      end if;
    end if;
  end if;

  select count(*), count(scanned_at) into v_total, v_done from kit_items where box_id = v_box.id;
  v_status := 'open';
  if v_done = v_total then
    v_status := 'ready';
    if v_box.kind = 'expo_bag' then
      v_shelf := kit_shelf_address(v_box.registration_id);
    end if;
    update kit_boxes set status = 'ready', ready_at = now(), shelf_address = v_shelf where id = v_box.id;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (v_box.event_id, v_box.code, 'ready', v_total || ' items', p_admin);
  end if;

  return jsonb_build_object('ok', true, 'message', v_message,
    'scanned', v_done, 'total', v_total, 'status', v_status, 'shelf', v_shelf,
    'added', v_added, 'nextBib', v_next,
    'stockCode', v_stock, 'stockLeft', v_left, 'stockLow', v_low);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 2. Stock boxes: corporate sizes and PACK
-- ---------------------------------------------------------------------------
-- Adds the boxes this event needs and doesn't have yet (all start at 0, so their alerts fire):
-- TS-<size> for every T-shirt size a paid runner who gets a T-shirt has (expo or corporate), BAG-<desk> for every
-- desk with a current pigeonhole, and PACK (corporate group-box bags, no desk) when the event has paid corporate
-- runners or group boxes. A bag box of a desk that is gone is removed when it is empty; PACK is never removed.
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

  for v_code in select code from kit_stock where event_id = p_event_id loop
    perform kit_stock_check(p_event_id, v_code);
  end loop;

  return jsonb_build_object('ok', true, 'added', v_added);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Size swap: not once the shirt is packed
-- ---------------------------------------------------------------------------
create or replace function kit_swap_size(p_reg_id uuid, p_size text, p_reason text, p_admin text)
returns jsonb as $$
declare
  v_old text;
  v_event uuid;
  v_name text;
  v_size text := upper(trim(p_size));
  v_line kit_order_lines;
  v_packed text;
begin
  if v_size not in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL') then
    return jsonb_build_object('ok', false, 'message', 'Invalid size');
  end if;

  select tshirt_size, event_id, full_name into v_old, v_event, v_name
  from registrations where id = p_reg_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Runner not found');
  end if;
  if v_old is null then
    return jsonb_build_object('ok', false, 'message', 'This runner has no T-shirt (child runner)');
  end if;
  if v_old = v_size then
    return jsonb_build_object('ok', false, 'message', 'Already size ' || v_size);
  end if;

  -- 0044: the shirt is in a box already (Pick & pack counted it out of its size box).
  select b.code into v_packed
  from kit_items i join kit_boxes b on b.id = i.box_id
  where i.registration_id = p_reg_id and i.kind = 'tshirt' and i.scanned_at is not null
  limit 1;
  if v_packed is not null then
    return jsonb_build_object('ok', false, 'message',
      'The T-shirt is already packed in box ' || v_packed || ': the size can''t change now');
  end if;

  select * into v_line from kit_order_lines
  where registration_id = p_reg_id and kind = 'tshirt' and status <> 'cancelled' for update;
  if found then
    if v_line.status = 'done' or v_line.picked_at is not null or v_line.opened_at is not null then
      return jsonb_build_object('ok', false, 'message',
        'The T-shirt is already being picked or packed: cancel the order and create it again');
    end if;
    update kit_order_lines set size = v_size, bin_code = 'TS-' || v_size where id = v_line.id;
  end if;

  update registrations set tshirt_size = v_size where id = p_reg_id;
  update kit_items set size = v_size where registration_id = p_reg_id and kind = 'tshirt';

  insert into kit_log (event_id, action, detail, actor)
  values (v_event, 'exception', 'size swap ' || v_name || ': ' || v_old || ' -> ' || v_size
    || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''), p_admin);

  return jsonb_build_object('ok', true, 'message', 'Size changed ' || v_old || ' → ' || v_size);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Seed the events whose desks are already set up
-- ---------------------------------------------------------------------------
do $$
declare
  e uuid;
begin
  for e in select distinct event_id from kit_stock loop
    perform kit_seed_stock(e);
  end loop;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_scan(text, text, text)',
    'kit_seed_stock(uuid)',
    'kit_swap_size(uuid, text, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
