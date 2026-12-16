-- 0070 Kit prep (16 Dec 2026). The kit parts for making kits go to the kit-making table:
--
--   a Retail box of a kit part (bag, bottle, napkin, clip)   KIT-PREP   (new fixed location; kits are made from it)
--   a Corporate box of a kit part                            BAG, BOTTLE, NAPKIN, CLIP   (as 0069)
--   T-shirt, kit and BIB boxes                               as 0069 (TSHIRT-<size>, KIT, BIB)
--
-- Inbound already marks boxes Retail until the kits' need is covered (0050: expo runners' kits + the spare), Corporate
-- after: so the Retail part boxes go to KIT-PREP and the balance to the parts' own locations. Make kits takes from
-- Retail boxes (0050), now all at KIT-PREP.
--
--   kit_box_location     a box's location by name, from its item, size and Retail flag; null = no rule.
--   kit_location_fixed   0069's, with KIT-PREP: it can't be renamed.
--   kit_stock_place      0069's, sending a stock box to kit_box_location (put away and move alike).
--
-- A box switched between Retail and Corporate after put away (kit_stock_box_retail, unchanged) is now at the wrong
-- location: the app lists it on Put away as one to move, and the same two scans move it. The app's copy of
-- kit_box_location is itemHome in src/lib/codes.ts: change both together. Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. The KIT-PREP location
-- ---------------------------------------------------------------------------
insert into kit_locations (event_id, code, name, created_by)
select e.id, 'KIT-PREP', 'KIT-PREP', '0070' from events e
where e.slug = 'tgcg-2026'
  and not exists (select 1 from kit_locations l where l.event_id = e.id and l.code = 'KIT-PREP');

-- ---------------------------------------------------------------------------
-- 2. Homes
-- ---------------------------------------------------------------------------
create or replace function kit_box_location(p_item text, p_size text, p_retail boolean) returns text as $$
  select case
    when coalesce(p_retail, false) and lower(coalesce(p_item, '')) in ('bag', 'bottle', 'napkin', 'clip') then 'KIT-PREP'
    else kit_item_location(p_item, p_size)
  end
$$ language sql immutable;

create or replace function kit_location_fixed(p_code text) returns boolean as $$
  select upper(trim(coalesce(p_code, ''))) in ('TSHIRT-XS', 'TSHIRT-S', 'TSHIRT-M', 'TSHIRT-L', 'TSHIRT-XL', 'TSHIRT-XXL',
    'TSHIRT-XXXL', 'BAG', 'BOTTLE', 'NAPKIN', 'CLIP', 'KIT', 'BIB', 'KIT-PREP')
$$ language sql immutable;

-- ---------------------------------------------------------------------------
-- 3. Put away
-- ---------------------------------------------------------------------------
-- 0069's kit_stock_place: a Retail kit-part box goes to KIT-PREP (0070). (from 0069_item_locations.sql)
create or replace function kit_stock_place(p_event_id uuid, p_box text, p_location text, p_actor text)
returns jsonb as $$
declare
  v_box text := upper(trim(coalesce(p_box, '')));
  v_to text := upper(trim(coalesce(p_location, '')));
  v_kind text := kit_code_kind(v_box);
  v_l kit_locations%rowtype;
  v_b kit_stock_boxes%rowtype;
  v_old uuid;
  v_old_box text;
  v_old_name text;
  v_what text;
  v_res jsonb;
  v_home text;
begin
  if v_kind is null or v_kind not in ('stock_box', 'bib_file', 'bib_box') then
    return jsonb_build_object('ok', false, 'message', 'Scan a stock box, BIB file or BIB box label first');
  end if;

  -- A BIB file goes into a BIB box.
  if v_kind = 'bib_file' then
    if kit_code_kind(v_to) is distinct from 'bib_box' then
      return jsonb_build_object('ok', false, 'message', v_box || ' goes into a BIB box: scan its BIB-… label');
    end if;
    -- The folder size can't change under a put away (kit_bib_folder_size_save locks this row for update).
    perform 1 from kit_stock_settings where event_id = p_event_id for share;
    if not kit_bib_file_ok(p_event_id, v_box) then
      return jsonb_build_object('ok', false, 'message',
        v_box || ' isn''t a BIB file of this event: files are ' || kit_file_range(p_event_id));
    end if;
    if not exists (select 1 from kit_bib_file_fills f where f.event_id = p_event_id and f.code = v_box) then
      return jsonb_build_object('ok', false, 'message', 'Fill ' || v_box || ' first: scan its first and last BIB');
    end if;
    select bib_box into v_old_box from kit_bib_folders where event_id = p_event_id and code = v_box for update;
    -- 0069: a file kept in a BIB box goes back into that box only: the box scan after Fill a file confirms it.
    if v_old_box is not null and v_old_box <> v_to then
      return jsonb_build_object('ok', false, 'home', v_old_box, 'message',
        v_box || ' belongs in ' || v_old_box || ', not ' || v_to || ': put it back in ' || v_old_box);
    end if;
    insert into kit_bib_boxes (event_id, code) values (p_event_id, v_to) on conflict (event_id, code) do nothing;
    v_res := jsonb_build_object('code', v_box, 'box', v_to,
      'location', (select l.code from kit_bib_boxes b join kit_locations l on l.id = b.location_id
                   where b.event_id = p_event_id and b.code = v_to));
    if v_old_box = v_to then
      return v_res || jsonb_build_object('ok', true, 'result', 'same', 'message', v_box || ' is already in ' || v_to);
    end if;
    insert into kit_bib_folders (event_id, code, location_id, bib_box, put_away_by, put_away_at)
    values (p_event_id, v_box, null, v_to, p_actor, now())
    on conflict (event_id, code) do update set bib_box = excluded.bib_box, location_id = null;
    if v_old_box is null then
      insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_box, 'put-away', v_to, p_actor);
      return v_res || jsonb_build_object('ok', true, 'result', 'put_away', 'message', v_box || ' put into ' || v_to);
    end if;
    insert into kit_log (event_id, box_code, action, detail, actor)
    values (p_event_id, v_box, 'move', v_old_box || ' → ' || v_to, p_actor);
    return v_res || jsonb_build_object('ok', true, 'result', 'moved',
      'message', v_box || ' moved from ' || v_old_box || ' to ' || v_to);
  end if;

  -- A stock box or a BIB box goes to a location.
  if kit_code_kind(v_to) is not null then
    return jsonb_build_object('ok', false, 'message',
      v_box || ' goes to a location: scan a location label (TSHIRT, BIB…), not ' || kit_code_word(kit_code_kind(v_to)));
  end if;
  select * into v_l from kit_locations where event_id = p_event_id and code = v_to;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Unknown location ' || v_to);
  end if;

  if v_kind = 'stock_box' then
    select * into v_b from kit_stock_boxes where event_id = p_event_id and code = v_box for update;
    if not found then
      return jsonb_build_object('ok', false, 'message', 'Unknown stock box ' || v_box);
    end if;
    if v_b.status = 'whole' then
      return jsonb_build_object('ok', false, 'message', v_box || ' went out whole in an order: it isn''t stock any more');
    end if;
    if v_b.status = 'empty' then
      return jsonb_build_object('ok', false, 'message', v_box || ' is empty: it can''t be put away');
    end if;
    -- 0069: a stock box goes to its item's own location (TSHIRT-M, BAG…), nowhere else. 0070: a Retail box of a kit
    -- part (bag, bottle, napkin, clip) goes to KIT-PREP, where kits are made.
    v_home := kit_box_location(v_b.item, v_b.size, v_b.for_expo);
    if v_home is not null and v_l.code <> v_home then
      return kit_home_refusal(p_event_id, v_box, v_home, v_l.code);
    end if;
    v_old := v_b.location_id;
    v_what := v_box;
    v_res := jsonb_build_object('code', v_box, 'item', v_b.item, 'size', v_b.size, 'qtyLeft', v_b.qty_left,
                                'location', v_l.code);
  else
    -- 0069: a BIB box goes to BIB.
    if v_l.code <> 'BIB' then
      return kit_home_refusal(p_event_id, v_box, 'BIB', v_l.code);
    end if;
    insert into kit_bib_boxes (event_id, code) values (p_event_id, v_box) on conflict (event_id, code) do nothing;
    select location_id into v_old from kit_bib_boxes where event_id = p_event_id and code = v_box for update;
    v_what := v_box;
    v_res := jsonb_build_object('code', v_box, 'location', v_l.code);
  end if;

  if v_old = v_l.id then
    return v_res || jsonb_build_object('ok', true, 'result', 'same', 'message', v_what || ' is already at ' || v_l.code);
  end if;

  if v_kind = 'stock_box' then
    update kit_stock_boxes set location_id = v_l.id,
      put_away_at = coalesce(put_away_at, now()), put_away_by = coalesce(put_away_by, p_actor) where id = v_b.id;
  else
    update kit_bib_boxes set location_id = v_l.id,
      put_away_at = coalesce(put_away_at, now()), put_away_by = coalesce(put_away_by, p_actor)
    where event_id = p_event_id and code = v_box;
  end if;

  if v_old is null then
    insert into kit_log (event_id, box_code, action, detail, actor) values (p_event_id, v_box, 'put-away', v_l.code, p_actor);
    return v_res || jsonb_build_object('ok', true, 'result', 'put_away', 'message', v_what || ' put away at ' || v_l.code);
  end if;
  select code into v_old_name from kit_locations where id = v_old;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_box, 'move', v_old_name || ' → ' || v_l.code, p_actor);
  return v_res || jsonb_build_object('ok', true, 'result', 'moved',
    'message', v_what || ' moved from ' || v_old_name || ' to ' || v_l.code);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Rights: service role only
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_box_location(text, text, boolean)',
    'kit_location_fixed(text)',
    'kit_stock_place(uuid, text, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
