-- Corporate BIB range scan (see docs/bib-range-scan-design.md, agreed 3 Dec 2026).
--
-- A group box with 11 or more BIBs that all form ONE unbroken run (every number from the first to the last is
-- a BIB in this box) is packed by scanning the first and the last BIB: scanning one end when the other end is
-- already in adds the whole run. Every other box is packed one BIB at a time, as before. The app decides; the
-- packer has no switch. T-shirt (TS-x) and PACK scans, expo orders and kit_task_scan do not change.
--
--   kit_box_bib_runs(box)  new: a box's BIB runs and whether the box is in range mode (the one rule)
--   kit_scan               replaced (0025): same signature, same refusals; the BIB branch can fill a run
--   kit_generate_boxes     replaced (0030): fills boxes in true number order instead of text order
--
-- No tables, no data changes. Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Runs of a box
-- ---------------------------------------------------------------------------
-- One row per run. Runs are worked out from the runners' current bib_number over all the box's BIB items,
-- scanned or not, so they don't change while the box is packed. Only digits-only BIBs without a leading zero
-- (at most 9 digits) can join a run; any other BIB, or a BIB item whose runner has no BIB number any more, is
-- a run of 1 by itself. range_mode is true only on the single run of a box that holds 11 or more BIBs.
create or replace function kit_box_bib_runs(p_box uuid)
returns table (first_bib text, last_bib text, bib_count int, scanned_count int, range_mode boolean) as $$
  with b as (
    select i.id, i.scanned_at, r.bib_number,
           case when r.bib_number ~ '^[1-9][0-9]{0,8}$' then r.bib_number::bigint end as n
    from kit_items i join registrations r on r.id = i.registration_id
    where i.box_id = p_box and i.kind = 'bib'
  ),
  keyed as (
    select scanned_at, bib_number, n,
           case when n is not null
                then 'n' || (n - row_number() over (partition by n is null order by n))::text
                else 'i' || id::text end as run_key
    from b
  ),
  runs as (
    select case when min(n) is not null then min(n)::text else min(bib_number) end as first_bib,
           case when max(n) is not null then max(n)::text else max(bib_number) end as last_bib,
           count(*)::int as bib_count,
           count(scanned_at)::int as scanned_count,
           min(n) as sort_n
    from keyed
    group by run_key
  )
  select first_bib, last_bib, bib_count, scanned_count,
         (count(*) over () = 1 and bib_count > 10) as range_mode
  from runs
  order by sort_n nulls last, first_bib nulls last;
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 2. Scan an item into a box (0025, with the range fill in the BIB branch)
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
  elsif v_code = 'PACK' then
    v_what := 'accessory pack';
    select id into v_item from kit_items
    where box_id = v_box.id and kind = 'pack' and scanned_at is null limit 1;
    if v_item is null then
      insert into kit_log (event_id, box_code, action, ok, detail, actor)
      values (v_box.event_id, v_box.code, 'scan', false, 'unexpected PACK', p_admin);
      return jsonb_build_object('ok', false, 'message', 'Not needed: all accessory packs for this box are already in');
    end if;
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
    'added', v_added, 'nextBib', v_next);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Generate group boxes (0030), filled in true number order
-- ---------------------------------------------------------------------------
-- bib_number is text, so 0030's "order by bib_number" put a hand-typed 9999 after 21057. Now: pool-style
-- numbers by value, then other labels, then SUPERHERO and other text, then runners with no BIB.
create or replace function kit_generate_boxes(p_event_id uuid, p_box_size int default 20)
returns jsonb as $$
declare
  r record;
  v_group text;
  v_box uuid;
  v_box_no int;
  v_in_box int;
  v_gboxes int := 0;
begin
  for v_group in
    select distinct reg.kit_group
    from registrations reg
    where reg.event_id = p_event_id and reg.payment_status = 'paid'
      and reg.kit_channel = 'corporate' and reg.kit_group is not null
      and not exists (select 1 from kit_items i where i.registration_id = reg.id)
    order by 1
  loop
    select coalesce(max(box_no), 0) into v_box_no
    from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = v_group;
    v_in_box := p_box_size;  -- forces a new box on the first runner

    for r in
      select reg.id, reg.bib_number, reg.tshirt_size
      from registrations reg
      where reg.event_id = p_event_id and reg.payment_status = 'paid'
        and reg.kit_channel = 'corporate' and reg.kit_group = v_group
        and not exists (select 1 from kit_items i where i.registration_id = reg.id)
      order by (reg.bib_number ~ '^[1-9][0-9]{0,8}$') desc nulls last,
               case when reg.bib_number ~ '^[1-9][0-9]{0,8}$' then reg.bib_number::bigint end,
               reg.bib_number nulls last, reg.created_at
    loop
      if v_in_box >= p_box_size then
        v_box_no := v_box_no + 1;
        insert into kit_boxes (event_id, code, kind, kit_group, box_no)
        values (p_event_id, 'KB-' || lpad(nextval('kit_box_code_seq')::text, 6, '0'), 'group_box', v_group, v_box_no)
        returning id into v_box;
        v_in_box := 0;
        v_gboxes := v_gboxes + 1;
      end if;
      perform kit_add_items(v_box, r.id, r.bib_number, r.tshirt_size);
      v_in_box := v_in_box + 1;
    end loop;
  end loop;

  insert into kit_log (event_id, action, detail)
  values (p_event_id, 'generate', v_gboxes || ' group boxes');

  return jsonb_build_object('bags', 0, 'groupBoxes', v_gboxes);
end;
$$ language plpgsql;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_box_bib_runs(uuid)',
    'kit_scan(text, text, text)',
    'kit_generate_boxes(uuid, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
