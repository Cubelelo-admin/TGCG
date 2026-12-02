-- Delete a registration from the admin (organiser request, 2 Dec 2026).
--
-- Deleting moves the registration into registrations_deleted (an archive: who it was, what was
-- paid and how, the BIB it had, the reason, who deleted it, plus a full JSON snapshot of the row,
-- its add-ons and its offline adjustments) and removes the live row. Because every money total in
-- the admin (Razorpay / manual / bulk import, "collected directly", POC totals) is computed from the
-- live rows, the amount leaves its channel's total on its own.
--
-- The BIB goes into bib_released (0020/0021), so set_bib_number hands it to the next paid
-- registration in the same distance before drawing a new number. sold_count is given back too.
--
-- Nothing is refunded here: a Razorpay payment stays captured. Refunds are done separately.
--
-- Refused when the kit is collected (checked_in), when the runner is in an expo order that is
-- still being picked or waiting at a desk (cancel the order first), or when their items are
-- already packed into a kit box.
--
-- Safe to re-run. Service role only (RLS on, no policies), like every other PII table.

begin;

create table if not exists registrations_deleted (
  id uuid primary key,                          -- the deleted registration's id
  event_id uuid not null references events (id) on delete cascade,
  registration_code text,
  full_name text not null,
  phone text,
  category_name text,
  bib_number text,
  bib_released boolean not null default false,  -- went back into the pool for reuse
  payment_status text not null,
  payment_method text,
  manual_payment_mode text,
  amount_inr numeric(10, 2) not null default 0,
  adjustments_inr numeric(10, 2) not null default 0, -- offline category-change settlements (0024)
  razorpay_payment_id text,
  poc_name text,
  booking_code text,
  snapshot jsonb not null,
  reason text not null,
  deleted_by text not null,
  deleted_at timestamptz not null default now()
);

create index if not exists registrations_deleted_event_idx on registrations_deleted (event_id, deleted_at desc);

alter table registrations_deleted enable row level security;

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

  -- 3. Give back the sold count (the 0024 trigger only runs on update, not delete).
  if r.payment_status = 'paid' then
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
