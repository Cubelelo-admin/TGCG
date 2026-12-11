import { NextResponse } from "next/server";
import { requireApiPage } from "@/lib/admin-auth";
import { notifyRegistrationPaid } from "@/lib/notify";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const gate = await requireApiPage("registrations", "edit");
  if (gate.refusal) return gate.refusal;

  const { registrationId } = await request.json().catch(() => ({}));
  if (!registrationId) {
    return NextResponse.json({ error: "Missing registrationId" }, { status: 400 });
  }

  await notifyRegistrationPaid(registrationId);
  return NextResponse.json({ ok: true });
}
