-- Corporate handover checks who collects the boxes (see docs/corporate-receiver-check-design.md, agreed
-- 3 Dec 2026: pick from list, refuse without a receiver, photo required, admin override code by phone).
--
-- Until now the day-0 volunteer typed any name and mobile, and kit_handover (0041) stored them unchecked.
--
--   kit_group_receivers   new: up to 3 authorised receivers per corporate group (name + mobile), set by an admin.
--   kit_handover_codes    new: WhatsApp codes sent to a receiver (kind 'otp') and admin override codes
--                         ('override'). Hashes only. The Node route sends and verifies them, like registration
--                         OTP; NOT phone_otp_verifications, whose "latest row per phone" drives the checkout gate.
--   kit_handovers         + receiver_id, verified_by ('otp' | 'override'), code_id, photo_path.
--   bucket kit-handovers  new, private: the photo of the receiver with the boxes.
--   kit_receiver_add / kit_receiver_remove / kit_override_code   new, admin actions, logged in kit_log.
--   kit_handover (corporate)  replaced: the receiver is picked from the list (name and mobile copied from it),
--                         a verified, fresh (15 min), unused code of the group is required, and a photo. The
--                         7-argument 0041 version is dropped: still one corporate overload.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
create table if not exists kit_group_receivers (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id),
  kit_group text not null,
  name text not null check (char_length(name) between 2 and 120),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  added_by text,
  created_at timestamptz not null default now(),
  unique (event_id, kit_group, mobile)
);

create table if not exists kit_handover_codes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events(id),
  kit_group text not null,
  kind text not null check (kind in ('otp', 'override')),
  receiver_id uuid references kit_group_receivers(id) on delete set null,
  mobile text,
  code_hash text not null,
  expires_at timestamptz not null,
  attempt_count int not null default 0,
  verified_at timestamptz,
  reason text,
  created_by text,
  handover_id uuid references kit_handovers(id),
  created_at timestamptz not null default now(),
  check (kind <> 'otp' or mobile is not null),
  check (kind <> 'override' or reason is not null)
);

create index if not exists kit_handover_codes_group_idx on kit_handover_codes (event_id, kit_group, created_at desc);
create index if not exists kit_handover_codes_receiver_idx on kit_handover_codes (receiver_id, created_at desc);

alter table kit_handovers add column if not exists receiver_id uuid references kit_group_receivers(id) on delete set null;
alter table kit_handovers add column if not exists verified_by text;
alter table kit_handovers add column if not exists code_id uuid references kit_handover_codes(id);
alter table kit_handovers add column if not exists photo_path text;
do $$ begin
  alter table kit_handovers add constraint kit_handovers_verified_by_check
    check (verified_by is null or verified_by in ('otp', 'override'));
exception when duplicate_object then null; end $$;
create unique index if not exists kit_handovers_photo_path_key on kit_handovers (photo_path) where photo_path is not null;

-- Same posture as every PII table: RLS on, no policies; only the service role (server routes) touches them.
alter table kit_group_receivers enable row level security;
alter table kit_handover_codes enable row level security;

-- Private bucket, like govt-ids (0003): no storage.objects policies, so only the service role reads or writes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kit-handovers', 'kit-handovers', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Receivers (admin, Kit page)
-- ---------------------------------------------------------------------------
create or replace function kit_receiver_add(
  p_event_id uuid, p_group text, p_name text, p_mobile text, p_admin text
) returns jsonb as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_mobile text := trim(coalesce(p_mobile, ''));
  v_id uuid;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    return jsonb_build_object('ok', false, 'message', 'Enter the receiver''s name');
  end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then
    return jsonb_build_object('ok', false, 'message', 'Enter a 10-digit mobile number');
  end if;
  if not exists (select 1 from registrations where event_id = p_event_id and kit_group = p_group)
     and not exists (select 1 from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group)
  then
    return jsonb_build_object('ok', false, 'message', 'No corporate group named ' || coalesce(p_group, ''));
  end if;

  -- Two admins adding at once can't make a 4th.
  perform pg_advisory_xact_lock(hashtext('kit_receivers:' || p_event_id::text || ':' || p_group));

  if exists (select 1 from kit_group_receivers
             where event_id = p_event_id and kit_group = p_group and mobile = v_mobile) then
    return jsonb_build_object('ok', false, 'message', v_mobile || ' is already a receiver of ' || p_group);
  end if;
  if (select count(*) from kit_group_receivers where event_id = p_event_id and kit_group = p_group) >= 3 then
    return jsonb_build_object('ok', false, 'message', p_group || ' already has 3 receivers: remove one first');
  end if;

  insert into kit_group_receivers (event_id, kit_group, name, mobile, added_by)
  values (p_event_id, p_group, v_name, v_mobile, p_admin)
  returning id into v_id;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'receiver_add', p_group || ': ' || v_name || ' (' || v_mobile || ')', p_admin);

  return jsonb_build_object('ok', true, 'id', v_id, 'message', 'Added ' || v_name);
end;
$$ language plpgsql;

create or replace function kit_receiver_remove(p_id uuid, p_admin text)
returns jsonb as $$
declare
  r kit_group_receivers%rowtype;
begin
  delete from kit_group_receivers where id = p_id returning * into r;
  if r.id is null then
    return jsonb_build_object('ok', false, 'message', 'Receiver not found');
  end if;
  insert into kit_log (event_id, action, detail, actor)
  values (r.event_id, 'receiver_remove', r.kit_group || ': ' || r.name || ' (' || r.mobile || ')', p_admin);
  return jsonb_build_object('ok', true, 'message', 'Removed ' || r.name);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. Admin override code (the code itself is made and hashed by the Node route)
-- ---------------------------------------------------------------------------
create or replace function kit_override_code(
  p_event_id uuid, p_group text, p_code_hash text, p_reason text, p_admin text
) returns jsonb as $$
declare
  v_reason text := trim(coalesce(p_reason, ''));
  v_boxes int;
  v_open int;
  v_id uuid;
begin
  if char_length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'message', 'Enter a reason (at least 3 characters)');
  end if;
  select count(*), count(*) filter (where status <> 'handed_over') into v_boxes, v_open
  from kit_boxes where event_id = p_event_id and kind = 'group_box' and kit_group = p_group;
  if v_boxes = 0 then
    return jsonb_build_object('ok', false, 'message', 'No boxes for this group');
  end if;
  if v_open = 0 then
    return jsonb_build_object('ok', false, 'message', p_group || ' is already handed over');
  end if;

  insert into kit_handover_codes (event_id, kit_group, kind, code_hash, expires_at, reason, created_by)
  values (p_event_id, p_group, 'override', p_code_hash, now() + interval '15 minutes', left(v_reason, 200), p_admin)
  returning id into v_id;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'override_code', p_group || ': ' || left(v_reason, 200), p_admin);

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 4. Corporate handover
-- ---------------------------------------------------------------------------
drop function if exists kit_handover(uuid, text, text, text, text[], text, boolean);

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

  -- Paid runners of this group who were never boxed (0041).
  select count(*) into v_unboxed
  from registrations r
  where r.event_id = p_event_id and r.payment_status = 'paid' and r.kit_channel = 'corporate'
    and r.kit_group = p_group
    and not exists (select 1 from kit_items i where i.registration_id = r.id);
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

do $$
declare
  f text;
begin
  foreach f in array array[
    'kit_receiver_add(uuid, text, text, text, text)',
    'kit_receiver_remove(uuid, text)',
    'kit_override_code(uuid, text, text, text, text)',
    'kit_handover(uuid, text, uuid, uuid, text, text[], text, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
