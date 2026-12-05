import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/admin-auth";
import { createSiteAssetUploadUrl, isSiteAssetId, recordSiteAssetUpload } from "@/lib/site-assets";

export const runtime = "nodejs";

/**
 * Replacing a race-info PDF, in two steps (the PDF itself never comes through here, because Vercel
 * refuses request bodies over 4.5 MB):
 *   { action: "start" }                 -> { path, token }: a one-time signed upload link for the browser
 *   { action: "finish", filename }      -> checks the file landed and records it
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession();
  if (!session?.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!isSiteAssetId(id)) {
    return NextResponse.json({ error: "Unknown asset" }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { action?: unknown; filename?: unknown } | null;

  if (body?.action === "start") {
    const result = await createSiteAssetUploadUrl(id);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ path: result.path, token: result.token });
  }

  if (body?.action === "finish") {
    const filename = typeof body.filename === "string" ? body.filename.trim().slice(0, 200) : "";
    if (!filename) return NextResponse.json({ error: "Missing file name" }, { status: 400 });
    const result = await recordSiteAssetUpload(id, filename);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
