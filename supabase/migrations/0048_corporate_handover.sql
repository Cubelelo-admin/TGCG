-- Corporate handover, Part 3 of 4 (docs/inventory-and-corporate-orders-design.md; plan: ...-plan-part3.md).
--
-- The handover desk hands each company its order boxes from its zones, in parts. A short the rep counts is
-- recorded; an admin turns it into a top-up (or closes it). When the order's last box goes out, every runner in the
-- order is collected and the order is fulfilled.
--
--   kit_handovers         order_id (null for the old group-box rows).
--   kit_order_shorts      new: item, size, quantity, note; open, topped up or closed.
--   kit_order_needs       short_id: a top-up need names its short.
--   kit_corp_handover     new (choice A: kit_handover, both signatures, and kit_override_code stay, unused).
--                         A part is every box of the order waiting in a zone (staged) right now (choice B). While a
--                         task of the order isn't done, it first answers result 'part' and changes nothing. The
--                         receiver, code and photo checks are 0045's. The part that leaves a ready order with every
--                         box out fulfils it and checks in its runners (choice G).
--   kit_corp_override_code  new: 0042's override code for a company with an order still to go out (choice P).
--   kit_corp_short_report / kit_corp_topup / kit_corp_short_close   new (choices I, J, K, L, M). No BIB shorts. A
--                         top-up goes into the open task of its item, or a new task; the order goes back to picking.
--   kit_reg_collected     replaced: also true once the runner's order was ever fulfilled (choice H).
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables and columns
-- ---------------------------------------------------------------------------
alter table kit_handovers add column if not exists order_id uuid references kit_orders (id);
create index if not exists kit_handovers_order_idx on kit_handovers (order_id) where order_id is not null;

create table if not exists kit_order_shorts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references kit_orders (id) on delete cascade,
  item text not null check (item in ('tshirt', 'bag', 'bottle', 'napkin', 'clip')),   -- no BIB (choice I)
  size text check (size in ('XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL')),
  qty int not null check (qty > 0),
  note text check (char_length(note) <= 200),
  source text not null check (source in ('desk', 'admin')),
  reported_by text,
  reported_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'topped_up', 'closed')),
  task_id uuid references kit_tasks (id),            -- the task the top-up went into
  topped_up_by text,
  topped_up_at timestamptz,
  closed_reason text,
  closed_by text,
  closed_at timestamptz,
  check ((item = 'tshirt') = (size is not null)),
  check ((status = 'topped_up') = (task_id is not null)),
  check (status <> 'closed' or char_length(closed_reason) >= 3)
);
create index if not exists kit_order_shorts_order_idx on kit_order_shorts (order_id);
alter table kit_order_shorts enable row level security;

-- A top-up need names its short. 0047's unique index covers source 'order' only, so top-ups can repeat.
alter table kit_order_needs add column if not exists short_id uuid references kit_order_shorts (id);
alter table kit_order_needs drop constraint if exists kit_order_needs_short_check;
alter table kit_order_needs add constraint kit_order_needs_short_check check ((source = 'topup') = (short_id is not null));

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------
-- What of an item has reached the desk: lines of the order's boxes in a zone or handed over (size null = every size).
create or replace function kit_corp_reached(p_order uuid, p_item text, p_size text) returns int as $$
  select coalesce(sum(l.qty), 0)::int
  from kit_box_lines l join kit_boxes b on b.id = l.box_id
  where b.order_id = p_order and b.status in ('staged', 'handed_over')
    and l.item = p_item and (p_size is null or l.size = p_size)
$$ language sql stable;

-- The items of the order's tasks still open, by name, in Part 2's item order (null = none).
create or replace function kit_corp_to_come(p_order uuid) returns text as $$
  select string_agg(kit_inv_item_name(kind), ', '
                    order by array_position(array['tshirt', 'bib', 'bottle', 'bag', 'napkin', 'clip'], kind))
  from (select distinct kind from kit_tasks where order_id = p_order and status not in ('done', 'cancelled')) k
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 3. Handover (choices A, B, G)
-- ---------------------------------------------------------------------------
create or replace function kit_corp_handover(
  p_order uuid, p_receiver_id uuid, p_code_id uuid, p_photo_path text, p_codes text[], p_actor text,
  p_confirm_part boolean
) returns jsonb as $$
declare
  v_order kit_orders;
  v_expected text[];
  v_given text[];
  v_part int;
  v_zones text;
  v_to_come text;
  v_to_come_keys jsonb;
  v_rcv kit_group_receivers%rowtype;
  v_code kit_handover_codes%rowtype;
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_id uuid;
  v_boxes_text text;
  v_fulfilled boolean := false;
  v_new int := 0;
  v_runners int;
  v_message text;
begin
  select * into v_order from kit_orders where id = p_order and kind = 'corporate' for update;
  if not found then return kit_corp_no('Order not found'); end if;
  perform 1 from kit_boxes where order_id = v_order.id for update;

  -- This part: every box of the order waiting in a zone.
  select array_agg(code order by code) into v_expected
  from kit_boxes where order_id = v_order.id and status = 'staged';
  if v_expected is null then
    if v_order.status = 'fulfilled' then return kit_corp_no(v_order.kit_group || ' is already handed over'); end if;
    return kit_corp_no('No box of ' || v_order.kit_group || ' is in a zone yet');
  end if;
  v_part := array_length(v_expected, 1);
  v_boxes_text := v_part || case when v_part = 1 then ' box' else ' boxes' end;

  select array_agg(distinct upper(trim(c)) order by upper(trim(c))) into v_given
  from unnest(p_codes) c where nullif(trim(c), '') is not null;
  if v_given is distinct from v_expected then
    select string_agg(code, ', ' order by kit_corp_zone_num(code), code) into v_zones
    from (select distinct z.code from kit_boxes b join kit_zones z on z.id = b.zone_id
          where b.order_id = v_order.id and b.status = 'staged') x;
    return kit_corp_no('Scanned boxes don''t match: scan every box of ' || v_order.kit_group || ' waiting in '
      || coalesce(v_zones, '?') || ' out');
  end if;

  -- Still to come: the items of tasks not done. Only a task that isn't done can bring more boxes (0047).
  v_to_come := kit_corp_to_come(v_order.id);
  if v_to_come is not null and not coalesce(p_confirm_part, false) then
    select coalesce(jsonb_agg(kind order by array_position(array['tshirt', 'bib', 'bottle', 'bag', 'napkin', 'clip'], kind)),
                    '[]'::jsonb)
    into v_to_come_keys
    from (select distinct kind from kit_tasks where order_id = v_order.id and status not in ('done', 'cancelled')) k;
    return jsonb_build_object('ok', false, 'result', 'part', 'staged', v_part, 'toCome', v_to_come_keys,
      'message', 'Still to come: ' || v_to_come || '. Hand over '
        || case when v_part = 1 then 'this box' else 'these ' || v_part || ' boxes' end || ' now?');
  end if;

  -- The receiver: one of the company's authorised receivers.
  select * into v_rcv from kit_group_receivers
  where id = p_receiver_id and event_id = v_order.event_id and kit_group = v_order.kit_group;
  if v_rcv.id is null then
    return kit_corp_no('Pick an authorised receiver of ' || v_order.kit_group);
  end if;

  -- The code: 0045's checks. Locked, so two taps on Sign off can't both use it. Each part needs its own code.
  select * into v_code from kit_handover_codes
  where id = p_code_id and event_id = v_order.event_id and kit_group = v_order.kit_group
  for update;
  if v_code.id is null or v_code.verified_at is null then
    return kit_corp_no('Verify the WhatsApp code first');
  end if;
  if v_code.kind = 'otp' and v_code.receiver_id is distinct from v_rcv.id then
    return kit_corp_no('This code was sent to a different receiver: send a new one');
  end if;
  if v_code.handover_id is not null then
    return kit_corp_no('This code was already used for a handover');
  end if;
  if v_code.verified_at < now() - interval '15 minutes' then
    return kit_corp_no('The code was verified more than 15 minutes ago: send a new one');
  end if;

  -- The photo: uploaded by /api/admin/kit/handover-photo as <event_id>/<uuid>.jpg, used once.
  if v_photo is null then
    return kit_corp_no('Take a photo of the receiver with the boxes');
  end if;
  if v_photo !~ ('^' || v_order.event_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
     or exists (select 1 from kit_handovers where photo_path = v_photo) then
    return kit_corp_no('The photo upload wasn''t recognised: take it again');
  end if;

  insert into kit_handovers (event_id, kit_group, receiver_name, receiver_mobile, box_count, handed_by,
                             receiver_id, verified_by, code_id, photo_path, order_id)
  values (v_order.event_id, v_order.kit_group, v_rcv.name, v_rcv.mobile, v_part, p_actor,
          v_rcv.id, v_code.kind, v_code.id, v_photo, v_order.id)
  returning id into v_id;

  update kit_handover_codes set handover_id = v_id where id = v_code.id;

  update kit_boxes set status = 'handed_over', handed_over_at = now(), handover_id = v_id
  where order_id = v_order.id and code = any(v_expected);

  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'handover',
    v_order.code || ' ' || v_order.kit_group || ' → ' || v_rcv.name || ' (' || v_rcv.mobile || ') · ' || v_boxes_text
      || case when v_to_come is not null then ' · part: ' || v_to_come || ' to come' else '' end
      || case when v_code.kind = 'otp' then ' · OTP'
              else ' · admin override (' || coalesce(v_code.created_by, '?') || ': ' || v_code.reason || ')' end
      || ' · photo',
    p_actor);

  -- Collected (choice G): the order is ready (every task done) and no box of it is left to go out.
  select count(*) into v_runners from kit_order_runners where order_id = v_order.id;
  if v_order.status = 'ready'
     and not exists (select 1 from kit_boxes where order_id = v_order.id and status <> 'handed_over') then
    v_fulfilled := true;
    update kit_orders set status = 'fulfilled', fulfilled_at = coalesce(fulfilled_at, now()), fulfilled_by = p_actor
    where id = v_order.id;
    update registrations set checked_in = true, checked_in_at = now()
    where checked_in is not true
      and id in (select registration_id from kit_order_runners where order_id = v_order.id);
    get diagnostics v_new = row_count;
    insert into kit_log (event_id, action, detail, actor)
    values (v_order.event_id, 'order_fulfilled',
      v_order.code || ' for ' || v_order.kit_group || ': ' || v_runners
        || case when v_runners = 1 then ' runner' else ' runners' end || ' collected',
      p_actor);
  end if;

  v_message := 'Handed over: ' || v_boxes_text || case
    when v_fulfilled then '. ' || v_order.kit_group || ' is complete: ' || v_runners
      || case when v_runners = 1 then ' runner' else ' runners' end || ' collected'
    when v_to_come is not null then ' · still to come: ' || v_to_come
    else '' end;

  return jsonb_build_object('ok', true, 'message', v_message,
    'result', case when v_fulfilled then 'fulfilled' when v_to_come is not null then 'part_done' else 'done' end,
    'handoverId', v_id, 'boxes', v_part, 'fulfilled', v_fulfilled, 'runners', v_new,
    'receiverName', v_rcv.name, 'verifiedBy', v_code.kind);
end;
$$ language plpgsql;

-- 0042's override code, for a company with an order still to go out (choice P).
create or replace function kit_corp_override_code(
  p_event_id uuid, p_group text, p_code_hash text, p_reason text, p_admin text
) returns jsonb as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_order kit_orders;
  v_id uuid;
begin
  if char_length(v_reason) < 3 then
    return kit_corp_no('Enter a reason (at least 3 characters)');
  end if;
  select * into v_order from kit_orders where event_id = p_event_id and kind = 'corporate' and kit_group = p_group;
  if not found then return kit_corp_no(coalesce(p_group, '') || ' has no order yet'); end if;
  if v_order.status = 'fulfilled'
     and not exists (select 1 from kit_boxes where order_id = v_order.id and status <> 'handed_over') then
    return kit_corp_no(v_order.kit_group || ' is already handed over');
  end if;

  insert into kit_handover_codes (event_id, kit_group, kind, code_hash, expires_at, reason, created_by)
  values (p_event_id, v_order.kit_group, 'override', p_code_hash, now() + interval '15 minutes', left(v_reason, 200),
          p_admin)
  returning id into v_id;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'override_code', v_order.kit_group || ': ' || left(v_reason, 200), p_admin);

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Shorts and top-ups (choices I, J, K, L, M)
-- ---------------------------------------------------------------------------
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
  if v_item = 'bib' then return kit_corp_no('A missing BIB is sorted at the exceptions desk at the expo'); end if;
  if v_item not in ('tshirt', 'bag', 'bottle', 'napkin', 'clip') then return kit_corp_no('Unknown item'); end if;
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

-- Why this short can't take a top-up or be closed (null = fine). The caller locks it.
create or replace function kit_corp_short_check(p_short kit_order_shorts) returns text as $$
  select case
    when p_short.id is null then 'Short not found'
    when p_short.status = 'topped_up' then 'This short already has a top-up'
    when p_short.status = 'closed' then 'This short is closed'
  end
$$ language sql immutable;

create or replace function kit_corp_topup(p_short uuid, p_admin text) returns jsonb as $$
declare
  v_order kit_orders;
  v_short kit_order_shorts;
  v_msg text;
  v_task uuid;
  v_new boolean := false;
  v_what text;
  v_name text;
begin
  select o.* into v_order from kit_orders o join kit_order_shorts s on s.order_id = o.id where s.id = p_short
  for update of o;
  select * into v_short from kit_order_shorts where id = p_short for update;
  v_msg := kit_corp_short_check(v_short);
  if v_msg is not null then return kit_corp_no(v_msg); end if;

  -- The order's open task of this item takes it (choice M); otherwise a new task.
  select id into v_task from kit_tasks
  where order_id = v_order.id and kind = v_short.item and status in ('queued', 'offered', 'accepted')
  order by queued_at, id limit 1 for update;
  if v_task is null then
    insert into kit_tasks (order_id, kind) values (v_order.id, v_short.item) returning id into v_task;
    v_new := true;
  end if;

  insert into kit_order_needs (order_id, item, size, qty, source, short_id, created_by)
  values (v_order.id, v_short.item, v_short.size, v_short.qty, 'topup', v_short.id, p_admin);

  update kit_order_shorts set status = 'topped_up', task_id = v_task, topped_up_by = p_admin, topped_up_at = now()
  where id = v_short.id;

  -- Back to packing (spec 8: "in progress"). fulfilled_at stays: the runners stay collected (choice H).
  update kit_orders set status = 'picking', ready_at = null
  where id = v_order.id and status in ('ready', 'fulfilled');

  v_what := kit_corp_what(v_short.item, v_short.size, v_short.qty);
  v_name := kit_inv_item_name(v_short.item);
  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'topup',
    v_order.code || ' ' || v_order.kit_group || ': ' || v_what || case when v_new then ' (new task)' else '' end,
    p_admin);
  perform kit_dispatch(v_order.event_id);

  return jsonb_build_object('ok', true, 'taskId', v_task, 'newTask', v_new,
    'message', 'Top-up made: ' || v_what || ' for ' || v_order.kit_group || ': '
      || case when v_new then 'a new ' || v_name || ' task' else 'added to the open ' || v_name || ' task' end);
end;
$$ language plpgsql;

create or replace function kit_corp_short_close(p_short uuid, p_reason text, p_admin text) returns jsonb as $$
declare
  v_reason text := left(trim(coalesce(p_reason, '')), 200);
  v_order kit_orders;
  v_short kit_order_shorts;
  v_msg text;
  v_what text;
begin
  if char_length(v_reason) < 3 then
    return kit_corp_no('Enter a reason (at least 3 characters)');
  end if;
  select o.* into v_order from kit_orders o join kit_order_shorts s on s.order_id = o.id where s.id = p_short
  for update of o;
  select * into v_short from kit_order_shorts where id = p_short for update;
  v_msg := kit_corp_short_check(v_short);
  if v_msg is not null then return kit_corp_no(v_msg); end if;

  update kit_order_shorts set status = 'closed', closed_reason = v_reason, closed_by = p_admin, closed_at = now()
  where id = v_short.id;

  v_what := kit_corp_what(v_short.item, v_short.size, v_short.qty);
  insert into kit_log (event_id, action, detail, actor)
  values (v_order.event_id, 'short-close', v_order.code || ' ' || v_order.kit_group || ': ' || v_what || ' · ' || v_reason,
          p_admin);

  return jsonb_build_object('ok', true, 'message', 'Short closed: ' || v_what || ' for ' || v_order.kit_group);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 5. Has this runner's kit been handed over? (0041, plus corporate orders ever fulfilled: choice H)
-- ---------------------------------------------------------------------------
create or replace function kit_reg_collected(p_reg uuid)
returns boolean as $$
  select exists (
    select 1 from kit_order_lines l join kit_orders o on o.id = l.order_id
    where l.registration_id = p_reg and l.status <> 'cancelled' and o.status = 'fulfilled'
  ) or exists (
    select 1 from kit_orders o where o.status = 'fulfilled' and o.bags_by_runner ? p_reg::text
  ) or exists (
    select 1 from kit_boxes b
    where b.registration_id = p_reg and b.kind = 'expo_bag' and b.status = 'collected'
  ) or exists (
    select 1 from kit_items i join kit_boxes b on b.id = i.box_id
    where i.registration_id = p_reg and b.kind = 'group_box' and b.status = 'handed_over'
  ) or exists (
    select 1 from kit_order_runners x join kit_orders o on o.id = x.order_id
    where x.registration_id = p_reg and o.fulfilled_at is not null
  )
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 6. Lock the functions down to the service role
-- ---------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_corp_reached(uuid, text, text)',
    'kit_corp_to_come(uuid)',
    'kit_corp_handover(uuid, uuid, uuid, text, text[], text, boolean)',
    'kit_corp_override_code(uuid, text, text, text, text)',
    'kit_corp_short_report(uuid, text, text, int, text, text, text)',
    'kit_corp_short_check(kit_order_shorts)',
    'kit_corp_topup(uuid, text)',
    'kit_corp_short_close(uuid, text, text)',
    'kit_reg_collected(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
