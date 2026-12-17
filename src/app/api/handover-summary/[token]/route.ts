import { NextResponse } from "next/server";
import { orderOfToken } from "@/lib/handover-summary-link";
import { handoverSummaryPdf, loadHandoverSummary, summaryFileName } from "@/lib/handover-summary";

export const runtime = "nodejs";

/**
 * A corporate order's handover summary as a PDF (17 Dec): the link the desk shows as a QR after a sign-off, for the
 * receiver to scan. No sign-in: the token is the order id and its signature (handover-summary-link.ts). Made fresh on
 * every open, so a later part shows up. ?download=1 saves it rather than opening it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const orderId = orderOfToken(token);
  if (!orderId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const summary = await loadHandoverSummary(orderId);
  if (!summary) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const pdf = await handoverSummaryPdf(summary);
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${summaryFileName(summary)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
