-- Other Registrations hold no race seat (walkthrough finding, 3 Dec 2026).
--
-- 0038 saves an Other Registration (payment_method 'other') already paid, so the sold-count trigger
-- (UPDATE only) never counts it: it uses no seat and is no sale. But three later paths still treated it
-- as a counted seat and took one away that it never had, freeing a seat in a real race:
--   - delete_registration (0036) gave back sold_count for any paid registration;
--   - sync_sold_counts (0024) took one off when it left paid (cancelled, refunded);
--   - sync_sold_counts moved one between categories when its category changed.
-- An Other Registration in a race category, then deleted / cancelled / moved, let that race oversell.
--
-- One rule now, in both places: a registration holds a seat when it is paid AND its payment_method is
-- not 'other'. For every other registration the behaviour is unchanged. An admin who turns an Other
-- Registration into a real sale (payment_method changed away from 'other') now takes a seat, and the
-- reverse gives it back.
--
-- No counts are recomputed here: the test script reports any drift for the admin to look at.
-- Safe to re-run. Service role only, like before.

begin;

create or replace function holds_seat(p_status text, p_method text)
returns boolean as $$
  select coalesce(p_status = 'paid', false) and p_method is distinct from 'other';
$$ language sql immutable;

-- 0024's sync_sold_counts with the seat rule above. Still fires after every update of a registration.
create or replace function sync_sold_counts()
returns trigger as $$
declare
  v_old boolean := holds_seat(old.payment_status::text, old.payment_method);
  v_new boolean := holds_seat(new.payment_status::text, new.payment_method);
begin
  if v_new and not v_old then
    update ticket_categories
      set sold_count = sold_count + 1
      where id = new.ticket_category_id;

    update addons
      set sold_count = sold_count + ra.quantity
      from registration_addons ra
      where addons.id = ra.addon_id
        and ra.registration_id = new.id;

  elsif v_old and not v_new then
    -- old.ticket_category_id: that's the category it was counted against.
    update ticket_categories
      set sold_count = greatest(sold_count - 1, 0)
      where id = old.ticket_category_id;

    update addons
      set sold_count = greatest(addons.sold_count - ra.quantity, 0)
      from registration_addons ra
      where addons.id = ra.addon_id
        and ra.registration_id = new.id;

  elsif v_old and v_new and new.ticket_category_id is distinct from old.ticket_category_id then
    update ticket_categories
      set sold_count = greatest(sold_count - 1, 0)
      where id = old.ticket_category_id;
    update ticket_categories
      set sold_count = sold_count + 1
      where id = new.ticket_category_id;
  end if;

  return new;
end;
$$ language plpgsql;

-- 0036's delete_registration; only step 3 changes (the seat rule).
create or replace function delete_registration(p_id uuid, p_reason text, p_admin text)
returns jsonb as $$
declare
  r registrations;
  v_cat ticket_categories;
  v_order text;
  v_adj numeric;
  v_booking text;
  v_prefix text;
  v_released boolean := false;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  if length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'message', 'Give a reason (at least 3 characters)');
  end if;

  select * into r from registrations where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'message', 'Registration not found');
  end if;

  if r.checked_in then
    return jsonb_build_object('ok', false, 'message', 'The kit was already collected, so this registration can''t be deleted');
  end if;

  select o.code into v_order
  from kit_order_lines l join kit_orders o on o.id = l.order_id
  where l.registration_id = p_id and o.status in ('picking', 'ready')
  limit 1;
  if v_order is not null then
    return jsonb_build_object('ok', false, 'message', 'In kit order ' || v_order || ': cancel that order first');
  end if;

  if exists (select 1 from kit_items where registration_id = p_id and scanned_at is not null) then
    return jsonb_build_object('ok', false, 'message', 'Already packed into a kit box: take the items out of the box first');
  end if;

  select * into v_cat from ticket_categories where id = r.ticket_category_id;
  select coalesce(sum(amount_inr), 0) into v_adj from registration_adjustments where registration_id = p_id;
  select booking_code into v_booking from registration_groups where id = r.group_id;

  -- 1. Archive.
  insert into registrations_deleted (
    id, event_id, registration_code, full_name, phone, category_name, bib_number, payment_status,
    payment_method, manual_payment_mode, amount_inr, adjustments_inr, razorpay_payment_id, poc_name,
    booking_code, snapshot, reason, deleted_by
  ) values (
    r.id, r.event_id, r.registration_code, r.full_name, r.phone, v_cat.name, r.bib_number, r.payment_status::text,
    r.payment_method, r.manual_payment_mode, r.amount_inr, v_adj, r.razorpay_payment_id, r.poc_name,
    v_booking,
    jsonb_build_object(
      'registration', to_jsonb(r),
      'addons', coalesce((select jsonb_agg(to_jsonb(a)) from registration_addons a where a.registration_id = p_id), '[]'::jsonb),
      'adjustments', coalesce((select jsonb_agg(to_jsonb(j)) from registration_adjustments j where j.registration_id = p_id), '[]'::jsonb)
    ),
    v_reason, p_admin
  )
  on conflict (id) do nothing;

  -- 2. The BIB goes back into its distance's pool.
  if r.bib_number is not null then
    v_prefix := bib_pool_prefix(r.event_id, r.bib_number);
    if v_prefix is not null then
      insert into bib_released (event_id, bib_number, prefix)
      values (r.event_id, r.bib_number, v_prefix)
      on conflict (event_id, bib_number) do nothing;
      v_released := true;
      update registrations_deleted set bib_released = true where id = p_id;
    end if;
  end if;

  -- 3. Give back the seat it held (the 0024 trigger only runs on update, not delete). An Other
  --    Registration (0038) never held one.
  if holds_seat(r.payment_status::text, r.payment_method) then
    update ticket_categories set sold_count = greatest(sold_count - 1, 0) where id = r.ticket_category_id;
    update addons
      set sold_count = greatest(addons.sold_count - ra.quantity, 0)
      from registration_addons ra
      where addons.id = ra.addon_id and ra.registration_id = p_id;
  end if;

  -- 4. Leftover kit rows that point at it (none of them is collected or in an active order here).
  delete from kit_order_lines where registration_id = p_id;
  delete from kit_items where registration_id = p_id;
  delete from kit_boxes where registration_id = p_id and kind = 'expo_bag';

  -- 5. The live row (add-ons, WhatsApp log and adjustments cascade).
  delete from registrations where id = p_id;

  return jsonb_build_object(
    'ok', true,
    'message', 'Deleted ' || coalesce(r.registration_code, r.full_name)
      || case when v_released then '. BIB ' || r.bib_number || ' goes to the next ' || coalesce(v_cat.name, '') || ' registration' else '' end,
    'bib', case when v_released then r.bib_number end
  );
end;
$$ language plpgsql;

commit;
