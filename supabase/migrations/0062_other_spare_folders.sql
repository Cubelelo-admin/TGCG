-- Spare Other BIB folders (design: docs/other-spare-folders-design.md; plan: docs/other-spare-folders-plan.md,
-- 13 Dec 2026).
--
-- Other Registrations take BIBs from 30001 up (0054), mostly at the expo, so their folders must exist before they do.
-- The folder list always holds the first N folders of the 3 series, empty or not. Set per event on Inventory ->
-- Storage -> BIB folders.
--
--   kit_stock_settings       other_spare_folders int not null default 3, check 0-20.
--   new                      kit_other_spare_folders(event): N, 3 when there is no row.
--   kit_bib_folder_list      0054's, plus the empty spares (0 BIBs); every 3-series folder's categories are {Other}.
--   new                      kit_other_folders_save(event, count, by): saves N, one kit_log line per change; refuses
--                            to drop a folder that is put away.
--
-- Put-away, the print check and the corporate folder scan read kit_bib_folder_list, so they take the spares as they
-- are. Safe to re-run. Service role only, like every kit function.

begin;

alter table kit_stock_settings add column if not exists other_spare_folders int not null default 3;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_other_spare_folders_check;
alter table kit_stock_settings add constraint kit_stock_settings_other_spare_folders_check
  check (other_spare_folders between 0 and 20);

create or replace function kit_other_spare_folders(p_event_id uuid) returns int as $$
  select coalesce((select other_spare_folders from kit_stock_settings where event_id = p_event_id), 3)
$$ language sql stable;

-- 0054's list (same rules as kit_bib_bin), plus the first N folders of the 3 series when no BIB is in them yet.
create or replace function kit_bib_folder_list(p_event_id uuid)
returns table (code text, bibs int, expo int, corporate int, categories text[]) as $$
  with sz as (select kit_bib_folder_size(p_event_id) as n),
  rr as (
    select r.bib_number as bib, r.kit_channel as channel, tc.name as category,
           case when r.bib_number ~ '^[37]\d{4}$' then left(r.bib_number, 1) else tc.bib_prefix end as prefix
    from registrations r join ticket_categories tc on tc.id = r.ticket_category_id
    where r.event_id = p_event_id and r.payment_status = 'paid'
      and r.bib_number is not null and r.bib_number <> 'SUPERHERO'
  ),
  used as (
    select case when rr.prefix is null or rr.bib !~ '^\d+$' then 'BF-MISC'
                else kit_bib_folder_code(rr.prefix, rr.bib, sz.n) end as folder,
           count(*)::int as n_bibs,
           (count(*) filter (where rr.channel is distinct from 'corporate'))::int as n_expo,
           (count(*) filter (where rr.channel = 'corporate'))::int as n_corp,
           array_agg(distinct rr.category order by rr.category) as cats,
           bool_and(rr.prefix = '3' and rr.bib ~ '^\d+$') as other
    from rr cross join sz
    group by 1
  ),
  spare as (
    select kit_bib_folder_code('3', (30000 + (g - 1) * sz.n + 1)::text, sz.n) as folder
    from sz cross join generate_series(1, kit_other_spare_folders(p_event_id)) g
    where (g - 1) * sz.n + 1 <= 9999
  ),
  allf as (
    select u.folder, u.n_bibs, u.n_expo, u.n_corp, u.cats, coalesce(u.other, false) as other from used u
    union all
    select s.folder, 0, 0, 0, null::text[], true from spare s
    where not exists (select 1 from used u where u.folder = s.folder)
  )
  select a.folder, a.n_bibs, a.n_expo, a.n_corp, case when a.other then array['Other'] else a.cats end
  from allf a
  order by 1
$$ language sql stable;

create or replace function kit_other_folders_save(p_event_id uuid, p_count int, p_admin text) returns jsonb as $$
declare
  v_old int;
  v_before text[];
  v_after text[];
  v_drop text;
begin
  if p_count is null or p_count not between 0 and 20 then
    return jsonb_build_object('ok', false, 'message', 'Spare Other folders: 0 to 20');
  end if;
  -- Lock the settings row (made with today's other values if missing): a folder put away waits for this.
  insert into kit_stock_settings (event_id) values (p_event_id) on conflict (event_id) do nothing;
  select other_spare_folders into v_old from kit_stock_settings where event_id = p_event_id for update;
  if v_old = p_count then
    return jsonb_build_object('ok', true, 'message', 'Spare Other folders are already ' || p_count);
  end if;

  select coalesce(array_agg(f.code), '{}') into v_before from kit_bib_folder_list(p_event_id) f;
  begin
    update kit_stock_settings set other_spare_folders = p_count, updated_by = p_admin, updated_at = now()
    where event_id = p_event_id;
    select coalesce(array_agg(f.code), '{}') into v_after from kit_bib_folder_list(p_event_id) f;
    select b.code into v_drop from kit_bib_folders b
    where b.event_id = p_event_id and b.code = any (v_before) and not (b.code = any (v_after))
    order by b.code desc limit 1;
    if v_drop is not null then
      raise exception 'drop';   -- undoes the update above; v_drop keeps its value
    end if;
  exception when raise_exception then
    return jsonb_build_object('ok', false, 'message', v_drop || ' is put away: keep at least '
      || ((substring(v_drop from '^BF-3(\d{4})-')::int - 1) / kit_bib_folder_size(p_event_id) + 1)
      || ' spare Other folders');
  end;

  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'other-folders', 'spare Other folders ' || v_old || ' → ' || p_count, p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when p_count = 0 then 'No spare Other folders now: a folder appears once an Other BIB is in it'
         else 'Spare Other folders now ' || p_count || ': print the new folder labels' end);
end;
$$ language plpgsql;

revoke execute on function kit_other_spare_folders(uuid) from public, anon, authenticated;
grant execute on function kit_other_spare_folders(uuid) to service_role;
revoke execute on function kit_other_folders_save(uuid, int, text) from public, anon, authenticated;
grant execute on function kit_other_folders_save(uuid, int, text) to service_role;

commit;
