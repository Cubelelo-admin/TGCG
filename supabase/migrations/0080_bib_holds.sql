-- 0080 BIB holds (18 Dec 2026).
--
-- "I don't have the BIBs of the 3 series: ask the desk not to accept 3-series orders." A hold names a run of BIB numbers
-- that isn't at the expo: the desk can't put a runner who gets a BIB in that run into an order (kit_order_blocker, which
-- kit_create_order and kit_desk_collect already ask). The desk's Create order shows the reason. Lift a hold by deleting
-- its row; nothing else changes.
--
--   kit_bib_holds              event, first_bib … last_bib, reason.
--   kit_bib_hold(reg)          the reason a runner's BIB is held, or null (no BIB for them, or not in a hold).
--   kit_order_blocker          0051's, with the hold after "kit already collected".
--   once, here                 tgcg-2026 holds 30000-39999: the 3-series BIBs aren't here yet.
--
-- Safe to re-run.

begin;

create table if not exists kit_bib_holds (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events (id) on delete cascade,
  first_bib int not null,
  last_bib int not null,
  reason text not null check (length(trim(reason)) >= 3),
  created_by text,
  created_at timestamptz not null default now(),
  check (first_bib <= last_bib)
);
alter table kit_bib_holds enable row level security;

create or replace function kit_bib_hold(p_reg uuid) returns text as $$
  select h.reason
  from registrations r
  join kit_bib_holds h on h.event_id = r.event_id
  where r.id = p_reg and r.bib_number ~ '^\d{1,9}$'
    and r.bib_number::int between h.first_bib and h.last_bib
    and coalesce((kit_default_items(r.id)->>'bib')::int, 0) > 0
  order by h.created_at
  limit 1
$$ language sql stable;

-- 0051's kit_order_blocker, with BIB holds (0080).
create or replace function kit_order_blocker(p_reg uuid)
returns text as $$
declare
  r registrations;
  v_code text;
  v_none boolean;
  v_hold text;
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
  v_hold := kit_bib_hold(p_reg);
  if v_hold is not null then
    return r.full_name || ': BIB ' || r.bib_number || ' isn''t at the expo yet (' || v_hold
      || '). No order for now: ask them to come back later';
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

-- Once: tgcg-2026's 3-series BIBs (30001-30068) aren't here yet.
insert into kit_bib_holds (event_id, first_bib, last_bib, reason, created_by)
select '9c02a91b-363b-4503-912b-b7695a474b73', 30000, 39999, '3-series BIBs not here yet', 'admin'
where not exists (select 1 from kit_bib_holds where event_id = '9c02a91b-363b-4503-912b-b7695a474b73'
                  and first_bib = 30000 and last_bib = 39999);

revoke all on function kit_bib_hold(uuid) from public, anon, authenticated;
grant execute on function kit_bib_hold(uuid) to service_role;

commit;
