-- 0057: A saved Change kit holds its extras (10 Dec 2026, docs/expo-page-design.md section 7).
--
-- Until now Change kit checked the free count when it saved, but put nothing aside: between the save and the runner
-- reaching a desk, another support desk could save a kit taking the same last L. Now:
--   1. kit_expo_held(event, item, size): what saved kits hold, the increase over each runner's usual kit, item by item
--      and size by size, for paid expo runners not collected and in no open order. (Back to the usual kit stores null,
--      and a swap of the one T-shirt changes the usual kit itself: neither holds anything.)
--   2. kit_expo_stock gains "held", and free = floor + boxes - open - held. kit_expo_available and kit_support_stock
--      read it, so the Change kit editor and the save check follow.
--   3. kit_desk_order takes the kit_support:{event} lock first, so a save always sees every order made before it.
--   4. kit_support_kit_save takes that lock before it locks the runner's row (kit_create_order locks the runners'
--      rows after the desk took the lock: the same order everywhere, no deadlock), and refuses a BIB that differs from
--      the usual kit's ("The BIB is set in Edit registration"). "Not enough …" names what is held when anything is.
--      Nothing else in it changes.
--
-- Frozen tests that change here by design (checked on PGlite, 10 Dec 2026: every frozen test from 0030 to 0056 run
-- before and after 0057; only 0051 changes, 1 -> 14 failed). In 0051_expo_for_18_dec_test.sql:
--   - "stock: L = floor 1 + boxes 4 − 3 for the open order = 2 free; Corporate boxes out": same numbers, but the stock
--     now has a fifth key, "held": 0, and the check compares the whole object.
--   - From there runner X's saved T-shirt L × 2 (over a usual M) is held, so L has 2 fewer free:
--     "stock: a Corporate box doesn't count while the company packs" (available 0, not 2);
--     "stock: it counts once every corporate order is packed" (free 10, not 12);
--     "extras on an adult: saved" (refused: "Not enough T-shirt L: 0 free (floor 1 + boxes 4 − 3 for open orders
--     − 2 held by saved kits); this kit needs 1 more").
--   - Because that save is refused, every check built on runner A's extras fails after it: "extras: the retail need
--     follows (kit +2, T-shirt M +1)", "extras: the desk's order has 3 T-shirt lines, 2 kits, 2 SUPERHERO BIBs",
--     "QR: an M picked, TS-M 9", "QR: the second M, TS-M 8, next L", "QR: a third M refused", "QR: the pigeonhole
--     before everything is picked (0035)", "QR: the L, TS-L 0, then the pigeonhole", "handover: 1 kit scan for 2
--     refused", "handover: 2 kits and 2 SUPERHERO BIBs handed over".
--   - "QR: another pigeonhole (0035)" failed already after 0055 (one pigeonhole size); it still fails, with another
--     detail. 0053's test can't run after 0055 ("No free pigeonhole at TY"), before and after 0057 alike.
-- 0001-0056 are not edited (functions are replaced here). Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. What saved kits hold
-- ---------------------------------------------------------------------------
create or replace function kit_expo_held(p_event_id uuid, p_item text, p_size text)
returns int as $$
  select coalesce(sum(greatest(
    case p_item
      when 'tshirt' then coalesce((k.saved->'tshirt'->>upper(coalesce(p_size, '')))::int, 0)
                       - coalesce((k.usual->'tshirt'->>upper(coalesce(p_size, '')))::int, 0)
      when 'kit' then (k.saved->>'bags')::int - (k.usual->>'bags')::int
      when 'superhero' then (k.saved->>'superhero')::int - (k.usual->>'superhero')::int
      else 0 end, 0)), 0)::int
  from (
    select kit_kit_norm(r.kit_items) saved, kit_usual_items(r.id) usual
    from registrations r
    where r.event_id = p_event_id and r.kit_channel = 'expo' and r.payment_status = 'paid'
      and r.kit_items is not null
      and not kit_reg_collected(r.id)
      and not exists (
        select 1 from kit_orders o
        where o.event_id = r.event_id and o.status in ('picking', 'ready')
          and (o.bags_by_runner ? r.id::text
               or exists (select 1 from kit_order_lines l
                          where l.order_id = o.id and l.registration_id = r.id and l.status <> 'cancelled')))
  ) k
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 2. The stock: 0051's, plus held
-- ---------------------------------------------------------------------------
create or replace function kit_expo_stock(p_event_id uuid, p_item text, p_size text)
returns jsonb as $$
  with v as (
    select
      case p_item
        when 'tshirt' then (select coalesce(sum(count), 0) from kit_stock
                            where event_id = p_event_id and code = 'TS-' || upper(coalesce(p_size, '')))
        when 'kit' then (select coalesce(sum(count), 0) from kit_stock where event_id = p_event_id and kind = 'bag')
        when 'superhero' then (select coalesce(sum(count), 0) from kit_stock
                               where event_id = p_event_id and kind = 'superhero')
        else 0 end::int floor,
      (select coalesce(sum(b.qty_left), 0) from kit_stock_boxes b
       where b.event_id = p_event_id and b.item = p_item
         and b.size is not distinct from case when p_item = 'tshirt' then upper(p_size) end
         and b.status = 'stock' and b.location_id is not null
         and (b.for_expo or not kit_corp_packing(p_event_id)))::int boxes,
      case p_item
        when 'tshirt' then (select count(*) from kit_order_lines l join kit_orders o on o.id = l.order_id
                            where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
                              and l.kind = 'tshirt' and l.size = upper(p_size) and l.status = 'pending'
                              and l.picked_at is null)
        when 'kit' then (select coalesce(sum(e.value::text::int), 0) from kit_orders o, jsonb_each(o.bags_by_runner) e
                         where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        when 'superhero' then (select coalesce(sum(e.value::text::int), 0)
                               from kit_orders o, jsonb_each(o.heroes_by_runner) e
                               where o.event_id = p_event_id and o.kind = 'expo' and o.status in ('picking', 'ready'))
        else 0 end::int open,
      kit_expo_held(p_event_id, p_item, p_size) held
  )
  select jsonb_build_object('floor', floor, 'boxes', boxes, 'open', open, 'held', held,
                            'free', greatest(floor + boxes - open - held, 0))
  from v
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 3. The desk: 0051's, with the support lock first
-- ---------------------------------------------------------------------------
create or replace function kit_desk_order(p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text)
returns jsonb as $$
declare
  r record;
begin
  perform pg_advisory_xact_lock(hashtext('kit_support:' || p_event_id::text));
  select g.id, g.full_name into r
  from registrations g
  where g.id = any (coalesce(p_reg_ids, '{}')) and g.event_id = p_event_id
    and nullif(trim(coalesce(g.desk_remark, '')), '') is not null and g.desk_remark_done_at is null
  order by g.full_name, g.id
  limit 1;
  if found then
    return jsonb_build_object('ok', false, 'result', 'support', 'registrationId', r.id,
      'message', r.full_name || ' has a desk remark: send them to the support desk');
  end if;
  return kit_create_order(p_event_id, p_reg_ids, p_station, p_admin, null);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. The support desk's save: 0051's, the lock first, the BIB fixed, held named
-- ---------------------------------------------------------------------------
create or replace function kit_support_kit_save(p_reg uuid, p_items jsonb, p_reason text, p_actor text)
returns jsonb as $$
declare
  r registrations;
  v_event uuid;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_code text;
  v_order uuid;
  v_msg text;
  v_old jsonb;
  v_usual jsonb;
  v_new jsonb;
  v_save jsonb;
  v_size text := null;
  v_ut jsonb;
  v_nt jsonb;
  s record;
  v_st jsonb;
  v_what text;
  v_diff text;
  v_note text;
  v_open boolean;
begin
  select event_id into v_event from registrations where id = p_reg;
  if not found then return kit_corp_no('Runner not found'); end if;
  -- Two support desks can't both take the last L, and a desk order never lands halfway through this check.
  perform pg_advisory_xact_lock(hashtext('kit_support:' || v_event::text));
  select * into r from registrations where id = p_reg for update;
  if r.payment_status <> 'paid' then return kit_corp_no(r.full_name || ': not paid'); end if;
  if r.kit_channel = 'corporate' then
    return kit_corp_no(r.full_name || ' is a corporate runner: the kit goes with the company order');
  end if;
  if kit_reg_collected(p_reg) then return kit_corp_no(r.full_name || ': kit already collected'); end if;
  select o.id, o.code into v_order, v_code
  from kit_orders o
  where o.event_id = r.event_id and o.kind = 'expo' and o.status in ('picking', 'ready')
    and (o.bags_by_runner ? p_reg::text
         or exists (select 1 from kit_order_lines l
                    where l.order_id = o.id and l.registration_id = p_reg and l.status <> 'cancelled'))
  order by o.created_at desc limit 1;
  if v_order is not null then
    return jsonb_build_object('ok', false, 'result', 'in-order', 'orderId', v_order,
      'message', r.full_name || ' is in open order ' || v_code || ': cancel it first');
  end if;
  v_usual := kit_usual_items(p_reg);
  if p_items is not null then
    v_msg := kit_support_check_items(p_reg, p_items);
    if v_msg is not null then return kit_corp_no(v_msg); end if;
    if (kit_kit_norm(p_items)->>'bib') is distinct from (v_usual->>'bib') then
      return kit_corp_no('The BIB is set in Edit registration');
    end if;
  end if;

  v_old := kit_default_items(p_reg);
  v_new := case when p_items is null then v_usual else kit_kit_norm(p_items) end;

  -- Only what goes up is checked (M -> L checks L). Free leaves out what saved kits hold, this runner's own included:
  -- the increase is counted from the kit saved now, so their own hold is not counted twice.
  for s in
    select 'tshirt' item, t.key size, t.value::text::int - coalesce((v_old->'tshirt'->>t.key)::int, 0) inc
    from jsonb_each(v_new->'tshirt') t
    union all
    select 'kit', null, (v_new->>'bags')::int - (v_old->>'bags')::int
    union all
    select 'superhero', null, (v_new->>'superhero')::int - (v_old->>'superhero')::int
  loop
    continue when s.inc <= 0;
    v_st := kit_expo_stock(r.event_id, s.item, s.size);
    if s.inc > (v_st->>'free')::int then
      v_what := case s.item when 'tshirt' then 'T-shirt ' || s.size when 'kit' then 'Kit' else 'SUPERHERO BIB' end;
      return kit_corp_no('Not enough ' || v_what || ': ' || (v_st->>'free') || ' free (floor ' || (v_st->>'floor')
        || ' + boxes ' || (v_st->>'boxes') || ' − ' || (v_st->>'open') || ' for open orders'
        || case when (v_st->>'held')::int > 0 then ' − ' || (v_st->>'held') || ' held by saved kits' else '' end
        || '); this kit needs ' || s.inc || ' more');
    end if;
  end loop;

  if length(coalesce(v_reason, '')) > 200 then return kit_corp_no('The reason is at most 200 characters'); end if;

  -- The shortcuts (0051 choice I): the usual kit is null; a swap of the one T-shirt's size sets tshirt_size.
  v_save := v_new;
  if v_new = v_usual then
    v_save := null;
  else
    v_ut := v_usual->'tshirt';
    v_nt := v_new->'tshirt';
    if (select count(*) from jsonb_each(v_ut)) = 1 and (select count(*) from jsonb_each(v_nt)) = 1
       and (select value::text from jsonb_each(v_ut)) = '1' and (select value::text from jsonb_each(v_nt)) = '1'
       and (v_usual - 'tshirt') = (v_new - 'tshirt') then
      v_size := (select key from jsonb_each(v_nt));
      v_save := null;
    end if;
  end if;

  v_diff := kit_kit_diff(v_old, v_new);
  v_note := left(v_diff || coalesce(' · ' || v_reason, ''), 200);
  v_open := nullif(trim(coalesce(r.desk_remark, '')), '') is not null and r.desk_remark_done_at is null;

  update registrations set
    kit_items = v_save,
    tshirt_size = coalesce(v_size, tshirt_size),
    desk_remark_done_by = case when v_open then p_actor else desk_remark_done_by end,
    desk_remark_done_at = case when v_open then now() else desk_remark_done_at end,
    desk_remark_done_note = case when v_open then v_note else desk_remark_done_note end
  where id = p_reg;

  insert into kit_log (event_id, action, detail, actor)
  values (r.event_id, 'support', 'kit ' || r.registration_code || ': ' || v_note, p_actor);

  return jsonb_build_object('ok', true, 'items', v_new, 'remarkClosed', v_open,
    'message', case when p_items is null then 'Back to the usual kit: ' || kit_kit_text(v_new)
                    else 'Saved: ' || r.full_name || ' collects ' || kit_kit_text(v_new) || '. Send them to the desk.' end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'kit_expo_held(uuid, text, text)',
    'kit_expo_stock(uuid, text, text)',
    'kit_desk_order(uuid, uuid[], text, text)',
    'kit_support_kit_save(uuid, jsonb, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
