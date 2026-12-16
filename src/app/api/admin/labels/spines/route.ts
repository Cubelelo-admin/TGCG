import { NextResponse } from "next/server";
import { requireApiPage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { fileSeries, lastSeries } from "@/lib/codes";
import { loadFileSeries, loadFilesPerSeries } from "@/lib/inventory";
import { spineSheetPdf } from "@/lib/spine-sheet";

export const runtime = "nodejs";

/**
 * GET: the BIB file spine sheet (16 Dec) as a PDF download, for the print shop. ?from=A&to=E picks the series; by
 * default FA up to the event's last series (FE for tgcg-2026), as the Labels page's BIB files. Labels only print: View.
 */
export async function GET(request: Request) {
  const gate = await requireApiPage("labels", "view");
  if (gate.refusal) return gate.refusal;
  const { event } = await getAdminEvent();
  if (!event) return NextResponse.json({ error: "No event found" }, { status: 404 });

  const params = new URL(request.url).searchParams;
  const letter = (v: string | null, d: string) => (v && /^[A-Z]$/i.test(v) ? v.toUpperCase() : d);
  const [series, perSeries] = await Promise.all([loadFileSeries(event.id), loadFilesPerSeries(event.id)]);
  const from = letter(params.get("from"), "A");
  const to = letter(params.get("to"), series < 26 ? lastSeries(series) : "F");
  const codes = fileSeries(from, to < from ? from : to, perSeries);

  const pdf = await spineSheetPdf(codes);
  const name = `BIB file spines ${codes[0]} to ${codes[codes.length - 1]}.pdf`;
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
