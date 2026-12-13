import { Card, Icon } from "@/components/ds";
import { ResultBanner, type Banner } from "../../../admin/(protected)/kit/ScanInput";
import { HandoverList, HandoverOrderCard, type PartAsk } from "../../../admin/(protected)/kit/handover/HandoverViews";
import ReceiverCheck from "../../../admin/(protected)/kit/handover/ReceiverCheck";
import type { ScanVerdict } from "../../../admin/(protected)/kit/sound";
import { PRETEND, pretendFor, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { ACME, ACME_ORDER, NORTHWIND } from "./data";
import { pretendCheckApi, wrongCodeText } from "./handover-api";

/*
 * The handover practice (docs/v-practice-run-part2-design.md 2.3): eight steps. Open Acme Labs' order, scan both boxes
 * out, check Ravi (WhatsApp code, photo), sign off the part with 20 T-shirt XL still to come. The real views
 * (HandoverViews.tsx, ReceiverCheck) with pretend data and the pretend receiver check: nothing is sent.
 */

type HandoverRun = {
  scanned: string[];
  tries: number;
  codeSent: boolean;
  verified: boolean;
  photo: boolean;
  part: PartAsk | null;
  banner: Banner;
};

const BOXES: string[] = [PRETEND.box1, PRETEND.box2];
const PART_TEXT = "Still to come: 20 T-shirt XL. Hand over these 2 boxes now?";
/** ReceiverCheck's onChange: the run follows the api's answers instead. Stable, so its effect runs once. */
const IGNORE = () => undefined;

const NORTHWIND_TIP: Coach = { head: "Northwind Foods:", text: "they aren't here yet. Tap Acme Labs." };
const SHORT_TIP: Coach = { head: "Report short:", text: "for real it records what's missing. Here, carry on." };
const BACK_TIP: Coach = { head: "All orders:", text: "for real it goes back to the list. Here, stay with Acme Labs." };
const CANCEL_TIP: Coach = { head: "Cancel:", text: "then the boxes stay in Z-03. Here, hand over these 2." };
const ADMIN_TIP: Coach = { head: "Admin code:", text: "for real an admin reads you a code by phone. Here, use the WhatsApp code." };
const REFRESH_TIP: Coach = { head: "Refresh list:", text: "for real it reads the receivers an admin just added. Here, pick Ravi." };

/** Steps 2 and 3: one box scanned out. True = counted (beep), false = refused (low tone), as at the real desk. */
function scanBox(ctx: RunContext<HandoverRun>, raw: string): ScanVerdict {
  const code = raw.trim().toUpperCase();
  const { scanned } = ctx.state;
  if (!BOXES.includes(code)) {
    ctx.set({ banner: { ok: false, text: `${code} isn't waiting for this handover` } });
    ctx.coach(`${code} isn't waiting for this handover. Scan the labels on the boxes from ${PRETEND.zone}.`);
    return false;
  }
  if (scanned.includes(code)) {
    ctx.set({ banner: { ok: false, text: `${code} already scanned` } });
    ctx.coach(`${code} already scanned. Scan the other box.`);
    return false;
  }
  const next = [...scanned, code];
  ctx.next({ scanned: next, banner: { ok: true, text: `${next.length} of ${BOXES.length} boxes scanned out` } });
  return true;
}

/** The Pretend scan: a box not scanned yet. Its wrong code: another order's box, then the box already out. */
function boxPretend(scanned: string[]): Pretend | null {
  const left = BOXES.find((b) => !scanned.includes(b));
  const p = left ? pretendFor(left) : null;
  if (!p) return null;
  return scanned.length ? { ...p, wrongCode: pretendFor(scanned[0])?.code ?? p.wrongCode } : p;
}

/** Step 5: what Ravi's phone shows (pretend: the run sends nothing), and Try a wrong code (choice P). */
function WhatsAppBubble({ onWrong }: { onWrong: () => void }) {
  return (
    <div className="rounded-12 bg-[#E7FFDB] p-3 text-14 text-ink">
      <p className="flex items-center gap-1.5 text-12 font-semibold text-[#067647]">
        <Icon name="whatsapp" size={14} />
        Pretend WhatsApp · Ravi&apos;s phone
      </p>
      <p className="mt-1">
        TGCG handover code: <span className="font-semibold tracking-wide">{PRETEND.handoverCode}</span>. Read it to the
        volunteer.
      </p>
      <button type="button" onClick={onWrong} className="mt-2 text-14 font-medium text-link underline">
        Try a wrong code
      </button>
    </div>
  );
}

/** Steps 2–7: the real order card. One render function, so ReceiverCheck keeps its state from step to step. */
function orderScreen(ctx: RunContext<HandoverRun>) {
  const { state } = ctx;
  const wrongCode = (left: number) => {
    ctx.set({ tries: left });
    ctx.coach(wrongCodeText(left));
  };
  // Each moves the run on once only: a Resend or a Retake doesn't skip a step (choice O).
  const tookPhoto = () => {
    if (!state.photo) ctx.next({ photo: true });
  };
  const api = pretendCheckApi(state.tries, {
    sent: () => {
      if (!state.codeSent) ctx.next({ codeSent: true });
    },
    wrongPerson: () => ctx.coach("Ravi is the one at the desk: pick Ravi."),
    verified: () => {
      if (!state.verified) ctx.next({ verified: true });
    },
    wrongCode,
    adminCode: () => ctx.coach(ADMIN_TIP),
    photo: tookPhoto,
  });
  return (
    <HandoverOrderCard
      order={ACME_ORDER}
      banner={state.banner}
      busy={false}
      scanned={state.scanned}
      onScan={(code) => scanBox(ctx, code)}
      onBack={() => ctx.coach(BACK_TIP)}
      shortOpen={false}
      shortError={null}
      onShortOpen={() => ctx.coach(SHORT_TIP)}
      onShortCancel={IGNORE}
      onShortSubmit={IGNORE}
      receiverCheck={
        <ReceiverCheck
          key="practice-acme"
          group={ACME.company}
          receivers={ACME_ORDER.receivers}
          ready={state.scanned.length === BOXES.length}
          codeRejected={0}
          photoRejected={0}
          api={api}
          onRefresh={() => ctx.coach(REFRESH_TIP)}
          onChange={IGNORE}
          codeHint={<WhatsAppBubble onWrong={() => wrongCode(Math.max(1, state.tries - 1))} />}
          pretendPhoto={tookPhoto}
        />
      }
      part={state.part}
      onPartCancel={() => {
        ctx.set({ part: null });
        ctx.coach(CANCEL_TIP);
      }}
      onPartConfirm={() => ctx.next({ part: null })}
      checked={state.photo}
      onSignOff={() => ctx.set({ part: { staged: BOXES.length, text: PART_TEXT } })}
      practice
      pretend={boxPretend(state.scanned)}
    />
  );
}

export const HANDOVER_SCRIPT: Script<HandoverRun> = {
  role: "handover",
  minutes: 3,
  offer: "Hand a company its boxes and sign it off.",
  title: "Practice: Corporate handover",
  intro: "You'll hand Acme Labs their boxes and sign it off. About 3 minutes.",
  outline: [
    "Open the order and scan every box out",
    "Check who is collecting: WhatsApp code and a photo",
    "Sign off what's here",
  ],
  sheetLine: "Scan the boxes on the Handover page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { scanned: [], tries: 5, codeSent: false, verified: false, photo: false, part: null, banner: null },
  steps: [
    // 1
    {
      say: () => "Acme Labs is at the desk: tap their order",
      why: () => "Orders with boxes waiting in a zone are the ones you can hand over.",
      render: (ctx) => (
        <HandoverList
          orders={[ACME, NORTHWIND]}
          flash={[ACME.id]}
          banner={null}
          onOpen={(id) => (id === ACME.id ? ctx.next() : ctx.coach(NORTHWIND_TIP))}
        />
      ),
    },
    // 2
    {
      say: () => `Fetch their boxes from ${PRETEND.zone} and scan the first one out`,
      why: () => "Every box is scanned out before anyone signs.",
      render: orderScreen,
    },
    // 3
    {
      say: () => "Scan the second box",
      why: () => "The count shows how many are out of the zone.",
      render: orderScreen,
    },
    // 4
    {
      say: () => "Ask who is collecting, check the last 4 digits of their mobile, then Send code",
      why: () => "Only the people the company named may collect. Ravi is at the desk.",
      render: orderScreen,
    },
    // 5
    {
      say: () => "Ravi reads the WhatsApp code to you: type it, then Verify",
      why: () => "The code proves it's Ravi's phone. Here it shows on the pretend phone above the field.",
      render: orderScreen,
    },
    // 6
    {
      say: () => "Take a photo of Ravi with the boxes",
      why: () => "The photo records who took them. In the practice it stays on this phone.",
      render: orderScreen,
    },
    // 7
    {
      say: () => "Sign off. Some items aren't packed yet: hand over what's here",
      why: () => "The rest goes in a later part, once it's packed.",
      render: orderScreen,
    },
    // 8
    {
      say: () => "Handed over",
      why: () => "That's the whole handover.",
      render: () => (
        <div className="flex flex-col gap-4">
          <ResultBanner banner={{ ok: true, text: "Handed over: 2 boxes · still to come: 20 T-shirt XL" }} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">Something missing in a box:</span> Report short, then carry on.
              </li>
              <li>
                <span className="font-semibold">No box in a zone yet:</span> wait; the screen updates by itself.
              </li>
              <li>
                <span className="font-semibold">Code not arriving:</span> ask an admin for an admin code.
              </li>
              <li>
                <span className="font-semibold">Receiver not listed:</span> an admin adds them on Corporate → Companies.
              </li>
              <li>
                <span className="font-semibold">Never</span> sign off without every box scanned.
              </li>
            </ul>
          </Card>
        </div>
      ),
    },
  ],
  finish: {
    title: "You're ready for the handover desk",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
