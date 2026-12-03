-- Corporate group boxes follow the kit ticks (found in the 0042 production check, 3 Dec 2026).
--
-- 0038 gave every registration three ticks, kit_bib / kit_tshirt / kit_bag, and the expo orders follow them
-- through kit_default_items. Corporate group boxes never did: kit_add_items (0025) always packed a T-shirt,
-- even with no size (an item "TS-?" no scan can fill, so the box never turns Ready and the company can't be
-- handed over), and packed a BIB / T-shirt / pack even when the tick was off.
--
--   kit_add_items       replaced: same arguments; a BIB only if kit_bib (and a real BIB), a T-shirt only if
--                       kit_tshirt and a size, a pack only if kit_bag (and not a child). The same rule as
--                       kit_default_items.
--   kit_generate_boxes  replaced: a runner with nothing to collect (all three off) is not boxed.
--   kit_handover        replaced (0042 version, one change): such a runner doesn't count as "in no box".
--   tidy-up             open group boxes lose every unscanned item the rule no longer gives. A box left with
--                       no items is removed; one left with every item scanned turns Ready. Logged.
--
-- Limits (unchanged): a size or tick changed AFTER boxing doesn't change the box; Reset boxes (unscanned
-- boxes) and Generate again. Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. What goes into a group box
-- ---------------------------------------------------------------------------
create or replace function kit_add_items(p_box uuid, p_reg uuid, p_bib text, p_size text)
returns void as $$
declare
  r registrations;
begin
  select * into r from registrations where id = p_reg;
  -- Child Runner ("SUPERHERO") has no BIB and no adult accessory pack.
  if r.kit_bib and p_bib is not null and p_bib <> 'SUPERHERO' then
    insert into kit_items (box_id, registration_id, kind) values (p_box, p_reg, 'bib');
  end if;
  if r.kit_tshirt and nullif(trim(coalesce(p_size, '')), '') is not null then
    insert into kit_items (box_id, registration_id, kind, size) values (p_box, p_reg, 'tshirt', upper(trim(p_size)));
  end if;
  if r.kit_bag and p_bib is distinct from 'SUPERHERO' then
    insert into kit_items (box_id, registration_id, kind) values (p_box, p_reg, 'pack');
  end if;
end;
$$ language plpgsql;

-- 0040's version, plus: runners with nothing to collect are skipped.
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
      and kit_items_count(kit_default_items(reg.id)) > 0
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
        and kit_items_count(kit_default_items(reg.id)) > 0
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

-- ---------------------------------------------------------------------------
-- 2. Corporate handover (0042), nothing-to-collect runners are not "in no box"
-- ---------------------------------------------------------------------------
create or replace function kit_handover(
  p_event_id uuid, p_group text, p_receiver_id uuid, p_code_id uuid, p_photo_path text,
  p_codes text[], p_admin text, p_confirm_unboxed boolean default false
) returns jsonb as $$
declare
  v_expected text[];
  v_given text[];
  v_unstaged int;
  v_unboxed int;
  v_runners int;
  v_id uuid;
  v_rcv kit_group_receivers%rowtype;
  v_code kit_handover_codes%rowtype;
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
begin
  perform 1 from kit_boxes
    where event_id = p_event_id and kind = 'group_box' and kit_group = p_group for update;

  select array_agg(code order by code) into v_expected
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;
  if v_expected is null then
    return jsonb_build_object('ok', false, 'message', 'No boxes for this group');
  end if;

  select count(*) into v_unstaged from kit_boxes
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group and status <> 'staged';
  if v_unstaged > 0 then
    return jsonb_build_object('ok', false, 'message',
      v_unstaged || ' box(es) of this group are not staged (or already handed over)');
  end if;

  select array_agg(distinct upper(trim(c)) order by upper(trim(c))) into v_given from unnest(p_codes) c;
  if v_given is distinct from v_expected then
    return jsonb_build_object('ok', false, 'message',
      'Scanned boxes do not match the group: scan every box of this group out');
  end if;

  -- The receiver: one of the group's authorised receivers.
  select * into v_rcv from kit_group_receivers
  where id = p_receiver_id and event_id = p_event_id and kit_group = p_group;
  if v_rcv.id is null then
    return jsonb_build_object('ok', false, 'message', 'Pick an authorised receiver of ' || p_group);
  end if;

  -- The code: verified for this group (and, for a WhatsApp code, for this receiver), fresh and unused.
  -- Locked, so two taps on Sign off can't both use it.
  select * into v_code from kit_handover_codes
  where id = p_code_id and event_id = p_event_id and kit_group = p_group
  for update;
  if v_code.id is null or v_code.verified_at is null then
    return jsonb_build_object('ok', false, 'message', 'Verify the WhatsApp code first');
  end if;
  if v_code.kind = 'otp' and v_code.receiver_id is distinct from v_rcv.id then
    return jsonb_build_object('ok', false, 'message', 'This code was sent to a different receiver: send a new one');
  end if;
  if v_code.handover_id is not null then
    return jsonb_build_object('ok', false, 'message', 'This code was already used for a handover');
  end if;
  if v_code.verified_at < now() - interval '15 minutes' then
    return jsonb_build_object('ok', false, 'message',
      'The code was verified more than 15 minutes ago: send a new one');
  end if;

  -- The photo: uploaded by /api/admin/kit/handover-photo as <event_id>/<uuid>.jpg, used once.
  if v_photo is null then
    return jsonb_build_object('ok', false, 'message', 'Take a photo of the receiver with the boxes');
  end if;
  if v_photo !~ ('^' || p_event_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
     or exists (select 1 from kit_handovers where photo_path = v_photo) then
    return jsonb_build_object('ok', false, 'message', 'The photo upload wasn''t recognised: take it again');
  end if;

  -- Paid runners of this group who were never boxed (0041), leaving out those with nothing to collect (0043).
  select count(*) into v_unboxed
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate'
    and r.kit_group = p_group
    and not exists (select 1 from kit_items i where i.registration_id = r.id)
    and kit_items_count(kit_default_items(r.id)) > 0;  -- 0043: nothing to collect is not "in no box"
  if v_unboxed > 0 and not coalesce(p_confirm_unboxed, false) then
    return jsonb_build_object('ok', false, 'result', 'unboxed', 'count', v_unboxed,
      'message', v_unboxed || ' runner' || case when v_unboxed = 1 then ' of ' || p_group || ' is' else 's of '
        || p_group || ' are' end || ' in no box and will not be marked collected. Hand over anyway?');
  end if;

  insert into kit_handovers (event_id, kit_group, receiver_name, receiver_mobile, box_count, handed_by,
                             receiver_id, verified_by, code_id, photo_path)
  values (p_event_id, p_group, v_rcv.name, v_rcv.mobile, array_length(v_expected, 1), p_admin,
          v_rcv.id, v_code.kind, v_code.id, v_photo)
  returning id into v_id;

  update kit_handover_codes set handover_id = v_id where id = v_code.id;

  update kit_boxes set status = 'handed_over', handed_over_at = now(), handover_id = v_id
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;

  -- Every runner in those boxes has collected (children have only a T-shirt item). An earlier check-in
  -- keeps its time.
  select count(distinct i.registration_id) into v_runners
  from kit_items i join kit_boxes b on b.id = i.box_id
  where b.handover_id = v_id;

  update registrations set checked_in = true, checked_in_at = now()
  where checked_in is not true
    and id in (select i.registration_id from kit_items i join kit_boxes b on b.id = i.box_id
               where b.handover_id = v_id);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'handover',
    p_group || ' → ' || v_rcv.name || ' (' || v_rcv.mobile || ') · ' || array_length(v_expected, 1)
      || ' boxes, ' || v_runners || ' runners'
      || case when v_unboxed > 0 then ', ' || v_unboxed || ' in no box' else '' end
      || case when v_code.kind = 'otp' then ' · OTP'
              else ' · admin override (' || coalesce(v_code.created_by, '?') || ': ' || v_code.reason || ')' end
      || ' · photo',
    p_admin);

  return jsonb_build_object('ok', true,
    'message', 'Handed over: ' || array_length(v_expected, 1) || ' box' || case when array_length(v_expected, 1) = 1
      then '' else 'es' end || ', ' || v_runners || ' runner' || case when v_runners = 1 then '' else 's' end,
    'handoverId', v_id, 'boxes', array_length(v_expected, 1), 'runners', v_runners, 'unboxed', v_unboxed,
    'receiverName', v_rcv.name, 'verifiedBy', v_code.kind);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Tidy-up of open group boxes generated before this fix
-- ---------------------------------------------------------------------------
do $$
declare
  b record;
  v_removed int;
  v_total int;
  v_done int;
begin
  for b in select id, code, event_id from kit_boxes where kind = 'group_box' and status = 'open' order by code loop
    delete from kit_items i
    using registrations r
    where i.box_id = b.id and i.scanned_at is null and r.id = i.registration_id
      and ((i.kind = 'tshirt' and (not r.kit_tshirt or i.size is null or trim(i.size) = ''))
        or (i.kind = 'bib' and not r.kit_bib)
        or (i.kind = 'pack' and not r.kit_bag));
    get diagnostics v_removed = row_count;
    continue when v_removed = 0;

    select count(*), count(scanned_at) into v_total, v_done from kit_items where box_id = b.id;
    if v_total = 0 then
      delete from kit_boxes where id = b.id;
      insert into kit_log (event_id, box_code, action, detail, actor)
      values (b.event_id, b.code, 'fix_items', v_removed || ' item(s) the kit ticks don''t give; box empty, removed', '0043');
    elsif v_done = v_total then
      update kit_boxes set status = 'ready', ready_at = now() where id = b.id;
      insert into kit_log (event_id, box_code, action, detail, actor)
      values (b.event_id, b.code, 'fix_items', v_removed || ' item(s) the kit ticks don''t give; every other item in, ready', '0043');
    else
      insert into kit_log (event_id, box_code, action, detail, actor)
      values (b.event_id, b.code, 'fix_items', v_removed || ' item(s) the kit ticks don''t give, removed', '0043');
    end if;
  end loop;
end $$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_add_items(uuid, uuid, text, text)',
    'kit_generate_boxes(uuid, int)',
    'kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
