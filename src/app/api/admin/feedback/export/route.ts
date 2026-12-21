import { NextResponse } from "next/server";
import { requireApiPage } from "@/lib/admin-auth";
import { seesContact } from "@/lib/access";
import { getAdminEvent } from "@/lib/admin-event";
import { loadFeedback } from "@/lib/feedback";
import { FEEDBACK_RACES, FEEDBACK_RATINGS } from "@/lib/feedback-shared";

export const runtime = "nodejs";

function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

/**
 * Race feedback (0087) as CSV for the selected event, for anyone who can open Registrations. Names and mobiles are
 * only in it with runner contact details on (the columns are left out otherwise).
 */
export async function GET() {
  const gate = await requireApiPage("registrations", "view");
  if (gate.refusal) return gate.refusal;
  const contact = seesContact(gate.session);
  const { event } = await getAdminEvent();
  if (!event) return NextResponse.json({ error: "No active event" }, { status: 404 });

  const { rows, error } = await loadFeedback(event.id, contact);
  if (error) return NextResponse.json({ error: "Export failed. Has migration 0087 been applied?" }, { status: 500 });

  const race = Object.fromEntries(FEEDBACK_RACES.map((r) => [r.value, r.en]));
  const header = ["sent_at", ...(contact ? ["name", "phone"] : []), "race", "bib", ...FEEDBACK_RATINGS.map((r) => r.en), "best_thing", "next_time", "could_not_attend"];
  const lines = [header.map(csvEscape).join(",")];
  for (const r of rows) {
    lines.push(
      [
        new Date(r.updated_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
        ...(contact ? [r.name, r.phone] : []),
        race[r.race] ?? r.race,
        r.bib,
        ...FEEDBACK_RATINGS.map((x) => r[x.key]),
        r.best_thing,
        r.next_time,
        r.could_not_attend,
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  // BOM so Excel opens the Hindi text as UTF-8.
  return new NextResponse("\uFEFF" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}-feedback-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
