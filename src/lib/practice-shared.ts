import type { VolunteerRole } from "@/lib/admin-auth";

/*
 * The volunteer app's practice run (docs/v-practice-run-design.md; Part 2: docs/v-practice-run-part2-design.md).
 * A role joins PRACTICE_ROLES in the push that ships its script: v/practice/scripts/index.ts must then have it (tsc
 * checks). Print and the TV screen never get one. Client-safe: the volunteer app, the Volunteers card, the practice
 * sheet and the APIs share it.
 */

export const PRACTICE_ROLES = ["desk", "picker", "handover", "restock", "inbound", "kits"] as const satisfies readonly VolunteerRole[];
export type PracticeRole = (typeof PRACTICE_ROLES)[number];

/** Roles with no practice run (Part 2 spec 1): "Not needed" on Volunteers. */
export const NO_PRACTICE = ["print", "tv"] as const satisfies readonly VolunteerRole[];
/** Every role that has, or will have, a practice run: a script's role. */
export type ScriptRole = Exclude<VolunteerRole, (typeof NO_PRACTICE)[number]>;

/** True for a role whose practice run has shipped. */
export const hasPracticeScript = (role: string | null | undefined): role is PracticeRole =>
  (PRACTICE_ROLES as readonly string[]).includes(role ?? "");

/** True for print and tv. */
export const needsNoPractice = (role: string | null | undefined) => (NO_PRACTICE as readonly string[]).includes(role ?? "");

/** A finished practice (kit_practice, 0059). */
export type PracticeRecord = { role: VolunteerRole; finishedAt: string };

/** The practice sheet's pages (Part 2 spec 3.3), in menu order. desk is the Desk and Picker page. */
export const SHEET_PAGES = [
  { page: "desk", label: "Desk and Picker" },
  { page: "handover", label: "Handover" },
  { page: "restock", label: "Restock" },
  { page: "inbound", label: "Inbound" },
  { page: "kits", label: "Kits" },
] as const;
export type SheetPage = (typeof SHEET_PAGES)[number]["page"];

/** The pages whose practice has shipped: the sheet menu, and what "All pages" draws. */
export const shippedSheetPages = () => SHEET_PAGES.filter((p) => p.page === "desk" || hasPracticeScript(p.page));
