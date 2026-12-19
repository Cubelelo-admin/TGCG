-- 0084 Category-change POC names in the same case as registrations' (16 Dec 2026).
--
-- 0027 normalises registrations.poc_name (tgcg_acronym_case: "vinay" -> "Vinay", short ALL-CAPS words kept), but
-- registration_adjustments.poc_name (0024) was stored as typed: the dashboard's By Group POC table showed "vinay" and
-- "Vinay" as two POCs. Now the same rule runs on every adjustment written, and the existing ones are backfilled
-- (merges "vinay" into "Vinay"). Safe to re-run.

begin;

create or replace function registration_adjustments_normalize_text() returns trigger as $$
begin
  new.poc_name := tgcg_acronym_case(new.poc_name);
  return new;
end;
$$ language plpgsql;

drop trigger if exists registration_adjustments_normalize_text on registration_adjustments;
create trigger registration_adjustments_normalize_text
before insert or update of poc_name on registration_adjustments
for each row execute function registration_adjustments_normalize_text();

-- Backfill: only the rows whose name changes.
update registration_adjustments set poc_name = tgcg_acronym_case(poc_name)
where poc_name is not null and poc_name is distinct from tgcg_acronym_case(poc_name);

revoke execute on function registration_adjustments_normalize_text() from public, anon, authenticated;

commit;
