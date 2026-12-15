-- 0066 Restock, one task at a time (15 Dec 2026). Each restock volunteer is given one open call (kit_bin_alerts) of
-- their own, so two people never fetch for the same floor box. The claim is made by the app (src/lib/expo.ts,
-- loadRestockBoard) on each restock poll, with a conditional update: an open call with no claim, oldest first.
--
--   claimed_by     the volunteer's sign-in (lower case) while the call is theirs; null = free
--   claimed_at     when they were given it
--   claim_seen_at  their last poll while holding it; a claim not seen for 3 minutes is freed (phone locked, gone)
--
-- Nothing else changes: raising, refilling and resolving calls work as before, and a resolved call keeps its last
-- claim only as history. Safe to re-run. Service role only, like every kit table.

begin;

alter table kit_bin_alerts add column if not exists claimed_by text;
alter table kit_bin_alerts add column if not exists claimed_at timestamptz;
alter table kit_bin_alerts add column if not exists claim_seen_at timestamptz;

create index if not exists kit_bin_alerts_claim_idx on kit_bin_alerts (event_id, claimed_by) where status = 'open';

commit;
