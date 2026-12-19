-- 0087 Single BIBs filed outside a file's range (19 Dec 2026, expo day).
-- A BIB file holds one run of numbers (kit_bib_file_fills: FA-12 is 30031–30060). Spare BIBs given to runners whose
-- printed BIB was taken out (40055 and 40057, put in FA-12) fall outside every run, so the picker read "Not in a file
-- yet". A file can now also hold single numbers outside its run:
--
--   kit_bib_file_extras         event, bib, code: this BIB is in this file, whatever the runs say.
--   kit_bib_bin                 0065's, with the extras first.
--   kit_bib_unfiled             0065's, an extra BIB counts as filed.
--   kit_bib_file_extra_add      put one BIB in a filled file (logged 'file-extra'); the waiting BIB lines of open expo
--                               orders follow, as after a file fill.
--   kit_bib_file_extra_remove   take it out again.
--   once, here                  tgcg-2026: 40055 and 40057 in FA-12.
--
-- Service-role only, like the other kit functions. Safe to re-run.

begin;

create table if not exists kit_bib_file_extras (
  event_id uuid not null,
  bib int not null check (bib >= 0),
  code text not null,
  added_by text,
  added_at timestamptz not null default now(),
  primary key (event_id, bib),
  foreign key (event_id, code) references kit_bib_file_fills (event_id, code) on delete cascade
);
alter table kit_bib_file_extras enable row level security;

create or replace function kit_bib_bin(p_reg uuid)
returns text language sql stable as $$
  select coalesce((
    select e.code
    from registrations r join kit_bib_file_extras e on e.event_id = r.event_id
    where r.id = p_reg and r.bib_number ~ '^\d{1,9}$'
      and e.bib = (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end)
  ), (
    select f.code
    from registrations r join kit_bib_file_fills f on f.event_id = r.event_id and f.race <> 'SUPERHERO'
    where r.id = p_reg and r.bib_number ~ '^\d{1,9}$'
      and (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end) between f.first_bib and f.last_bib
    limit 1), 'NO-FILE')
$$;

create or replace function kit_bib_unfiled(p_event_id uuid)
returns table(race text, n integer) language sql stable as $$
  select x.race, x.n from (
    select kit_bib_race_name(case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1)
                                  else tc.bib_prefix end) race,
           count(*)::int n
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number ~ '^\d{1,9}$'
      and not exists (select 1 from kit_bib_file_fills f
                      where f.event_id = p_event_id and f.race <> 'SUPERHERO'
                        and (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end)
                            between f.first_bib and f.last_bib)
      and not exists (select 1 from kit_bib_file_extras e
                      where e.event_id = p_event_id
                        and e.bib = (case when r.bib_number ~ '^\d{1,9}$' then r.bib_number::int end))
    group by 1
    union all
    select 'SUPERHERO', greatest(
      (select count(*) from registrations r
       where r.event_id = p_event_id and r.payment_status = 'paid' and r.bib_number = 'SUPERHERO')
      - coalesce((select sum(f.count) from kit_bib_file_fills f where f.event_id = p_event_id and f.race = 'SUPERHERO'), 0),
      0)::int
  ) x
  where x.race is not null
  order by coalesce(array_position(array['42K', '21K', '10K', '6K', 'Other', 'SUPERHERO'], x.race), 99), x.race
$$;

-- The waiting BIB lines of open expo orders follow the files (as kit_bib_file_fill does).
create or replace function kit_bib_lines_rebin(p_event_id uuid)
returns int language plpgsql as $$
declare
  v_moved int;
begin
  update kit_order_lines l set bin_code = kit_bib_bin(l.registration_id), opened_at = null
  from kit_orders o
  where o.id = l.order_id and o.event_id = p_event_id and o.kind = 'expo' and o.status = 'picking'
    and l.kind = 'bib' and l.status = 'pending' and l.picked_at is null
    and l.bin_code is distinct from kit_bib_bin(l.registration_id);
  get diagnostics v_moved = row_count;
  return v_moved;
end;
$$;

create or replace function kit_bib_file_extra_add(p_event_id uuid, p_code text, p_bib text, p_actor text)
returns jsonb language plpgsql as $$
declare
  v_code text := upper(trim(coalesce(p_code, '')));
  v_bib text := trim(coalesce(p_bib, ''));
  v_fill kit_bib_file_fills;
  v_was text;
  v_who text;
  v_moved int;
begin
  perform pg_advisory_xact_lock(hashtext('kit_file_fill:' || p_event_id::text));
  if v_bib !~ '^\d{1,9}$' then
    return jsonb_build_object('ok', false, 'message', 'That isn''t a BIB number: ' || v_bib);
  end if;
  select * into v_fill from kit_bib_file_fills where event_id = p_event_id and code = v_code;
  if not found or v_fill.race = 'SUPERHERO' then
    return jsonb_build_object('ok', false, 'message', v_code || ' isn''t a filled BIB file');
  end if;
  select code into v_was from kit_bib_file_extras where event_id = p_event_id and bib = v_bib::int;
  select full_name into v_who from registrations
  where event_id = p_event_id and payment_status = 'paid' and bib_number = v_bib limit 1;

  insert into kit_bib_file_extras (event_id, bib, code, added_by, added_at)
  values (p_event_id, v_bib::int, v_code, p_actor, now())
  on conflict (event_id, bib) do update set code = excluded.code, added_by = excluded.added_by, added_at = excluded.added_at;
  v_moved := kit_bib_lines_rebin(p_event_id);

  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'file-extra',
    'BIB ' || v_bib || coalesce(' (' || v_who || ')', ' (no runner)') || ' put in ' || v_code
      || ' outside its run ' || v_fill.first_bib || '–' || v_fill.last_bib
      || coalesce('; was in ' || nullif(v_was, v_code), ''),
    p_actor);
  return jsonb_build_object('ok', true, 'code', v_code, 'bib', v_bib, 'runner', v_who, 'linesMoved', v_moved,
    'message', 'BIB ' || v_bib || ' is in ' || v_code);
end;
$$;

create or replace function kit_bib_file_extra_remove(p_event_id uuid, p_bib text, p_actor text)
returns jsonb language plpgsql as $$
declare
  v_bib text := trim(coalesce(p_bib, ''));
  v_code text;
  v_moved int;
begin
  perform pg_advisory_xact_lock(hashtext('kit_file_fill:' || p_event_id::text));
  if v_bib !~ '^\d{1,9}$' then
    return jsonb_build_object('ok', false, 'message', 'That isn''t a BIB number: ' || v_bib);
  end if;
  delete from kit_bib_file_extras where event_id = p_event_id and bib = v_bib::int returning code into v_code;
  if v_code is null then
    return jsonb_build_object('ok', true, 'message', 'BIB ' || v_bib || ' wasn''t filed on its own');
  end if;
  v_moved := kit_bib_lines_rebin(p_event_id);
  insert into kit_log (event_id, box_code, action, detail, actor)
  values (p_event_id, v_code, 'file-extra', 'BIB ' || v_bib || ' taken out of ' || v_code, p_actor);
  return jsonb_build_object('ok', true, 'code', v_code, 'bib', v_bib, 'linesMoved', v_moved,
    'message', 'BIB ' || v_bib || ' is no longer in ' || v_code);
end;
$$;

revoke all on function kit_bib_lines_rebin(uuid) from public, anon, authenticated;
revoke all on function kit_bib_file_extra_add(uuid, text, text, text) from public, anon, authenticated;
revoke all on function kit_bib_file_extra_remove(uuid, text, text) from public, anon, authenticated;
grant execute on function kit_bib_lines_rebin(uuid) to service_role;
grant execute on function kit_bib_file_extra_add(uuid, text, text, text) to service_role;
grant execute on function kit_bib_file_extra_remove(uuid, text, text) to service_role;

-- Once, here: the spare BIBs 40055 (Romita Powar) and 40057 (Siddharth Borkar) were put in FA-12.
select kit_bib_file_extra_add(e.id, 'FA-12', b, 'admin (via Claude)')
from events e cross join (values ('40055'), ('40057')) v(b)
where e.slug = 'tgcg-2026'
  and exists (select 1 from kit_bib_file_fills f where f.event_id = e.id and f.code = 'FA-12')
  and not exists (select 1 from kit_bib_file_extras x where x.event_id = e.id and x.bib = v.b::int);

commit;
