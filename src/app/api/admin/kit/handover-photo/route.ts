import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { z } from "zod";
import { getAdminSession, levelRefusal } from "@/lib/admin-auth";
import { needEdit } from "@/lib/access";
import { createServiceClient } from "@/lib/supabase/server";
import { HANDOVER_PHOTO_BUCKET } from "@/lib/kit";

export const runtime = "nodejs";

/** After shrinking on the phone a photo is ~200–400 KB; the bucket also caps at 2 MB. */
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Corporate day-0 handover photo of the receiver with the boxes (0042). Uploaded on its own before Sign off, so
 * the handover call stays small JSON; kit_handover then stores the returned path (once). Admins and handover
 * volunteers only. The bucket is private: admins view it through a short signed URL.
 */
export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session?.role) return NextResponse.json({ ok: false, message: "Signed out: reload and sign in again" }, { status: 401 });
  if (session.role === "staff") {
    // An upload: Edit on Corporate (choice E). Viewing a photo is the kit route's handover-photo-url (View).
    const refusal = levelRefusal(session, needEdit("corporate"));
    if (refusal) return refusal;
  } else if (!session.authorized && session.role !== "handover") {
    return NextResponse.json({ ok: false, message: "Your role can't do that" }, { status: 403 });
  }

  const form = await request.formData().catch(() => null);
  const eventId = z.string().uuid().safeParse(form?.get("eventId"));
  const photo = form?.get("photo");
  if (!eventId.success || !(photo instanceof File)) {
    return NextResponse.json({ ok: false, message: "Take the photo again" }, { status: 400 });
  }
  if (photo.size === 0 || photo.size > MAX_BYTES) {
    return NextResponse.json({ ok: false, message: "This photo is too large: take it again with the camera" }, { status: 400 });
  }
  const bytes = Buffer.from(await photo.arrayBuffer());
  // JPEG only (the phone converts it): check the magic bytes, not just the claimed type.
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return NextResponse.json({ ok: false, message: "Take the photo again with the camera" }, { status: 400 });
  }

  const path = `${eventId.data}/${randomUUID()}.jpg`;
  const supabase = createServiceClient();
  const { error } = await supabase.storage
    .from(HANDOVER_PHOTO_BUCKET)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
  if (error) {
    console.error("handover photo upload failed", error);
    return NextResponse.json({ ok: false, message: "Could not upload the photo: try again" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, path });
}
