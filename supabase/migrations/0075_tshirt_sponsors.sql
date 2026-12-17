-- 0075 T-shirt sponsors (17 Dec 2026).
--
-- Every T-shirt carries one of three sponsors' names, by the supplier's box: Mahindra (supplier boxes 1-9), Health
-- Potli (12-24) and Saffron (26-51). The corporate orders of those three companies must get shirts with their own
-- name; every other order (and the expo) takes any. A stock box now knows its sponsor once it is told (the supplier's
-- sheet, mapped to the T- codes by hand); an order knows the sponsor whose shirts it takes, if any.
--
--   kit_stock_boxes.sponsor     the sponsor printed on the shirts in the box; null = not known yet.
--   kit_orders.tshirt_sponsor   this order takes shirts of this sponsor only; null = any shirts.
--
--   kit_corp_sponsor_need   a sponsor's shirts of a size still to pack, over the orders that take that sponsor's only.
--   kit_corp_sponsor_kept   a sponsor's box another order may not take now: that sponsor's other boxes of the size no
--                           longer hold what its orders still need. Null = free; else the orders it is kept for.
--   kit_corp_stock_check    (0047's) a sponsor's order: a box of another sponsor is refused; a box not mapped yet is
--                           taken (the picker reads the print); boxes set aside for the expo are taken too (the expo
--                           takes any print). Any other order: a sponsor's box that is kept is refused.
--   kit_corp_sources        (0065's) where to take from follows the same rules: a sponsor's order is shown its own
--                           sponsor's boxes first, then boxes not mapped yet; any other order boxes not mapped first,
--                           never a kept one. Each box says its sponsor.
--
-- Unchanged: the rest of the check (item, size still due, put away, not gone out whole, not empty), last in first
-- out within a group. Safe to re-run.

begin;

alter table kit_stock_boxes add column if not exists sponsor text;
alter table kit_orders add column if not exists tshirt_sponsor text;
comment on column kit_stock_boxes.sponsor is '0075: the sponsor printed on the T-shirts in the box (Mahindra, Health Potli, Saffron); null = not known.';
comment on column kit_orders.tshirt_sponsor is '0075: this order takes T-shirts printed with this sponsor only; null = any.';

create or replace function kit_corp_sponsor_need(p_event uuid, p_sponsor text, p_size text) returns int as $$
  select coalesce(sum(greatest(kit_corp_due(o.id, 'tshirt', p_size) - kit_corp_packed(o.id, 'tshirt', p_size), 0)), 0)::int
  from kit_orders o
  where o.event_id = p_event and o.kind = 'corporate' and o.tshirt_sponsor = p_sponsor
    and o.status not in ('fulfilled', 'cancelled');
$$ language sql stable;

create or replace function kit_corp_sponsor_kept(p_box uuid) returns text as $$
declare
  b kit_stock_boxes;
  v_need int;
  v_other int;
  v_for text;
begin
  select * into b from kit_stock_boxes where id = p_box;
  if not found or b.item <> 'tshirt' or b.sponsor is null then return null; end if;
  v_need := kit_corp_sponsor_need(b.event_id, b.sponsor, b.size);
  if v_need <= 0 then return null; end if;
  -- What the sponsor's other boxes of the size still hold (put away, in stock: a sponsor's order may take expo boxes).
  select coalesce(sum(x.qty_left), 0) into v_other
  from kit_stock_boxes x
  where x.event_id = b.event_id and x.item = 'tshirt' and x.size is not distinct from b.size and x.sponsor = b.sponsor
    and x.id <> b.id and x.status = 'stock' and x.qty_left > 0 and x.location_id is not null;
  if v_other >= v_need then return null; end if;
  select string_agg(o.kit_group || ' (' || o.code || ')', ', ' order by o.code) into v_for
  from kit_orders o
  where o.event_id = b.event_id and o.kind = 'corporate' and o.tshirt_sponsor = b.sponsor
    and o.status not in ('fulfilled', 'cancelled')
    and kit_corp_due(o.id, 'tshirt', b.size) > kit_corp_packed(o.id, 'tshirt', b.size);
  return coalesce(v_for, b.sponsor);
end;
$$ language plpgsql stable;

create or replace function kit_corp_stock_check(p_order uuid, p_item text, p_code text) returns text as $$
declare
  v_event uuid;
  v_sponsor text;
  v_code text := upper(trim(coalesce(p_code, '')));
  b kit_stock_boxes;
  v_left int;
  v_kept text;
begin
  select event_id, case when p_item = 'tshirt' then tshirt_sponsor end into v_event, v_sponsor
  from kit_orders where id = p_order;
  select * into b from kit_stock_boxes where event_id = v_event and code = v_code;
  if not found then return 'Unknown stock box ' || v_code; end if;
  if b.item <> p_item then
    return b.code || ' holds ' || kit_inv_item_name(b.item) || ': this task is ' || kit_inv_item_name(p_item);
  end if;
  v_left := kit_corp_due(p_order, p_item, b.size) - kit_corp_packed(p_order, p_item, b.size);
  if v_left <= 0 then
    return case when b.size is not null then 'No more size ' || b.size || ' is due'
                else 'No more ' || kit_inv_item_name(p_item) || ' is due' end;
  end if;
  -- 0075: a sponsor's order takes its own sponsor's shirts (or a box not mapped yet, read by the picker), expo boxes too.
  if v_sponsor is not null and b.sponsor is not null and b.sponsor <> v_sponsor then
    return b.code || ' has ' || b.sponsor || ' shirts: this order takes ' || v_sponsor || ' shirts only';
  end if;
  if b.for_expo and v_sponsor is null then return b.code || ' is set aside for the expo'; end if;
  -- 0075: any other order leaves a sponsor's box its sponsor's orders still need.
  if v_sponsor is null and p_item = 'tshirt' then
    v_kept := kit_corp_sponsor_kept(b.id);
    if v_kept is not null then
      return b.code || ' has ' || b.sponsor || ' shirts, kept for ' || v_kept || ': take another size ' || b.size || ' box';
    end if;
  end if;
  if b.location_id is null then return b.code || ' isn''t put away yet: put it away first'; end if;
  if b.status = 'whole' then return b.code || ' already went out whole'; end if;
  if b.status = 'empty' or b.qty_left = 0 then return b.code || ' is empty'; end if;
  return null;
end;
$$ language plpgsql stable;

create or replace function kit_corp_sources(p_task uuid) returns jsonb as $$
declare
  v_task kit_tasks;
  v_order kit_orders;
  v_sponsor text;
  s record;
  b record;
  v_left int;
  v_sum int;
  v_whole jsonb;
  v_part jsonb;
  v_taken uuid[];
  v_sizes jsonb := '[]';
  v_bib jsonb := '[]';
begin
  select * into v_task from kit_tasks where id = p_task;
  if not found then return jsonb_build_object('sizes', '[]'::jsonb, 'bib', '[]'::jsonb); end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  v_sponsor := case when v_task.kind = 'tshirt' then v_order.tshirt_sponsor end;

  if v_task.kind = 'bib' then
    select coalesce(jsonb_agg(jsonb_build_object('from', runs.lo, 'to', runs.hi, 'count', runs.n,
             'folder', runs.folder, 'box', f.bib_box, 'location', l.code) order by runs.lo), '[]')
    into v_bib
    from (select folder, min(bib) lo, max(bib) hi, count(*) n
          from (select u.bib, u.folder, u.bib - row_number() over (partition by u.folder order by u.bib) grp
                from (select o.bib, kit_bib_bin(o.registration_id) folder
                      from kit_corp_bibs(v_order.id) o
                      where not exists (select 1 from kit_box_lines x join kit_boxes bx on bx.id = x.box_id
                                        where bx.order_id = v_order.id and x.how = 'bib'
                                          and o.bib between x.bib_from and x.bib_to)) u) g
          group by folder, grp) runs
    left join kit_bib_folders f on f.event_id = v_order.event_id and f.code = runs.folder
    left join kit_bib_boxes bb on bb.event_id = f.event_id and bb.code = f.bib_box
    left join kit_locations l on l.id = coalesce(bb.location_id, f.location_id);
    return jsonb_build_object('sizes', '[]'::jsonb, 'bib', v_bib);
  end if;

  -- 0065: SUPERHERO BIBs come from the SUPERHERO files.
  if v_task.kind = 'superhero' then
    return jsonb_build_object('sizes', '[]'::jsonb, 'bib', '[]'::jsonb,
      'due', kit_corp_due(v_order.id, 'superhero', null), 'packed', kit_corp_packed(v_order.id, 'superhero', null),
      'files', coalesce((
        select jsonb_agg(jsonb_build_object('code', x.code, 'left', x.left_n, 'box', x.bib_box, 'location', x.loc)
                         order by x.letter, x.num)
        from (select f.code, f.count - kit_hero_used(f.event_id, f.code) left_n, bf.bib_box, l.code loc,
                     substring(f.code from '^F([A-Z])-') letter, substring(f.code from '-(\d+)$')::int num
              from kit_bib_file_fills f
              left join kit_bib_folders bf on bf.event_id = f.event_id and bf.code = f.code
              left join kit_bib_boxes bb on bb.event_id = bf.event_id and bb.code = bf.bib_box
              left join kit_locations l on l.id = coalesce(bb.location_id, bf.location_id)
              where f.event_id = v_order.event_id and f.race = 'SUPERHERO') x
        where x.left_n > 0), '[]'::jsonb));
  end if;

  for s in
    select n.size, sum(n.qty)::int due from kit_order_needs n
    where n.order_id = v_order.id and n.item = v_task.kind
    group by n.size order by kit_size_rank(n.size)
  loop
    v_left := s.due - kit_corp_packed(v_order.id, v_task.kind, s.size);
    v_sum := 0; v_whole := '[]'; v_part := null; v_taken := '{}';
    if v_left > 0 then
      for b in
        select sb.id, sb.code, sb.qty_left, l.name, sb.sponsor
        from kit_stock_boxes sb join kit_locations l on l.id = sb.location_id
        where sb.event_id = v_order.event_id and sb.item = v_task.kind and sb.size is not distinct from s.size
          and sb.status = 'stock' and sb.qty_left between 1 and v_left
          and not exists (select 1 from kit_box_lines x where x.stock_box_id = sb.id)
          -- 0075: a sponsor's order: its sponsor's boxes or boxes not mapped yet, expo ones too; any other order: not
          -- the expo's, not a sponsor's box its sponsor still needs.
          and case when v_sponsor is not null then sb.sponsor is null or sb.sponsor = v_sponsor
                   else not sb.for_expo and kit_corp_sponsor_kept(sb.id) is null end
        order by (sb.sponsor is not distinct from v_sponsor) desc, sb.put_away_at desc nulls last, sb.code desc
      loop
        if v_sum + b.qty_left <= v_left then
          v_whole := v_whole || jsonb_build_object('code', b.code, 'qtyLeft', b.qty_left, 'location', b.name, 'sponsor', b.sponsor);
          v_sum := v_sum + b.qty_left;
          v_taken := v_taken || b.id;
        end if;
        exit when v_sum = v_left;
      end loop;
      if v_sum < v_left then
        select jsonb_build_object('code', sb.code, 'qtyLeft', sb.qty_left, 'location', l.name, 'open', o.opened,
                                  'sponsor', sb.sponsor)
        into v_part
        from kit_stock_boxes sb join kit_locations l on l.id = sb.location_id
        cross join lateral (select exists (select 1 from kit_box_lines x where x.stock_box_id = sb.id) opened) o
        where sb.event_id = v_order.event_id and sb.item = v_task.kind and sb.size is not distinct from s.size
          and sb.status = 'stock' and sb.qty_left > 0 and not (sb.id = any (v_taken))
          and case when v_sponsor is not null then sb.sponsor is null or sb.sponsor = v_sponsor
                   else not sb.for_expo and kit_corp_sponsor_kept(sb.id) is null end
        order by (sb.sponsor is not distinct from v_sponsor) desc, o.opened desc, (sb.qty_left >= v_left - v_sum) desc,
          sb.put_away_at desc nulls last, sb.code desc
        limit 1;
      end if;
    end if;
    v_sizes := v_sizes || jsonb_build_object('size', s.size, 'due', s.due, 'left', greatest(v_left, 0),
      'whole', v_whole, 'part', v_part);
  end loop;
  return jsonb_build_object('sizes', v_sizes, 'bib', v_bib, 'sponsor', v_sponsor);
end;
$$ language plpgsql stable;

-- Rights: service role only, like every kit function (create or replace keeps them; set again to be sure).
revoke execute on function kit_corp_sponsor_need(uuid, text, text) from public, anon, authenticated;
grant execute on function kit_corp_sponsor_need(uuid, text, text) to service_role;
revoke execute on function kit_corp_sponsor_kept(uuid) from public, anon, authenticated;
grant execute on function kit_corp_sponsor_kept(uuid) to service_role;
revoke execute on function kit_corp_stock_check(uuid, text, text) from public, anon, authenticated;
grant execute on function kit_corp_stock_check(uuid, text, text) to service_role;
revoke execute on function kit_corp_sources(uuid) from public, anon, authenticated;
grant execute on function kit_corp_sources(uuid) to service_role;

commit;
