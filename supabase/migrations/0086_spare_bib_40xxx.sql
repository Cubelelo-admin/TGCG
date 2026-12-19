-- 0086 Spare BIBs only from the 40xxx stack (19 Dec 2026, expo day). 0085 let the picker give a runner whose Other BIB
-- was never printed (30061 on) any free numbered BIB; now only 40000-40999 is taken.
--
--   kit_bib_spare_ok   true for 40000-40999.
--   kit_task_scan      0085's, with step 3b refusing a number outside 40xxx: "BIB 42001 is not a 40xxx spare".
--                      Another runner's BIB still reads "BIB 21199 is <name>'s".
--
-- create or replace keeps kit_task_scan's service-role-only rights. 0085's test takes a spare from 49999 down, so its
-- checks "a free numbered BIB is taken" onward fail by design after this; 0086's test covers them. Safe to re-run.

begin;

create or replace function kit_bib_spare_ok(p_bib text)
returns boolean language sql immutable as $$
  select coalesce(p_bib ~ '^40\d{3}$', false)
$$;
revoke all on function kit_bib_spare_ok(text) from public, anon, authenticated;
grant execute on function kit_bib_spare_ok(text) to service_role;

-- 0085's kit_task_scan, spares from 40xxx only (0086).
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
  v_spare record;        -- 0085: the line a spare BIB goes to
  v_owner text;          -- 0085: who already has the scanned number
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

    -- 3b. 0085: a spare BIB for a runner whose BIB was never printed (30061 on). A 40xxx BIB (0086) that no
    -- registration has becomes that runner's BIB; the first such line of the task, by BIB number, takes it.
    if v_code ~ '^\d{1,9}$' then
      select l.*, r.id as reg_id, r.full_name, r.bib_number as old_bib into v_spare
      from kit_order_lines l join registrations r on r.id = l.registration_id
      where l.task_id = p_task and l.kind = 'bib' and l.status = 'pending' and l.picked_at is null
        and kit_bib_unprinted(r.bib_number)
      order by r.bib_number
      limit 1
      for update of l;
      if found then
        select full_name into v_owner from registrations
        where event_id = v_order.event_id and bib_number = v_code limit 1;
        if v_owner is not null then
          return jsonb_build_object('ok', false, 'result', 'wrong-bib',
            'message', 'BIB ' || v_code || ' is ' || v_owner || '''s',
            'hint', 'Put it back and take a spare from the 40xxx stack.');
        end if;
        -- 0086: spares come from the 40xxx stack only.
        if not kit_bib_spare_ok(v_code) then
          return jsonb_build_object('ok', false, 'result', 'wrong-bib',
            'message', 'BIB ' || v_code || ' is not a 40xxx spare',
            'hint', 'Put it back and take a spare from the 40xxx stack.');
        end if;
        begin
          update registrations set bib_number = v_code where id = v_spare.reg_id;
        exception when unique_violation then
          return jsonb_build_object('ok', false, 'result', 'wrong-bib', 'message', 'BIB ' || v_code || ' was just taken',
            'hint', 'Put it back and take another spare BIB.');
        end;
        update kit_order_lines set picked_at = now(), opened_at = coalesce(opened_at, now()) where id = v_spare.id;
        insert into kit_log (event_id, box_code, action, detail, actor)
        values (v_order.event_id, v_order.code, 'bib-spare',
          v_order.code || ' ' || v_spare.full_name || ': BIB ' || v_spare.old_bib || ' → ' || v_code || ' (spare, not printed)',
          lower(trim(coalesce(p_email, ''))));
        return jsonb_build_object('ok', true, 'result', 'bib',
          'message', 'BIB ' || v_code || ' given to ' || v_spare.full_name,
          'hint', 'Their BIB ' || v_spare.old_bib || ' wasn''t printed; ' || v_code || ' is theirs now.');
      end if;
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

commit;
