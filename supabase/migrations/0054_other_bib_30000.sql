-- 0054: Other Registrations take BIBs from the 30000 series (8 Dec 2026, the user's change of plan).
--
-- 0038 gave Other Registrations (payment_method 'other') the 7 series (70001+). From now on they draw from the
-- 30000 series: 30001 to 39999 (prefix 3), whatever their category, as before. Nothing else changes:
--   1. The hidden "Other" category of each event gets prefix 3 (admin_other_category makes new ones with 3).
--   2. set_bib_number: 0038's, with prefix 3 for Other Registrations.
--   3. kit_bib_bin and kit_bib_folder_list: 0046's, filing a 3xxxx BIB by its own number (BF-30001-30100), like a
--      7xxxx one (kept: a BIB typed in by hand from the 7 block still files under BF-7…). No race category uses
--      prefix 3, so only Other Registrations hold 3xxxx numbers.
--   4. Other Registrations already holding a 7xxxx BIB get the next 3xxxx number, oldest first (the user's choice).
--      Not those in a kit order (a corporate order's lock refuses it, and an expo order's BIB line was filed by the
--      old number): they keep their 7xxxx BIB and show in the check query at the end. The old numbers go to
--      bib_released (prefix 7) as any changed BIB does; nothing draws from 7 any more.
--
-- 0038's test checks the 7 series in three places; from 0054 on those three fail by design (agreed 8 Dec): 0054's
-- test checks the 30000 series instead. 0001-0053 are not edited (functions are replaced here). Safe to re-run.

begin;

-- ---------------------------------------------------------------------------
-- 1. The hidden "Other" category: prefix 3
-- ---------------------------------------------------------------------------
update ticket_categories set bib_prefix = '3' where name = 'Other' and bib_prefix = '7';

-- 0038's admin_other_category with one change: a new "Other" category gets prefix 3 (was 7).
create or replace function admin_other_category(p_event_id uuid)
returns uuid as $$
declare
  v_id uuid;
begin
  select id into v_id from ticket_categories where event_id = p_event_id and name = 'Other';
  if v_id is null then
    insert into ticket_categories
      (event_id, "group", name, description, price_inr, requires_kyc, is_active, hidden_from_picker,
       capacity, sort_order, bib_prefix)
    values
      (p_event_id, 'non_competitive', 'Other',
       'Registered by an admin (guests, crew, pacers). Not sold, not shown on the site.',
       0, false, false, true, null, 999, '3')
    on conflict (event_id, name) do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from ticket_categories where event_id = p_event_id and name = 'Other';
    end if;
  end if;
  return v_id;
end;
$$ language plpgsql;

select admin_other_category(id) from events;

-- ---------------------------------------------------------------------------
-- 2. set_bib_number: Other Registrations draw from prefix 3
-- ---------------------------------------------------------------------------
-- 0038's set_bib_number with one change: payment_method 'other' draws from prefix 3 (was 7).
create or replace function set_bib_number()
returns trigger as $$
declare
  v_prefix text;
  v_fixed text;
  v_seq int;
  v_digits int;
  v_bib text;
  v_old_prefix text;
begin
  -- 1. Release: this row is giving up a pooled number — put it back.
  if tg_op = 'UPDATE'
     and old.bib_number is not null
     and new.bib_number is distinct from old.bib_number then
    v_old_prefix := bib_pool_prefix(old.event_id, old.bib_number);
    if v_old_prefix is not null then
      insert into bib_released (event_id, bib_number, prefix)
      values (old.event_id, old.bib_number, v_old_prefix)
      on conflict (event_id, bib_number) do nothing;
    end if;
  end if;

  -- 2. A number an admin typed in by hand is no longer free.
  if new.bib_number is not null
     and (tg_op = 'INSERT' or new.bib_number is distinct from old.bib_number) then
    delete from bib_released where event_id = new.event_id and bib_number = new.bib_number;
  end if;

  -- 3. Assign on payment.
  if new.payment_status = 'paid' and new.bib_number is null
     and not (new.payment_method = 'other' and not new.kit_bib) then
    select bib_prefix, bib_fixed_label into v_prefix, v_fixed
    from ticket_categories where id = new.ticket_category_id;
    if new.payment_method = 'other' and v_fixed is null then
      v_prefix := '3';
    end if;

    if v_fixed is not null then
      new.bib_number := v_fixed;
    elsif v_prefix is not null then
      insert into bib_counters (event_id, prefix) values (new.event_id, v_prefix)
      on conflict (event_id, prefix) do nothing;

      select b.bib_number into v_bib
      from bib_released b
      where b.event_id = new.event_id
        and b.prefix = v_prefix
        and not exists (
          select 1 from registrations r
          where r.event_id = new.event_id and r.bib_number = b.bib_number
        )
      order by b.bib_number
      limit 1
      for update skip locked;

      if v_bib is not null then
        delete from bib_released where event_id = new.event_id and bib_number = v_bib;
      else
        v_digits := 5 - length(v_prefix);
        loop
          update bib_counters set last_value = last_value + 1
          where event_id = new.event_id and prefix = v_prefix
          returning last_value into v_seq;

          if length(v_seq::text) > v_digits then
            raise exception 'BIB pool exhausted for prefix % in event %', v_prefix, new.event_id;
          end if;

          v_bib := v_prefix || lpad(v_seq::text, v_digits, '0');
          exit when not exists (
            select 1 from registrations
            where event_id = new.event_id and bib_number = v_bib
          );
        end loop;
      end if;

      new.bib_number := v_bib;
    end if;
  end if;
  return new;
end;
$$ language plpgsql;

-- ---------------------------------------------------------------------------
-- 3. BIB folders: a 3xxxx BIB is filed by its own number, like a 7xxxx one
-- ---------------------------------------------------------------------------
-- 0046's kit_bib_bin with one change: 3xxxx beside 7xxxx.
create or replace function kit_bib_bin(p_reg uuid)
returns text as $$
declare
  v_event uuid;
  v_prefix text;
  v_bib text;
begin
  select r.event_id, tc.bib_prefix, r.bib_number into v_event, v_prefix, v_bib
  from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
  where r.id = p_reg;

  if v_bib ~ '^[37]\d{4}$' then
    v_prefix := left(v_bib, 1);
  end if;
  if v_bib is null or v_bib = 'SUPERHERO' or v_prefix is null or v_bib !~ '^\d+$' then
    return 'BF-MISC';
  end if;
  return kit_bib_folder_code(v_prefix, v_bib, kit_bib_folder_size(v_event));
end;
$$ language plpgsql stable;

-- One row per folder holding a paid runner's BIB (not SUPERHERO): how many BIBs, how many of them expo and
-- corporate, and the categories. Same rules as kit_bib_bin.
create or replace function kit_bib_folder_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  )
  select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'BF-MISC'
              else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end as folder,
         count(*)::int,
         (count(*) filter (where rr.channel is distinct from 'corporate'))::int,
         (count(*) filter (where rr.channel = 'corporate'))::int,
         array_agg(distinct rr.category order by rr.category)
  from rr cross join sz
  group by 1
  order by 1
$$ language sql stable;

-- ---------------------------------------------------------------------------
-- 4. Other Registrations holding a 7xxxx BIB: the next 3xxxx number, oldest first
-- ---------------------------------------------------------------------------
-- Clearing the number makes set_bib_number give the next one from prefix 3 on the same update (paid, BIB ticked).
do $$
declare
  r record;
begin
  for r in
    select g.id from registrations g
    where g.payment_method = 'other' and g.payment_status = 'paid' and g.kit_bib
      and g.bib_number ~ '^7\d{4}$'
      and not exists (select 1 from kit_order_runners kr where kr.registration_id = g.id)
      and not exists (select 1 from kit_order_lines l where l.registration_id = g.id and l.status <> 'cancelled')
    order by g.event_id, g.created_at, g.id
  loop
    update registrations set bib_number = null where id = r.id;
  end loop;
end $$;

commit;

-- Check: paid Other Registrations by series. "7 series (in a kit order)" should be 0: any there kept their number.
select e.slug as event,
       count(*) filter (where r.bib_number ~ '^3\d{4}$') as "30000 series",
       count(*) filter (where r.bib_number ~ '^7\d{4}$') as "7 series (in a kit order)",
       count(*) filter (where r.bib_number is null) as "no BIB"
from registrations r join events e on e.id = r.event_id
where r.payment_method = 'other' and r.payment_status = 'paid'
group by e.slug
order by e.slug;
