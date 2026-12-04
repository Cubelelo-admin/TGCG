-- Corporate handover in parts (gap 5 of the corporate walkthrough, agreed 4 Dec 2026).
--
-- Until now a company was handed over all at once: kit_handover (0043) refused while any of its boxes was not
-- staged, and once handed over, a box added later could never go out.
--
--   kit_handover (9 inputs)  new: a handover is every box of the group that is staged right now (a "part"). If
--                            open or ready boxes are still to come, it first answers result 'part' and changes
--                            nothing; the volunteer confirms with p_confirm_part. Only the part's boxes and their
--                            runners change. Receiver, code, photo and "in no box" checks are 0043's, on every part.
--   kit_handover (8 inputs)  kept as a wrapper: the 9-input one with p_confirm_part = false. The 0042 and 0043
--                            tests look it up by its exact inputs, and the screen live before the push calls it.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

create or replace function kit_handover(
  p_event_id uuid, p_group text, p_receiver_id uuid, p_code_id uuid, p_photo_path text,
  p_codes text[], p_admin text, p_confirm_unboxed boolean, p_confirm_part boolean
) returns jsonb as $$
declare
  v_total int;
  v_out int;
  v_expected text[];
  v_part int;
  v_given text[];
  v_left int;
  v_to_come jsonb;
  v_to_come_text text;
  v_unboxed int;
  v_runners int;
  v_id uuid;
  v_rcv kit_group_receivers%rowtype;
  v_code kit_handover_codes%rowtype;
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
begin
  perform 1 from kit_boxes
    where event_id = p_event_id and kind = 'group_box' and kit_group = p_group for update;

  select count(*), count(*) filter (where status = 'handed_over') into v_total, v_out
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;
  if v_total = 0 then
    return jsonb_build_object('ok', false, 'message', 'No boxes for this group');
  end if;
  if v_out = v_total then
    return jsonb_build_object('ok', false, 'message', p_group || ' is already handed over');
  end if;

  -- This part: every staged box of the group.
  select array_agg(code order by code) into v_expected
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group and status = 'staged';
  if v_expected is null then
    return jsonb_build_object('ok', false, 'message',
      'No box of ' || p_group || ' is staged yet: stage the ready boxes first');
  end if;
  v_part := array_length(v_expected, 1);

  select array_agg(distinct upper(trim(c)) order by upper(trim(c))) into v_given from unnest(p_codes) c;
  if v_given is distinct from v_expected then
    return jsonb_build_object('ok', false, 'message',
      'Scanned boxes do not match: scan every staged box of this group out');
  end if;

  -- Boxes still to come (open or ready). Box numbers and states only: no runner details.
  select count(*),
         coalesce(jsonb_agg(jsonb_build_object('boxNo', box_no, 'status', status) order by box_no, code), '[]'::jsonb),
         string_agg('#' || coalesce(box_no::text, '?') || ' ' || status, ', ' order by box_no, code)
  into v_left, v_to_come, v_to_come_text
  from kit_boxes
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group
    and status not in ('staged', 'handed_over');
  if v_left > 0 and not coalesce(p_confirm_part, false) then
    return jsonb_build_object('ok', false, 'result', 'part', 'staged', v_part, 'toCome', v_to_come,
      'message', v_left || case when v_left = 1 then ' box of ' else ' boxes of ' end || p_group
        || case when v_left = 1 then ' is' else ' are' end || ' not staged yet (' || v_to_come_text || '). Hand over '
        || case when v_part = 1 then 'this box' else 'these ' || v_part end || ' now?');
  end if;

  -- The receiver: one of the group's authorised receivers.
  select * into v_rcv from kit_group_receivers
  where id = p_receiver_id and event_id = p_event_id and kit_group = p_group;
  if v_rcv.id is null then
    return jsonb_build_object('ok', false, 'message', 'Pick an authorised receiver of ' || p_group);
  end if;

  -- The code: verified for this group (and, for a WhatsApp code, for this receiver), fresh and unused.
  -- Locked, so two taps on Sign off can't both use it. Each part needs its own code.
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
    and kit_items_count(kit_default_items(r.id)) > 0;
  if v_unboxed > 0 and not coalesce(p_confirm_unboxed, false) then
    return jsonb_build_object('ok', false, 'result', 'unboxed', 'count', v_unboxed,
      'message', v_unboxed || ' runner' || case when v_unboxed = 1 then ' of ' || p_group || ' is' else 's of '
        || p_group || ' are' end || ' in no box and will not be marked collected. Hand over anyway?');
  end if;

  insert into kit_handovers (event_id, kit_group, receiver_name, receiver_mobile, box_count, handed_by,
                             receiver_id, verified_by, code_id, photo_path)
  values (p_event_id, p_group, v_rcv.name, v_rcv.mobile, v_part, p_admin,
          v_rcv.id, v_code.kind, v_code.id, v_photo)
  returning id into v_id;

  update kit_handover_codes set handover_id = v_id where id = v_code.id;

  -- Only this part's boxes.
  update kit_boxes set status = 'handed_over', handed_over_at = now(), handover_id = v_id
  where event_id = p_event_id and kind = 'group_box' and kit_group = p_group and code = any(v_expected);

  -- Every runner in those boxes has collected (children have only a T-shirt item). An earlier check-in
  -- keeps its time. Runners in boxes still to come wait for their own part.
  select count(distinct i.registration_id) into v_runners
  from kit_items i join kit_boxes b on b.id = i.box_id
  where b.handover_id = v_id;

  update registrations set checked_in = true, checked_in_at = now()
  where checked_in is not true
    and id in (select i.registration_id from kit_items i join kit_boxes b on b.id = i.box_id
               where b.handover_id = v_id);

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'handover',
    p_group || ' → ' || v_rcv.name || ' (' || v_rcv.mobile || ') · ' || v_part
      || ' boxes, ' || v_runners || ' runners'
      || case when v_unboxed > 0 then ', ' || v_unboxed || ' in no box' else '' end
      || case when v_left > 0 then ' · part: ' || v_left || case when v_left = 1 then ' box' else ' boxes' end
              || ' to come' else '' end
      || case when v_code.kind = 'otp' then ' · OTP'
              else ' · admin override (' || coalesce(v_code.created_by, '?') || ': ' || v_code.reason || ')' end
      || ' · photo',
    p_admin);

  return jsonb_build_object('ok', true,
    'message', 'Handed over: ' || v_part || ' box' || case when v_part = 1 then '' else 'es' end
      || ', ' || v_runners || ' runner' || case when v_runners = 1 then '' else 's' end
      || case when v_left > 0 then ' · ' || v_left || case when v_left = 1 then ' box' else ' boxes' end
              || ' to come' else '' end,
    'handoverId', v_id, 'boxes', v_part, 'runners', v_runners, 'unboxed', v_unboxed, 'boxesLeft', v_left,
    'receiverName', v_rcv.name, 'verifiedBy', v_code.kind);
end;
$$ language plpgsql;

-- 0043's 8-input version becomes a wrapper (same inputs and default, so create or replace keeps its rights).
-- The 9-input version has no default on p_confirm_part, so an 8-input call is never ambiguous.
create or replace function kit_handover(
  p_event_id uuid, p_group text, p_receiver_id uuid, p_code_id uuid, p_photo_path text,
  p_codes text[], p_admin text, p_confirm_unboxed boolean default false
) returns jsonb as $$
  select kit_handover(p_event_id, p_group, p_receiver_id, p_code_id, p_photo_path, p_codes, p_admin,
                      p_confirm_unboxed, false)
$$ language sql;

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean, boolean)',
    'kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
