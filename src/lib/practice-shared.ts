import type { VolunteerRole } from "@/lib/admin-auth";

/*
 * The volunteer app's practice run (docs/v-practice-run-design.md). Part 1 has scripts for the desk and the picker;
 * Part 2 adds handover, restock, inbound and print. The TV screen needs none. Client-safe: the volunteer app, the
 * Volunteers card and the APIs share it.
 */

export const PRACTICE_ROLES = ["desk", "picker"] as const satisfies readonly VolunteerRole[];
export type PracticeRole = (typeof PRACTICE_ROLES)[number];

/** True for a role whose practice run exists (Part 1: desk, picker). */
export const hasPracticeScript = (role: string | null | undefined): role is PracticeRole =>
  (PRACTICE_ROLES as readonly string[]).includes(role ?? "");

/** A finished practice (kit_practice, 0059). */
export type PracticeRecord = { role: VolunteerRole; finishedAt: string };
