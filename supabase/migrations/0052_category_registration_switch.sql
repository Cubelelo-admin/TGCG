-- 0052: switch a race category on or off for the public registration form (8 Dec 2026, the user's request).
--
-- A category switched off shows "Not available / उपलब्ध नहीं" on the public form (/register and /register/<event>),
-- can't be picked there, and the public register API refuses it. Only the public form reads the switch: bulk import,
-- Other registrations, the admin edit screen and payments for registrations already made are not affected.
-- The admin dashboard's "Registration form" card switches it, and records who did it and when.
--
-- Every category starts open, so nothing changes until an admin switches one off. Safe to re-run.
-- Kit alerts and screens, planned as 0052, move to 0053.

alter table ticket_categories add column if not exists public_open boolean not null default true;
alter table ticket_categories add column if not exists public_open_changed_by text;
alter table ticket_categories add column if not exists public_open_changed_at timestamptz;

comment on column ticket_categories.public_open is
  'Open on the public registration form. false = "Not available" there; bulk import, Other registrations and admin edits ignore it (0052).';
