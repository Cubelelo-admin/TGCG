-- Picker siren delay (design: docs/siren-delay-design.md; plan: docs/siren-delay-plan.md, 12 Dec 2026).
--
-- A new picker offer on an open screen chimes once; the siren starts only when the offer is still unanswered
-- siren_after_s seconds after it was made (0 = at once). Set per event on Configuration -> Volunteers.
--
--   kit_stock_settings    siren_after_s int not null default 10, check 0-60.
--   new                   kit_siren_settings(event, seconds, by): saves it, one kit_log line per change.
--
-- Safe to re-run. Service role only, like every kit function.

begin;

alter table kit_stock_settings add column if not exists siren_after_s int not null default 10;
alter table kit_stock_settings drop constraint if exists kit_stock_settings_siren_after_s_check;
alter table kit_stock_settings add constraint kit_stock_settings_siren_after_s_check
  check (siren_after_s between 0 and 60);

create or replace function kit_siren_settings(p_event_id uuid, p_seconds int, p_admin text) returns jsonb as $$
declare
  v_old int;
begin
  if p_seconds is null or p_seconds not between 0 and 60 then
    return jsonb_build_object('ok', false, 'message', 'Siren after 0 to 60 seconds');
  end if;
  select siren_after_s into v_old from kit_stock_settings where event_id = p_event_id;
  if v_old = p_seconds then
    return jsonb_build_object('ok', true, 'message',
      case when p_seconds = 0 then 'The siren already starts straight away'
           else 'The siren already starts after ' || p_seconds || ' s' end);
  end if;
  insert into kit_stock_settings (event_id, siren_after_s, updated_by, updated_at)
  values (p_event_id, p_seconds, p_admin, now())
  on conflict (event_id) do update
    set siren_after_s = excluded.siren_after_s, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  insert into kit_log (event_id, action, detail, actor)
  values (p_event_id, 'siren-settings', 'siren after ' || p_seconds || ' s', p_admin);
  return jsonb_build_object('ok', true, 'message',
    case when p_seconds = 0 then 'The siren now starts straight away'
         else 'The siren now starts after ' || p_seconds || ' s unanswered' end);
end;
$$ language plpgsql;

revoke execute on function kit_siren_settings(uuid, int, text) from public, anon, authenticated;
grant execute on function kit_siren_settings(uuid, int, text) to service_role;

commit;
