-- 0067 BIB pickers scan the BIB straight away (15 Dec 2026). The picker's screen no longer asks for the BIB file's
-- label first: it shows where the BIB is (BIB box › file) and asks for the BIB number. The server now picks a BIB
-- of the task without its file being opened:
--
--   kit_task_scan        a BIB of this task is picked on its own scan (0065 refused it with "Scan the bin label
--                        first" until the file was scanned); scanning the file is still accepted and changes
--                        nothing else; a scan that isn't one of our labels in a BIB task reads "Wrong BIB".
--   kit_expo_hero_scan   the SUPERHERO QR picks a child's SUPERHERO BIB without the file first; the line keeps the
--                        file it names. Scanning a SUPERHERO file is still accepted (the lines move to it).
--
-- Both are 0065's functions with only these changes (create or replace keeps their service-role-only rights).
-- 0065's test checks "the SUPERHERO BIB before the file refused" and "a filed BIB still needs its file first" fail
-- by design after this. Safe to re-run.

begin;

-- 0065's kit_task_scan, a BIB picked without its file first (0067).
create or replace function kit_task_scan(p_task uuid, p_code text, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_task kit_tasks;
  v_mine boolean;
  v_order kit_orders;
  v_label text;           -- this order's pigeonhole
  v_bin text;             -- the scanned bin, when it is one of this task's
  v_left int;
  v_size text;
  v_line kit_order_lines;
  v_res jsonb;
begin
  -- Locked for the whole scan: two scans of one task never interleave.
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  v_mine := coalesce(
    (select email from kit_pickers where id = v_task.picker_id) = lower(trim(coalesce(p_email, ''))), false);
  select * into v_order from kit_orders where id = v_task.order_id;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;

  -- The pigeonhole read again after the task finished (the camera still sees it).
  if v_task.status = 'done' and v_mine and v_code = upper(v_label) then
    return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Task done',
      'hint', 'It is in pigeonhole ' || v_label || '.');
  end if;
  if v_task.status <> 'accepted' or not v_mine then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;

  -- 1. This order's pigeonhole
  if v_code = upper(v_label) then
    select count(*) into v_left from kit_order_lines
    where task_id = p_task and status = 'pending' and picked_at is null;
    if v_left > 0 then
      return jsonb_build_object('ok', false, 'result', 'not-all-picked', 'message', 'Pick everything first',
        'hint', v_left || ' still to pick. Then scan ' || v_label || ' again.');
    end if;
    v_res := kit_put_away(p_task, v_label, p_email);
    if not coalesce((v_res->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'message', v_res->>'message');
    end if;
    return jsonb_build_object('ok', true, 'result', 'done', 'message', 'Task done',
      'hint', 'Dropped in pigeonhole ' || v_label || '. The next task comes to this screen.',
      'orderReady', coalesce((v_res->>'orderReady')::boolean, false));
  end if;

  -- 2. A bin of this task
  select bin_code into v_bin from kit_order_lines
  where task_id = p_task and status = 'pending' and upper(bin_code) = v_code
  limit 1;
  if v_bin is not null then
    select count(*) filter (where picked_at is null), max(size) into v_left, v_size
    from kit_order_lines where task_id = p_task and status = 'pending' and bin_code = v_bin;
    if v_left = 0 then
      return jsonb_build_object('ok', false, 'result', 'already', 'message', 'Bin ' || v_bin || ' is already picked',
        'hint', 'Nothing more to take from it.');
    end if;
    update kit_order_lines set opened_at = coalesce(opened_at, now())
    where task_id = p_task and status = 'pending' and bin_code = v_bin and picked_at is null;
    if v_task.kind = 'bib' then
      return jsonb_build_object('ok', true, 'result', 'opened', 'message', 'File ' || v_bin || ' found',
        'hint', 'Now scan each BIB as you take it.');
    end if;
    -- T-shirts and packs: the bin label is the check, so it picks what this task needs from the bin.
    update kit_order_lines set picked_at = now()
    where task_id = p_task and status = 'pending' and bin_code = v_bin and picked_at is null;
    return jsonb_build_object('ok', true, 'result', 'picked', 'message',
      'Picked ' || v_left
        || case when v_task.kind = 'tshirt' then ' × size ' || coalesce(v_size, '?')
                when v_left = 1 then ' pack' else ' packs' end
        || ' from ' || v_bin);
  end if;

  -- 3. A BIB of this task
  if v_task.kind = 'bib' then
    select l.* into v_line
    from kit_order_lines l join registrations r on r.id = l.registration_id
    where l.task_id = p_task and l.kind = 'bib' and l.status = 'pending' and upper(r.bib_number) = v_code
    limit 1;
    if found then
      if v_line.picked_at is not null then
        return jsonb_build_object('ok', false, 'result', 'already', 'message', 'BIB ' || v_code || ' is already picked',
          'hint', 'Carry on with the next step.');
      end if;
      -- 0067: no file scan first; the BIB number is the check.
      update kit_order_lines set picked_at = now(), opened_at = coalesce(opened_at, now()) where id = v_line.id;
      return jsonb_build_object('ok', true, 'result', 'bib', 'message', 'BIB ' || v_code || ' picked');
    end if;
  end if;

  -- 4. Another pigeonhole of this event
  if exists (select 1 from kit_pigeonholes where event_id = v_order.event_id and upper(label) = v_code) then
    return jsonb_build_object('ok', false, 'result', 'wrong-pigeonhole', 'message', 'Wrong pigeonhole: ' || v_code,
      'hint', 'This task goes in ' || v_label || '.');
  end if;

  -- 5. Anything else
  -- 0067: no file is opened first, so anything that isn't one of our labels is a wrong BIB.
  if v_task.kind = 'bib' and kit_code_kind(v_code) is null and not kit_old_code(v_code) then
    return jsonb_build_object('ok', false, 'result', 'wrong-bib', 'message', 'Wrong BIB: ' || v_code,
      'hint', 'It isn''t in this order. Put it back.');
  end if;
  return jsonb_build_object('ok', false, 'result', 'wrong-bin', 'message', 'Wrong bin: ' || v_code,
    'hint', 'It isn''t in this task. Put back anything you took from it.');
end;
$$ language plpgsql;

-- 0065's kit_expo_hero_scan, the SUPERHERO BIB picked without its file first (0067).
create or replace function kit_expo_hero_scan(p_task uuid, p_code text, p_email text)
returns jsonb as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_task kit_tasks;
  v_order kit_orders;
  v_label text;
  v_learned text;
  v_line uuid;
  v_done int;
  v_all int;
begin
  select * into v_task from kit_tasks where id = p_task for update;
  if not found then return jsonb_build_object('ok', false, 'message', 'Task not found'); end if;
  if v_task.status <> 'accepted'
     or not coalesce((select email from kit_pickers where id = v_task.picker_id) = lower(trim(coalesce(p_email, ''))), false) then
    return jsonb_build_object('ok', false, 'message', 'Accept the task first');
  end if;
  select * into v_order from kit_orders where id = v_task.order_id;
  select label into v_label from kit_pigeonholes where id = v_order.pigeonhole_id;

  -- A file: a SUPERHERO file opens (the lines move to it); any other file is the wrong one.
  if kit_code_kind(v_code) = 'bib_file' then
    if exists (select 1 from kit_bib_file_fills f
               where f.event_id = v_order.event_id and f.code = v_code and f.race = 'SUPERHERO') then
      update kit_order_lines set bin_code = v_code, opened_at = now()
      where task_id = p_task and status = 'pending' and picked_at is null;
      return jsonb_build_object('ok', true, 'result', 'opened', 'message', 'File ' || v_code || ' open',
        'hint', 'Now scan the SUPERHERO BIB once for each child.');
    end if;
    return jsonb_build_object('ok', false, 'result', 'wrong-file', 'message', 'Wrong file: ' || v_code,
      'hint', 'SUPERHERO BIBs are in a SUPERHERO file.');
  end if;
  if kit_code_kind(v_code) = 'pigeonhole' then
    return jsonb_build_object('ok', false, 'result', 'wrong-pigeonhole', 'message', 'Wrong pigeonhole: ' || v_code,
      'hint', 'This task goes in ' || v_label || '.');
  end if;
  if kit_code_kind(v_code) is not null or kit_old_code(v_code) then
    return jsonb_build_object('ok', false, 'result', 'wrong-file', 'message', 'Wrong file: ' || v_code,
      'hint', 'Scan the label on the SUPERHERO file.');
  end if;

  -- The SUPERHERO BIB: the event's common code.
  v_learned := kit_hero_code(v_order.event_id);
  if v_learned is null then
    return jsonb_build_object('ok', false, 'result', 'no-hero-code',
      'message', 'The SUPERHERO BIB code isn''t learned: an admin learns it on Inventory → Items',
      'hint', 'Tell the supervisor.');
  end if;
  if v_code <> v_learned then
    return jsonb_build_object('ok', false, 'result', 'wrong-hero', 'message', 'That isn''t the SUPERHERO BIB',
      'hint', 'Put it back.');
  end if;

  -- 0067: no file scan first; the line keeps the file it names (the one the picker was sent to).
  select id into v_line from kit_order_lines
  where task_id = p_task and status = 'pending' and picked_at is null
  order by id limit 1 for update;
  if v_line is null then
    return jsonb_build_object('ok', false, 'result', 'already', 'message', 'All SUPERHERO BIBs are picked',
      'hint', 'Scan pigeonhole ' || v_label || '.');
  end if;
  update kit_order_lines set picked_at = now(), opened_at = coalesce(opened_at, now()) where id = v_line;

  select count(*) filter (where picked_at is not null), count(*) into v_done, v_all
  from kit_order_lines where task_id = p_task and status = 'pending';
  return jsonb_build_object('ok', true, 'result', 'hero',
    'message', 'SUPERHERO BIB ' || v_done || ' of ' || v_all || ' picked',
    'hint', case when v_done = v_all then 'All picked: scan pigeonhole ' || v_label || '.'
                 else 'Next: another SUPERHERO BIB' end);
end;
$$ language plpgsql;

commit;
