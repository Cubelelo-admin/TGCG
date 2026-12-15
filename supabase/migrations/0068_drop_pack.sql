-- 0068 PACK goes (15 Dec 2026). PACK was the counted packing-bag box of 0044's per-runner corporate packing. Corporate
-- orders are packed into order boxes from stock boxes since 0046-0047, nothing scans PACK any more, and its stock row
-- (count 0) kept a restock alert open: "No stock box put away" on the restock bell and the Desks tab.
--
--   kit_seed_stock   0063's, without the PACK row; any PACK row left is deleted and its open alerts resolved (as 0065
--                    does for the KID- stacks).
--   once, here       every event's PACK row is deleted and its open alerts resolved.
--
-- Unchanged: kit_code_kind still reads PACK as 'pack', so no desk or location can take the name; kit_scan (0044, no
-- longer called by the app) is left as it is. The corporate plan's "PACK" line (bag, bottle, napkin, clip per runner)
-- is a different thing and stays. Safe to re-run.

begin;

-- 0063's kit_seed_stock, without PACK (0068).
create or replace function kit_seed_stock(p_event_id uuid)
returns jsonb as $$
declare
  v_added int := 0;
  v_n int;
  v_code text;
begin
  insert into kit_stock (event_id, code, kind, size)
  select distinct p_event_id, kit_floor_tee(r.tshirt_size), 'tshirt', upper(r.tshirt_size)
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_tshirt
    and nullif(trim(r.tshirt_size), '') is not null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  insert into kit_stock (event_id, code, kind, station)
  select distinct p_event_id, kit_desk_stack(h.station), 'bag', h.station
  from kit_pigeonholes h
  where h.event_id = p_event_id and h.retired_at is null
  on conflict (event_id, code) do nothing;
  get diagnostics v_n = row_count;
  v_added := v_added + v_n;

  -- 0068: no PACK. Any left is deleted and its open alerts resolved.
  for v_code in
    delete from kit_stock where event_id = p_event_id and code = 'PACK' returning code
  loop
    update kit_bin_alerts set status = 'resolved', resolved_by = 'system', resolved_at = now()
    where event_id = p_event_id and bin_code = v_code and status = 'open';
  end loop;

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

-- Once: every PACK row goes, with its open alerts.
update kit_bin_alerts a set status = 'resolved', resolved_by = 'system', resolved_at = now()
where a.bin_code = 'PACK' and a.status = 'open';
delete from kit_stock where code = 'PACK';

commit;
