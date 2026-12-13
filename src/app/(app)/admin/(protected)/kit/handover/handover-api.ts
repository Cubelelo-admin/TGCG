"use client";

import { postKit } from "../ScanInput";
import type { ReceiverCheckApi } from "./ReceiverCheck";

/**
 * The receiver check's real calls (0042), moved as they were from ReceiverCheck.tsx: the WhatsApp code, its check, an
 * admin's code and the photo upload. The order desk passes them to ReceiverCheck; a practice run passes its own.
 */
export function handoverApi(eventId: string): ReceiverCheckApi {
  return {
    sendCode: (group, receiverId) =>
      postKit<{ codeId?: string; resendAfterSeconds?: number; retryAfterSeconds?: number }>({
        action: "handover-send-code",
        eventId,
        group,
        receiverId,
      }),
    verifyCode: (codeId, code) =>
      postKit<{ codeId?: string; verifiedBy?: "otp" | "override" }>({ action: "handover-verify-code", codeId, code }),
    adminCode: (group, code) =>
      postKit<{ codeId?: string; verifiedBy?: "otp" | "override" }>({ action: "handover-admin-code", eventId, group, code }),
    uploadPhoto: async (photo) => {
      const form = new FormData();
      form.set("eventId", eventId);
      form.set("photo", photo);
      try {
        return (await (await fetch("/api/admin/kit/handover-photo", { method: "POST", body: form })).json()) as {
          ok?: boolean;
          path?: string;
          message?: string;
        };
      } catch {
        return { ok: false, message: "No connection: try again" };
      }
    },
  };
}
