-- Expo for 18 Dec (docs/inventory-and-corporate-orders-design.md decisions 42-47, sections 10 and 16;
-- plan: docs/expo-for-18-dec-plan.md).
--
-- On 18 Dec the expo runs on the stock of 17 Dec. Pickers scan each T-shirt's QR. Restock volunteers refill the floor
-- from stock boxes. The desk runs the happy flow: a runner with an open desk remark goes to the support desk, which
-- fixes the kit on the runner (size swap, extras, SUPERHERO BIBs), checked against the stock, and closes the remark.
-- The support desk also lists every remark beforehand. A corporate order takes SUPERHERO BIBs.
--
--   registrations         kit_items (the support desk's kit), desk_remark_done_by, _at, _note.
--   kit_refills           new: a refill from a stock box to a floor count (Undo within 15 minutes).
--   kit_order_needs       source 'edit' (a corporate SUPERHERO change).
--   trigger               kit_desk_remark_reopen: a changed desk remark is open again.
--   new                   kit_expo_scan, kit_desk_order, kit_usual_items, kit_kit_norm, kit_kit_text, kit_kit_diff,
--                         kit_support_check_items, kit_expo_stock, kit_expo_available, kit_support_stock,
--                         kit_support_kit_save, kit_support_remark_close, kit_support_remarks, kit_corp_packing,
--                         kit_refill_sources, kit_refill_box, kit_refill_undo, kit_corp_heroes.
--   replaced              kit_default_items (the saved kit), kit_order_blocker (a saved kit counts, not the ticks),
--                         kit_retail_have (refills count), kit_stock_box_retail (a refilled box is open).
--   unchanged             kit_task_scan, kit_create_order, kit_check_items, kit_order_edit, kit_refill,
--                         kit_create_cartons, kit_swap_size: frozen tests pin them; the app stops calling the carton,
--                         swap and edit ones.
--
-- Choices (plan):
--   A  New functions beside the pinned ones.   B  T-shirt QR picking (kit_expo_scan).   C  Picker steps (app).
--   D  Refills from stock boxes, Undo last within 15 minutes.   E  Which boxes refill: put away, stock, Retail; a
--      Corporate box once no corporate order is packing. Suggestions: an open box first, then the newest put away.
--   F  Retail holds = 0050's + what refills moved to the floor.   G  Cartons retired (app only).
--   H  The desk: an open desk remark refuses the whole order.   I  The support desk's kit is saved on the runner;
--      a swap of the one T-shirt's size sets tshirt_size; the usual kit is stored as null.
--   J  The stock check: floor + boxes that may refill - open expo orders' need; only what goes up is checked.
--   K  Desk remarks close; a changed remark reopens.   L  SUPERHERO BIBs on a corporate order.   M  Roles (app).
--   N  Labels (app).   P  The remarks list, resolved beforehand.   O  Push, alerts, the TV: 0052.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. The data
-- ---------------------------------------------------------------------------
-- The support desk's kit (choice I) and closed desk remarks (choice K).
alter table registrations add column if not exists kit_items jsonb;
alter table registrations drop constraint if exists registrations_kit_items_check;
alter table registrations add constraint registrations_kit_items_check
  check (kit_items is null or jsonb_typeof(kit_items) = 'object');
alter table registrations add column if not exists desk_remark_done_by text;
alter table registrations add column if not exists desk_remark_done_at timestamptz;
alter table registrations add column if not exists desk_remark_done_note text;

-- Refills (choice D).
create table if not exists kit_refills (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  stock_box_id uuid not null references kit_stock_boxes (id),
  floor_code text not null,                                  -- TS-M / BAG-A / KID-A
  qty int not null check (qty between 1 and 10000),
  refilled_by text not null,
  refilled_at timestamptz not null default clock_timestamp(),
  undone_by text,
  undone_at timestamptz
);
create index if not exists kit_refills_box_idx on kit_refills (stock_box_id);
create index if not exists kit_refills_who_idx on kit_refills (event_id, refilled_by, refilled_at desc);
alter table kit_refills enable row level security;

-- A corporate SUPERHERO change is a need of its own (choice L). 0047 made the source check inline: found by its
-- definition (0048's short check names source too, but not as "source = ANY"), dropped, added again by name.
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'kit_order_needs'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ~ '^CHECK \(\(source = ANY \(ARRAY\['
  loop
    execute format('alter table kit_order_needs drop constraint %I', c.conname);
  end loop;
end $$;
alter table kit_order_needs drop constraint if exists kit_order_needs_source_check;
alter table kit_order_needs add constraint kit_order_needs_source_check check (source in ('order', 'topup', 'edit'));

-- A changed desk remark is open again (choice K). admin_set_remarks (pinned) is unchanged.
create or replace function kit_desk_remark_reopen() returns trigger as $$
begin
  if new.desk_remark is distinct from old.desk_remark then
    new.desk_remark_done_by := null;
    new.desk_remark_done_at := null;
    new.desk_remark_done_note := null;
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists registrations_kit_desk_remark_reopen on registrations;
create trigger registrations_kit_desk_remark_reopen
before update of desk_remark on registrations
for each row execute function kit_desk_remark_reopen();

-- ---------------------------------------------------------------------------
-- 2. Kits: the usual one, the saved one, their words (choice I)
-- ---------------------------------------------------------------------------
-- 0049's kit_default_items: the kit the ticks give.
create or replace function kit_usual_items(p_reg uuid)
returns jsonb as $$
  select jsonb_build_object(
    'bib', case when r.kit_bib and r.bib_number is not null and r.bib_number <> 'SUPERHERO' then 1 else 0 end,
    'tshirt', case when r.kit_tshirt and r.tshirt_size is not null and r.bib_number is distinct from 'SUPERHERO'
                   then jsonb_build_object(upper(r.tshirt_size), 1) else '{}'::jsonb end,
    'bags', case when r.kit_bag and r.bib_number is distinct from 'SUPERHERO' then 1 else 0 end,
    'superhero', case when r.kit_bib and r.bib_number = 'SUPERHERO' then 1 else 0 end)
  from registrations r where r.id = p_reg
$$ language sql stable;

-- Every key, sizes upper case, no zero sizes. Only for item lists already checked.
create or replace function kit_kit_norm(p_items jsonb)
returns jsonb as $$
  select jsonb_build_object(
    'bib', coalesce((p_items->>'bib')::int, 0),
    'tshirt', coalesce((
      select jsonb_object_agg(s.size, s.n)
      from (select upper(t.key) size, sum((t.value #>> '{}')::int)::int n
            from jsonb_each(coalesce(p_items->'tshirt', '{}'::jsonb)) t
            group by upper(t.key)) s
      where s.n > 0), '{}'::jsonb),
    'bags', coalesce((p_items->>'bags')::int, 0),
    'superhero', coalesce((p_items->>'superhero')::int, 0))
$$ language sql immutable;

-- Replaced: an expo runner's saved kit, else 0049's answer.
create or replace function kit_default_items(p_reg uuid)
returns jsonb as $$
  select case when r.kit_channel = 'expo' and r.kit_items is not null then kit_kit_norm(r.kit_items)
              else kit_usual_items(p_reg) end
  from registrations r where r.id = p_reg
$$ language sql stable;

-- "BIB · T-shirt M × 2 · T-shirt L · Kit × 2 · 2 SUPERHERO BIBs"; "Nothing".
create or replace function kit_kit_text(p_items jsonb)
returns text as $$
  with k as (select kit_kit_norm(p_items) i),
  parts as (
    select 1 o, 0 r, 'BIB' t from k where (k.i->>'bib')::int > 0
    union all
    select 2, kit_size_rank(s.key),
           'T-shirt ' || s.key || case when s.value::text::int > 1 then ' × ' || s.value::text else '' end
    from k, jsonb_each(k.i->'tshirt') s
    union all
    select 3, 0, 'Kit' || case when (k.i->>'bags')::int > 1 then ' × ' || (k.i->>'bags') else '' end
    from k where (k.i->>'bags')::int > 0
    union all
    select 4, 0, case when (k.i->>'superhero')::int = 1 then 'SUPERHERO BIB'
                      else (k.i->>'superhero') || ' SUPERHERO BIBs' end
    from k where (k.i->>'superhero')::int > 0
  )
  select coalesce(string_agg(t, ' · ' order by o, r), 'Nothing') from parts
$$ language sql immutable;

-- "T-shirt M → L" (the one T-shirt's size), "T-shirt M 1 → 0", "Kit 1 → 2", "SUPERHERO BIB 0 → 2", "BIB added";
-- "No change".
create or replace function kit_kit_diff(p_old jsonb, p_new jsonb)
returns text as $$
  with a as (select kit_kit_norm(p_old) i), b as (select kit_kit_norm(p_new) i),
  ta as (select key size, value::text::int n from a, jsonb_each(a.i->'tshirt')),
  tb as (select key size, value::text::int n from b, jsonb_each(b.i->'tshirt')),
  swap as (
    select (select size from ta) || ' → ' || (select size from tb) t
    where (select count(*) from ta) = 1 and (select count(*) from tb) = 1
      and (select n from ta) = 1 and (select n from tb) = 1
      and (select size from ta) <> (select size from tb)
  ),
  parts as (
    select 1 o, 0 r,
           case when (b.i->>'bib')::int > (a.i->>'bib')::int then 'BIB added' else 'BIB removed' end t
    from a, b where (a.i->>'bib')::int <> (b.i->>'bib')::int
    union all
    select 2, 0, 'T-shirt ' || swap.t from swap
    union all
    select 2, kit_size_rank(coalesce(ta.size, tb.size)),
           'T-shirt ' || coalesce(ta.size, tb.size) || ' ' || coalesce(ta.n, 0) || ' → ' || coalesce(tb.n, 0)
    from ta full join tb on tb.size = ta.size
    where coalesce(ta.n, 0) <> coalesce(tb.n, 0) and not exists (select 1 from swap)
    union all
    select 3, 0, 'Kit ' || (a.i->>'bags') || ' → ' || (b.i->>'bags')
    from a, b where (a.i->>'bags')::int <> (b.i->>'bags')::int
    union all
    select 4, 0, 'SUPERHERO BIB ' || (a.i->>'superhero') || ' → ' || (b.i->>'superhero')
    from a, b where (a.i->>'superhero')::int <> (b.i->>'superhero')::int
  )
  select coalesce(string_agg(t, ' · ' order by o, r), 'No change') from parts
$$ language sql immutable;

-- The support desk's item rules (null = fine). 0049's kit_check_items stays for kit_create_order's item edits.
create or replace function kit_support_check_items(p_reg uuid, p_items jsonb)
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
      if coalesce(v #>> '{}', '') !~ '^\d{1,4}$' then return r.full_name || ': bad T-shirt quantity'; end if;
      n := n + (v #>> '{}')::int;
    end loop;
    if n > 5 then return r.full_name || ': at most 5 T-shirts'; end if;
  end if;
  if coalesce(p_items->>'bags', '0') !~ '^\d{1,4}$' or coalesce((p_items->>'bags')::int, 0) > 5 then
    return r.full_name || ': 0 to 5 kits';
  end if;
  if coalesce(p_items->>'superhero', '0') !~ '^\d{1,4}$' or coalesce((p_items->>'superhero')::int, 0) > 5 then
    return r.full_name || ': 0 to 5 SUPERHERO BIBs';
  end if;

  v_child := r.bib_number is not distinct from 'SUPERHERO';
  if v_child and n > 0 then
    return r.full_name || ' is a child runner: no T-shirt';
  end if;
  if v_child and coalesce((p_items->>'bags')::int, 0) > 0 then
    return r.full_name || ' is a child runner: no kit bag';
  end if;
  if kit_items_count(kit_kit_norm(p_items)) = 0 then
    return 'Nothing in the kit: for no kit at all, untick BIB, T-shirt and kit in Registrations';
  end if;
  return null;
end;
$$ language plpgsql stable;

-- Replaced: 0038's, except that "nothing to collect" reads the saved kit when there is one.
create or replace function kit_order_blocker(p_reg uuid)
returns text as $$
declare
  r registrations;
  v_code text;
  v_none boolean;
begin
  select * into r from registrations where id = p_reg;
  if not found then return 'Runner not found'; end if;
  if r.payment_status <> 'paid' then return r.full_name || ': not paid'; end if;
  if r.kit_channel = 'corporate' then
    return r.full_name || ': corporate runner, the kit goes via the company rep';
  end if;
  v_none := case when r.kit_items is not null then kit_items_count(kit_kit_norm(r.kit_items)) = 0
                 else not (r.kit_bib or r.kit_tshirt or r.kit_bag) end;
  if v_none then
    return r.full_name || ': nothing to collect (BIB, T-shirt and kit bag are all off)';
  end if;
  if kit_reg_collected(p_reg) then
    return r.full_name || ': kit already collected';
  end if;

  select o.code into v_code
  from kit_orders o
  where o.event_id = r.event_id and o.status in ('picking', 'ready')
    and (o.bags_by_runner ? p_reg::text
         or exists (select 1 from kit_order_lines l
                    where l.order_id = o.id and l.registration_id = p_reg and l.status <> 'cancelled'))
  limit 1;
  if v_code is not null then
    return r.full_name || ': already in open order ' || v_code;
  end if;
  return null;
end;
$$ language plpgsql stable;

-- ---------------------------------------------------------------------------
-- 3. The desk (choice H)
-- ---------------------------------------------------------------------------
create or replace function kit_desk_order(p_event_id uuid, p_reg_ids uuid[], p_station text, p_admin text)
returns jsonb as $$
declare
  r record;
begin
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
-- 4. The stock check (choice J)
-- ---------------------------------------------------------------------------
-- A corporate order of the event is packing: Corporate boxes are theirs until then (the user's answer 4).
create or replace function kit_corp_packing(p_event_id uuid)
returns boolean as $$
  select exists (select 1 from kit_orders where event_id = p_event_id and kind = 'corporate' and status = 'picking')
$$ language sql stable;

-- {floor, boxes, open, free} for a T-shirt size, a kit (p_size null) or a SUPERHERO BIB (p_size null).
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
        else 0 end::int open
  )
  select jsonb_build_object('floor', floor, 'boxes', boxes, 'open', open, 'free', greatest(floor + boxes - open, 0))
  from v
$$ language sql stable;

create or replace function kit_expo_available(p_event_id uuid, p_item text, p_size text)
returns int as $$
  select (kit_expo_stock(p_event_id, p_item, p_size)->>'free')::int
$$ language sql stable;

-- The editor's numbers: T-shirt sizes with a floor count or a box, kits, SUPERHERO BIBs.
create or replace function kit_support_stock(p_event_id uuid)
returns jsonb as $$
  select jsonb_build_object(
    'tshirt', coalesce((
      select jsonb_object_agg(s.size, kit_expo_stock(p_event_id, 'tshirt', s.size))
      from (select size from kit_stock where event_id = p_event_id and kind = 'tshirt' and size is not null
            union
            select size from kit_stock_boxes where event_id = p_event_id and item = 'tshirt' and status = 'stock') s),
      '{}'::jsonb),
    'kit', kit_expo_stock(p_event_id, 'kit', null),
    'superhero', kit_expo_stock(p_event_id, 'superhero', null),
    'corporateBoxes', not kit_corp_packing(p_event_id))
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 5. The support desk (choices I, K, P)
-- ---------------------------------------------------------------------------
create or replace function kit_support_kit_save(p_reg uuid, p_items jsonb, p_reason text, p_actor text)
returns jsonb as $$
declare
  r registrations;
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
  v_inc int;
  v_st jsonb;
  v_what text;
  v_diff text;
  v_note text;
  v_open boolean;
begin
  select * into r from registrations where id = p_reg for update;
  if not found then return kit_corp_no('Runner not found'); end if;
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
  if p_items is not null then
    v_msg := kit_support_check_items(p_reg, p_items);
    if v_msg is not null then return kit_corp_no(v_msg); end if;
  end if;

  -- Two support desks can't both take the last L.
  perform pg_advisory_xact_lock(hashtext('kit_support:' || r.event_id::text));
  v_old := kit_default_items(p_reg);
  v_usual := kit_usual_items(p_reg);
  v_new := case when p_items is null then v_usual else kit_kit_norm(p_items) end;

  -- Only what goes up is checked (M -> L checks L).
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
        || ' + boxes ' || (v_st->>'boxes') || ' − ' || (v_st->>'open') || ' for open orders); this kit needs '
        || s.inc || ' more');
    end if;
  end loop;

  if length(coalesce(v_reason, '')) > 200 then return kit_corp_no('The reason is at most 200 characters'); end if;

  -- The shortcuts (choice I): the usual kit is null; a swap of the one T-shirt's size sets tshirt_size.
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

create or replace function kit_support_remark_close(p_reg uuid, p_note text, p_actor text)
returns jsonb as $$
declare
  r registrations;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into r from registrations where id = p_reg for update;
  if not found then return kit_corp_no('Runner not found'); end if;
  if length(coalesce(v_note, '')) > 200 then return kit_corp_no('The note is at most 200 characters'); end if;
  if nullif(trim(coalesce(r.desk_remark, '')), '') is null or r.desk_remark_done_at is not null then
    return kit_corp_no('No open desk remark');
  end if;
  v_note := coalesce(v_note, 'No change needed');
  update registrations
  set desk_remark_done_by = p_actor, desk_remark_done_at = now(), desk_remark_done_note = v_note
  where id = p_reg;
  insert into kit_log (event_id, action, detail, actor)
  values (r.event_id, 'support', 'remark closed ' || r.registration_code || ': ' || v_note, p_actor);
  return jsonb_build_object('ok', true, 'message',
    case when r.kit_channel = 'corporate' then 'Remark closed'
         else 'Remark closed: send ' || r.full_name || ' to the desk' end);
end;
$$ language plpgsql;

-- The remarks list (choice P): open desk remarks (oldest set first), closed ones (newest closed first), then
-- runners with only a special remark (all). At most 500 rows. No mobiles.
create or replace function kit_support_remarks(p_event_id uuid, p_state text)
returns jsonb as $$
  with st as (select case when p_state in ('open', 'closed', 'all') then p_state else 'open' end s),
  r as (
    select g.*, c.name cat_name,
           nullif(trim(coalesce(g.desk_remark, '')), '') is not null has_desk,
           nullif(trim(coalesce(g.special_remark, '')), '') is not null has_special
    from registrations g left join ticket_categories c on c.id = g.ticket_category_id
    where g.event_id = p_event_id and g.payment_status = 'paid'
  ),
  f as (
    select r.*, case when r.has_desk and r.desk_remark_done_at is null then 0 when r.has_desk then 1 else 2 end grp
    from r, st
    where (r.has_desk or r.has_special)
      and case st.s when 'open' then r.has_desk and r.desk_remark_done_at is null
                    when 'closed' then r.has_desk and r.desk_remark_done_at is not null
                    else true end
  ),
  n as (
    select f.*, row_number() over (
      order by f.grp,
               case when f.grp = 0 then f.desk_remark_set_at end asc nulls last,
               case when f.grp = 1 then f.desk_remark_done_at end desc nulls last,
               case when f.grp = 2 then f.special_remark_set_at end asc nulls last,
               f.full_name, f.id) rn
    from f
  )
  select jsonb_build_object(
    'open', (select count(*) from r where has_desk and desk_remark_done_at is null),
    'closed', (select count(*) from r where has_desk and desk_remark_done_at is not null),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'code', n.registration_code, 'name', n.full_name, 'bib', n.bib_number, 'category', n.cat_name,
        'channel', n.kit_channel, 'company', n.kit_group,
        'desk', case when n.has_desk then jsonb_build_object(
                  'text', n.desk_remark, 'setBy', n.desk_remark_set_by, 'setAt', n.desk_remark_set_at,
                  'open', n.desk_remark_done_at is null, 'doneBy', n.desk_remark_done_by,
                  'doneAt', n.desk_remark_done_at, 'note', n.desk_remark_done_note) end,
        'special', case when n.has_special then jsonb_build_object(
                     'text', n.special_remark, 'done', n.special_remark_done_at is not null) end,
        'kit', kit_default_items(n.id),
        'savedKit', n.kit_items is not null,
        'collected', kit_reg_collected(n.id),
        'order', (select jsonb_build_object('id', o.id, 'code', o.code, 'status', o.status, 'station', o.station)
                  from kit_orders o
                  where o.event_id = p_event_id and o.status in ('picking', 'ready')
                    and (o.bags_by_runner ? n.id::text
                         or exists (select 1 from kit_order_lines l
                                    where l.order_id = o.id and l.registration_id = n.id and l.status <> 'cancelled')
                         or exists (select 1 from kit_order_runners x where x.order_id = o.id and x.registration_id = n.id))
                  order by o.created_at desc limit 1))
        order by n.rn)
      from n where n.rn <= 500), '[]'::jsonb))
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 6. T-shirt QR picking (choice B)
-- ---------------------------------------------------------------------------
create or replace function kit_expo_scan(p_task uuid, p_code text, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_task kit_tasks;
  v_mine boolean;
  v_order kit_orders;
  v_label text;
  v_size text;
  v_line uuid;
  v_done int;
  v_all int;
  v_next text;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  if v_task.kind <> 'tshirt'
     or exists (select 1 from kit_pigeonholes where event_id = v_order.event_id and upper(label) = v_code) then
    return kit_task_scan(p_task, p_code, p_email);
  end if;
  v_mine := coalesce(
    (select email from kit_pickers where id = v_task.picker_id) = lower(trim(coalesce(p_email, ''))), false);
  if v_task.status <> 'accepted' or not v_mine then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;

  if v_code like 'TS-%' then
    return jsonb_build_object('ok', false, 'result', 'bin-label', 'message', 'Scan the shirt''s QR, not the bin label',
      'hint', 'Each shirt has a QR on its tag.');
  end if;

  select size into v_size from kit_tshirt_codes where event_id = v_order.event_id and code = v_code;
  if v_size is null then
    return jsonb_build_object('ok', false, 'result', 'unknown-shirt',
      'message', 'Unknown T-shirt code: learn it in Stock & desks', 'hint', 'Put it back and tell the supervisor.');
  end if;

  select id into v_line from kit_order_lines
  where task_id = p_task and status = 'pending' and picked_at is null and size = v_size
  order by id limit 1 for update;
  if v_line is null then
    return jsonb_build_object('ok', false, 'result', 'not-needed', 'message', 'This order needs no more size ' || v_size,
      'hint', 'Put it back.');
  end if;
  -- The 0037 trigger takes it off TS-<size>.
  update kit_order_lines set picked_at = now(), opened_at = coalesce(opened_at, now()) where id = v_line;

  select count(*) filter (where picked_at is not null), count(*) into v_done, v_all
  from kit_order_lines where task_id = p_task and status = 'pending' and size = v_size;
  select size into v_next from kit_order_lines
  where task_id = p_task and status = 'pending' and picked_at is null
  order by (size = v_size) desc, kit_size_rank(size) limit 1;

  return jsonb_build_object('ok', true, 'result', 'shirt', 'size', v_size,
    'message', 'Size ' || v_size || ': ' || v_done || ' of ' || v_all || ' picked',
    'hint', case when v_next is null then 'All picked: scan pigeonhole ' || v_label || '.'
                 when v_next = v_size then 'Next: another size ' || v_size
                 else 'Next: size ' || v_next end);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 7. Refills from stock boxes (choices D, E, F)
-- ---------------------------------------------------------------------------
-- Up to 3 boxes that may refill a floor code: an open one first (least left), then the newest put away.
create or replace function kit_refill_sources(p_event_id uuid, p_floor text)
returns jsonb as $$
  with f as (
    select case kind when 'tshirt' then 'tshirt' when 'bag' then 'kit' else 'superhero' end item,
           case when kind = 'tshirt' then size end size
    from kit_stock where event_id = p_event_id and code = upper(trim(coalesce(p_floor, '')))
  ),
  b as (
    select sb.code, sb.qty_left, sb.qty_left < sb.qty_in opened, sb.for_expo, sb.put_away_at, l.name loc
    from f join kit_stock_boxes sb
      on sb.event_id = p_event_id and sb.item = f.item and sb.size is not distinct from f.size
    join kit_locations l on l.id = sb.location_id
    where sb.status = 'stock' and sb.qty_left > 0
      and (sb.for_expo or not kit_corp_packing(p_event_id))
    order by sb.qty_left < sb.qty_in desc,
             case when sb.qty_left < sb.qty_in then sb.qty_left end asc nulls last,
             sb.put_away_at desc nulls last, sb.code desc
    limit 3
  )
  select coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'qty', b.qty_left, 'location', b.loc,
                                               'open', b.opened, 'retail', b.for_expo)
                            order by b.opened desc, case when b.opened then b.qty_left end asc nulls last,
                                     b.put_away_at desc nulls last, b.code desc), '[]'::jsonb)
  from b
$$ language sql stable;

create or replace function kit_refill_box(p_event_id uuid, p_box text, p_to text, p_qty int, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_box, '')));
  v_to text := upper(trim(coalesce(p_to, '')));
  v_email text := lower(trim(coalesce(p_email, '')));
  b kit_stock_boxes;
  v_floor text;
  v_count int;
  v_alert boolean;
begin
  select * into b from kit_stock_boxes where event_id = p_event_id and code = v_code for update;
  if not found then return kit_corp_no('Unknown stock box ' || v_code); end if;
  if b.item not in ('tshirt', 'kit', 'superhero') then
    return kit_corp_no(b.code || ' holds '
      || case when b.item = 'clip' then 'Bib clip sets' else kit_inv_item_name(b.item) || 's' end
      || ': only T-shirt, kit and SUPERHERO BIB boxes refill the floor');
  end if;
  if b.location_id is null then return kit_corp_no(b.code || ' isn''t put away yet: put it away first'); end if;
  if b.status <> 'stock' or b.qty_left <= 0 then return kit_corp_no(b.code || ' is empty'); end if;
  if not b.for_expo and kit_corp_packing(p_event_id) then
    return kit_corp_no(b.code
      || ' is Corporate stock: refills take Retail boxes until every corporate order is packed');
  end if;

  if b.item = 'tshirt' then
    v_floor := 'TS-' || b.size;
    if not exists (select 1 from kit_stock where event_id = p_event_id and code = v_floor) then
      return kit_corp_no('No floor count ' || v_floor || ' yet: an admin sets up the desks in Stock & desks');
    end if;
  elsif b.item = 'kit' then
    if v_to = '' then return kit_corp_no('Scan the desk''s kit stack (BAG-A)'); end if;
    if not exists (select 1 from kit_stock where event_id = p_event_id and code = v_to and kind = 'bag') then
      return kit_corp_no(v_to || ' isn''t a desk''s kit stack');
    end if;
    v_floor := v_to;
  else
    if v_to = '' then return kit_corp_no('Scan the desk''s SUPERHERO stack (KID-A)'); end if;
    if not exists (select 1 from kit_stock where event_id = p_event_id and code = v_to and kind = 'superhero') then
      return kit_corp_no(v_to || ' isn''t a desk''s SUPERHERO stack');
    end if;
    v_floor := v_to;
  end if;
  if p_qty is null or p_qty < 1 then return kit_corp_no('Type how many'); end if;
  if p_qty > b.qty_left then return kit_corp_no(b.code || ' has only ' || b.qty_left || ' left'); end if;

  update kit_stock_boxes
  set qty_left = qty_left - p_qty, status = case when qty_left - p_qty = 0 then 'empty' else status end
  where id = b.id;
  update kit_stock set count = count + p_qty, updated_at = now()
  where event_id = p_event_id and code = v_floor
  returning count into v_count;
  v_alert := kit_stock_check(p_event_id, v_floor, v_email, true);
  insert into kit_refills (event_id, stock_box_id, floor_code, qty, refilled_by)
  values (p_event_id, b.id, v_floor, p_qty, v_email);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, b.code, 'stock', 'refill ' || v_floor || ' +' || p_qty || ' from ' || b.code || ' = ' || v_count,
          v_email);

  return jsonb_build_object('ok', true, 'message', v_floor || ' +' || p_qty || ' from ' || b.code || ': now ' || v_count,
    'floor', v_floor, 'count', v_count, 'alertOpen', coalesce(v_alert, false), 'boxLeft', b.qty_left - p_qty);
end;
$$ language plpgsql;

-- The person's last refill, within 15 minutes.
create or replace function kit_refill_undo(p_event_id uuid, p_email text)
returns jsonb as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  f kit_refills;
  v_box text;
  v_count int;
begin
  select * into f from kit_refills
  where event_id = p_event_id and refilled_by = v_email and undone_at is null
    and refilled_at > clock_timestamp() - interval '15 minutes'
  order by refilled_at desc, id desc limit 1
  for update;
  if not found then return kit_corp_no('Nothing to undo'); end if;

  select count into v_count from kit_stock where event_id = p_event_id and code = f.floor_code for update;
  if coalesce(v_count, 0) < f.qty then
    return kit_corp_no(f.floor_code || ' has only ' || coalesce(v_count, 0)
      || ' now: an admin corrects the counts in Stock & desks');
  end if;

  update kit_stock_boxes set qty_left = qty_left + f.qty, status = 'stock' where id = f.stock_box_id
  returning code into v_box;
  update kit_stock set count = count - f.qty, updated_at = now()
  where event_id = p_event_id and code = f.floor_code
  returning count into v_count;
  perform kit_stock_check(p_event_id, f.floor_code, v_email);
  update kit_refills set undone_by = v_email, undone_at = now() where id = f.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_box, 'stock',
          'refill undone ' || f.floor_code || ' -' || f.qty || ' back to ' || v_box || ' = ' || v_count, v_email);

  return jsonb_build_object('ok', true, 'floor', f.floor_code, 'count', v_count,
    'message', 'Undone: ' || f.qty || ' back in ' || v_box || '. ' || f.floor_code || ' now ' || v_count);
end;
$$ language plpgsql;

-- Replaced (choice F): 0050's, plus what refills (not undone) moved to the floor from boxes of the item and size.
create or replace function kit_retail_have(p_event_id uuid, p_item text, p_size text) returns int as $$
  select (coalesce((select sum(qty_left) from kit_stock_boxes
                    where event_id = p_event_id and item = p_item and size is not distinct from p_size
                      and for_expo and status = 'stock'), 0)
        + coalesce((select sum(l.qty) from kit_kit_build_lines l join kit_kit_builds b on b.id = l.build_id
                    where b.event_id = p_event_id and l.item = p_item and p_size is null), 0)
        + coalesce((select sum(f.qty) from kit_refills f join kit_stock_boxes b on b.id = f.stock_box_id
                    where f.event_id = p_event_id and f.undone_at is null
                      and b.item = p_item and b.size is not distinct from p_size), 0))::int
$$ language sql stable;

-- Replaced: 0050's, with a refill also counting as opened.
create or replace function kit_stock_box_retail(p_event_id uuid, p_box text, p_retail boolean, p_admin text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_box, '')));
  v_to boolean := coalesce(p_retail, false);
  b kit_stock_boxes;
  v_need int;
begin
  select * into b from kit_stock_boxes where event_id = p_event_id and code = v_code for update;
  if not found then return kit_corp_no('Unknown stock box ' || v_code); end if;
  if b.item = 'kit' then return kit_corp_no('Kit boxes are always Retail'); end if;
  if b.status <> 'stock' then return kit_corp_no(b.code || ' isn''t stock any more'); end if;
  if exists (select 1 from kit_box_lines where stock_box_id = b.id)
     or exists (select 1 from kit_kit_build_lines where stock_box_id = b.id)
     or exists (select 1 from kit_boxes where source_id = b.id and status = 'open')
     or exists (select 1 from kit_kit_builds where source_id = b.id and status = 'open')
     or exists (select 1 from kit_refills where stock_box_id = b.id and undone_at is null) then
    return kit_corp_no(b.code || ' is already open: only an unopened box moves between Retail and Corporate');
  end if;
  if b.for_expo = v_to then
    return jsonb_build_object('ok', true, 'message',
      b.code || ' is already ' || case when v_to then 'Retail' else 'Corporate' end);
  end if;

  update kit_stock_boxes set for_expo = v_to where id = b.id;
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, b.code, 'retail',
          case when v_to then 'Corporate → Retail' else 'Retail → Corporate' end, p_admin);
  select n.need into v_need from kit_retail_need(p_event_id) n
  where n.item = b.item and n.size is not distinct from b.size;
  return jsonb_build_object('ok', true, 'retail', v_to, 'message',
    b.code || ' is ' || case when v_to then 'Retail' else 'Corporate' end || ' now: reprint its label. Retail '
    || kit_inv_item_name(b.item) || coalesce(' ' || b.size, '') || ': '
    || kit_n(kit_retail_have(p_event_id, b.item, b.size)) || ' of ' || kit_n(coalesce(v_need, 0)) || ' needed');
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 8. SUPERHERO BIBs on a corporate order (choice L)
-- ---------------------------------------------------------------------------
create or replace function kit_corp_heroes(p_order uuid, p_qty int, p_actor text)
returns jsonb as $$
declare
  v_order kit_orders;
  v_old int;
  v_packed int;
  v_task uuid;
  v_new boolean := false;
  v_left int;
  n record;
  t kit_tasks;
  v_msg text;
  v_status text;
begin
  select * into v_order from kit_orders where id = p_order for update;
  if not found or v_order.kind <> 'corporate' then return kit_corp_no('Not a corporate order'); end if;
  if v_order.status = 'cancelled' then return kit_corp_no(v_order.code || ' is cancelled'); end if;
  if p_qty is null or p_qty not between 0 and 1000 then return kit_corp_no('SUPERHERO BIBs: 0 to 1000'); end if;

  v_old := kit_corp_due(p_order, 'superhero', null);
  if p_qty = v_old then
    return jsonb_build_object('ok', true, 'message', v_order.code || ' already has ' || p_qty
      || case when p_qty = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end);
  end if;
  v_packed := kit_corp_packed(p_order, 'superhero', null);
  if p_qty < v_packed then
    return kit_corp_no(v_order.code || ' has ' || v_packed
      || case when v_packed = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end
      || ' packed: ' || v_packed || ' is the least');
  end if;

  v_msg := v_order.code || ': ' || v_old || ' → ' || p_qty
    || case when p_qty = 1 then ' SUPERHERO BIB' else ' SUPERHERO BIBs' end;

  if p_qty > v_old then
    -- Up: the open SUPERHERO task takes it, else a new one; the order back to packing (as a top-up).
    select id into v_task from kit_tasks
    where order_id = p_order and kind = 'superhero' and status in ('queued', 'offered', 'accepted')
    order by queued_at, id limit 1 for update;
    if v_task is null then
      insert into kit_tasks (order_id, kind) values (p_order, 'superhero') returning id into v_task;
      v_new := true;
    end if;
    insert into kit_order_needs (order_id, item, qty, source, created_by, created_at)
    values (p_order, 'superhero', p_qty - v_old, 'edit', p_actor, clock_timestamp());
    update kit_orders set status = 'picking', ready_at = null
    where id = p_order and status in ('ready', 'fulfilled');
    v_msg := v_msg || '. ' || (p_qty - v_old) || ' to pack: '
      || case when v_new then 'a new SUPERHERO BIB task' else 'added to the open SUPERHERO BIB task' end;
  else
    -- Down: the newest needs first.
    v_left := v_old - p_qty;
    for n in
      select id, qty from kit_order_needs
      where order_id = p_order and item = 'superhero'
      order by created_at desc, id desc
      for update
    loop
      exit when v_left = 0;
      if n.qty <= v_left then
        delete from kit_order_needs where id = n.id;
        v_left := v_left - n.qty;
      else
        update kit_order_needs set qty = qty - v_left where id = n.id;
        v_left := 0;
      end if;
    end loop;

    -- A task left with nothing to pack: cancelled when nobody has it yet, finished when all is packed and dropped.
    if v_packed >= p_qty then
      for t in
        select * from kit_tasks
        where order_id = p_order and kind = 'superhero' and status in ('queued', 'offered', 'accepted')
        order by queued_at, id
        for update
      loop
        if t.status in ('queued', 'offered') then
          update kit_pickers set current_task_id = null, free_since = now() where current_task_id = t.id;
          update kit_tasks set status = 'cancelled', picker_id = null, offer_expires_at = null where id = t.id;
          v_msg := v_msg || '. The SUPERHERO BIB task is cancelled: nothing left to pack';
        elsif kit_corp_task_finish(t.id, p_actor) then
          v_msg := v_msg || '. The SUPERHERO BIB task is done';
        end if;
      end loop;
      update kit_orders set status = 'ready', ready_at = now()
      where id = p_order and status = 'picking'
        and not exists (select 1 from kit_tasks k where k.order_id = p_order and k.status not in ('done', 'cancelled'));
      if found then
        insert into kit_log (event_id, action, detail, actor)
        values (v_order.event_id, 'order_ready', v_order.code || ' for ' || v_order.kit_group, p_actor);
      end if;
      select status into v_status from kit_orders where id = p_order;
      if v_status = 'ready' and v_order.status = 'picking' then
        v_msg := v_msg || '. The order is ready';
      end if;
    end if;
  end if;

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'corp-heroes', v_order.code || ' ' || v_order.kit_group || ': ' || v_old || ' → ' || p_qty,
          p_actor);
  perform kit_dispatch(v_order.event_id);
  return jsonb_build_object('ok', true, 'message', v_msg, 'due', p_qty, 'packed', v_packed, 'taskId', v_task,
    'newTask', v_new);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 9. Open desk remarks, rights
-- ---------------------------------------------------------------------------
do $$
declare
  v_n int;
begin
  select count(*) into v_n from registrations
  where payment_status = 'paid' and nullif(trim(coalesce(desk_remark, '')), '') is not null
    and desk_remark_done_at is null;
  raise notice '0051: % desk remarks are open: those runners go to the support desk', v_n;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_desk_remark_reopen()',
    'kit_usual_items(uuid)',
    'kit_kit_norm(jsonb)',
    'kit_default_items(uuid)',
    'kit_kit_text(jsonb)',
    'kit_kit_diff(jsonb, jsonb)',
    'kit_support_check_items(uuid, jsonb)',
    'kit_order_blocker(uuid)',
    'kit_desk_order(uuid, uuid[], text, text)',
    'kit_corp_packing(uuid)',
    'kit_expo_stock(uuid, text, text)',
    'kit_expo_available(uuid, text, text)',
    'kit_support_stock(uuid)',
    'kit_support_kit_save(uuid, jsonb, text, text)',
    'kit_support_remark_close(uuid, text, text)',
    'kit_support_remarks(uuid, text)',
    'kit_expo_scan(uuid, text, text)',
    'kit_refill_sources(uuid, text)',
    'kit_refill_box(uuid, text, text, int, text)',
    'kit_refill_undo(uuid, text)',
    'kit_retail_have(uuid, text, text)',
    'kit_stock_box_retail(uuid, text, boolean, text)',
    'kit_corp_heroes(uuid, int, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
