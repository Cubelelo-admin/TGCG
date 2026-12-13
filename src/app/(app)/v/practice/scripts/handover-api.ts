import { PRETEND_PHOTO_PATH, type ReceiverCheckApi } from "../../../admin/(protected)/kit/handover/ReceiverCheck";
import { PRETEND } from "../practice-codes";
import { RAVI } from "./data";

/*
 * The handover practice's receiver check (docs/v-practice-run-part2-design.md 2.3, 7.4 point 4): Ravi only, code
 * 482913. It sends no WhatsApp message, checks nothing on a server and uploads no photo: the camera's photo stays a
 * local preview in ReceiverCheck, released when the run ends. Each answer has ReceiverCheck's usual shape.
 */

/** What the script hears. */
export interface PretendCheckEvents {
  /** Send code to Ravi. */
  sent: () => void;
  /** Send code to someone else (choice O). */
  wrongPerson: () => void;
  /** 482913. */
  verified: () => void;
  /** Any other code; the tries left after it (never below 1). */
  wrongCode: (left: number) => void;
  adminCode: () => void;
  /** A camera photo. */
  photo: () => void;
}

export const wrongCodeText = (left: number) =>
  `That code doesn't match: ${left} ${left === 1 ? "try" : "tries"} left. Ask Ravi to read it again.`;

export function pretendCheckApi(triesLeft: number, on: PretendCheckEvents): ReceiverCheckApi {
  return {
    sendCode: async (_group, receiverId) => {
      if (receiverId !== RAVI.id) {
        on.wrongPerson();
        return { ok: false, message: "Ravi is the one at the desk: pick Ravi." };
      }
      on.sent();
      return { ok: true, message: `Code sent to ${RAVI.name} on WhatsApp`, codeId: "practice-code", resendAfterSeconds: 30 };
    },
    verifyCode: async (_codeId, code) => {
      if (code === PRETEND.handoverCode) {
        on.verified();
        return { ok: true, codeId: "practice-code", verifiedBy: "otp" };
      }
      const left = Math.max(1, triesLeft - 1);
      on.wrongCode(left);
      return { ok: false, message: wrongCodeText(left) };
    },
    adminCode: async () => {
      on.adminCode();
      return { ok: false, message: "No admin code in the practice: use the WhatsApp code." };
    },
    uploadPhoto: async () => {
      on.photo();
      return { ok: true, path: PRETEND_PHOTO_PATH };
    },
  };
}
