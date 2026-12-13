import type { ReactNode } from "react";
import { Card, Icon, StatusPill } from "@/components/ds";
import ScanInput, { ResultBanner } from "../../../admin/(protected)/kit/ScanInput";
import { HandoverModal, NewOrderCard } from "../../../admin/(protected)/kit/desk/DeskStation";
import { PRETEND, pretendFor } from "../practice-codes";
import type { Script } from "../script";
import { ASHA, LOOKUP, READY_ORDER } from "./data";

/*
 * The desk practice (docs/v-practice-run-design.md section 2.3): six steps, one pretend runner, Asha K, from her pass
 * to her kit in hand. The real scan field, New order card and handover pop-up, with pretend data. The Ready and Being
 * picked rows are drawn here with the desk's own look: in DeskStation they are inline, not components (choice G).
 */

type DeskRun = { selected: string[]; holeScanned: boolean };

const SCAN_LABEL = "Scan runner pass / BIB, or a pigeonhole label to hand over";
const ORDER_MADE = { tone: "done" as const, title: "Order K-0417 → pigeonhole B4", text: "Ask the runner to wait; it turns Ready on the right." };

/** The desk's two columns: the left side, then Ready to hand over and Being picked. */
function DeskFrame({
  children,
  stage,
  onOpen,
}: {
  children: ReactNode;
  stage: "none" | "picking" | "ready";
  onOpen?: () => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      <div className="flex min-w-0 flex-col gap-4">
        <Card title={`Ready to hand over (${stage === "ready" ? 1 : 0})`}>
          {stage === "ready" ? (
            <button
              type="button"
              onClick={onOpen}
              className="flex w-full items-center gap-3 rounded-8 border border-[#ABEFC6] bg-tint-green px-4 py-3 text-left hover:border-[#75E0A7]"
            >
              <span className="text-24 font-semibold text-on-tint-green">{PRETEND.hole}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-14 font-medium text-ink">{ASHA.name}</span>
                <span className="block text-12 text-ink-tertiary">{READY_ORDER.code} · ready just now</span>
              </span>
              <Icon name="chevronRight" size={18} className="text-on-tint-green" />
            </button>
          ) : (
            <p className="text-14 text-ink-muted">Nothing ready yet.</p>
          )}
        </Card>
        <Card title={`Being picked (${stage === "picking" ? 1 : 0})`}>
          {stage === "picking" ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1">
              <span className="w-16 text-16 font-semibold text-ink">{PRETEND.hole}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-14 text-ink">{ASHA.name}</span>
                <span className="block text-12 text-ink-tertiary">{READY_ORDER.code} · 0:05</span>
              </span>
              <span className="flex gap-1">
                <StatusPill tone="active">BIB ✓</StatusPill>
                <StatusPill tone="info">T-shirt …</StatusPill>
              </span>
              <span className="basis-full text-12 text-ink-tertiary">In the practice it turns Ready in a few seconds.</span>
            </div>
          ) : (
            <p className="text-14 text-ink-muted">No orders being picked.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

export const DESK_SCRIPT: Script<DeskRun> = {
  role: "desk",
  wide: true,
  minutes: 3,
  offer: "Serve one pretend runner from start to finish.",
  title: "Practice: Collection desk",
  intro: "You'll serve one pretend runner, Asha K, from her pass to her kit in hand. It takes about 3 minutes.",
  outline: [
    "Scan her pass and start her order",
    "Wait while a picker fills the pigeonhole",
    "Hand over: pigeonhole, bag box, her pass",
  ],
  sheetLine: "Scan the codes on the practice sheet with the camera, as on the day. No sheet? Tap Pretend scan.",
  initial: { selected: [], holeScanned: false },
  steps: [
    // 1
    {
      say: () => "Scan Asha's runner pass",
      why: () => "Her pass QR is on her phone or printout. Tap the camera button, or use the sheet.",
      render: (ctx) => (
        <DeskFrame stage="none">
          <Card>
            <ScanInput
              label={SCAN_LABEL}
              practice
              pretend={pretendFor(PRETEND.pass)}
              onScan={(v) => {
                if (v === PRETEND.pass) {
                  ctx.next({ selected: [ASHA.registrationId] });
                  return true;
                }
                if (v === PRETEND.hole) ctx.coach("That's the pigeonhole label. Scan Asha's runner pass first.");
                else ctx.coach("Scan Asha's runner pass: PRACTICE-PASS-ASHA on the sheet.");
                return false;
              }}
            />
          </Card>
        </DeskFrame>
      ),
    },
    // 2
    {
      say: () => "Check the runner, then Create order",
      why: () => "Family or friends? Their passes add more runners to the same order.",
      render: (ctx) => (
        <DeskFrame stage="none">
          <NewOrderCard
            lookup={LOOKUP}
            selected={ctx.state.selected}
            onChange={(ids) => ctx.set({ selected: ids })}
            busy={false}
            onCreate={async () => {
              ctx.next();
              return true;
            }}
            onClear={() =>
              ctx.coach({ head: "Clear:", text: "for real it drops the runner and you scan again. Here, tap Create order." })
            }
          />
        </DeskFrame>
      ),
    },
    // 3: moves on by itself (spec 9.5)
    {
      say: () => "Ask Asha to wait",
      why: () => "A picker is filling pigeonhole B4. It moves to Ready by itself.",
      auto: 3000,
      render: () => (
        <DeskFrame stage="picking">
          <ResultBanner banner={ORDER_MADE} />
        </DeskFrame>
      ),
    },
    // 4
    {
      say: () => "B4 is ready: take the kit and scan pigeonhole B4",
      why: () => "Scanning its label opens the handover.",
      render: (ctx) => (
        <DeskFrame stage="ready" onOpen={() => ctx.next({ holeScanned: false })}>
          <Card>
            <ScanInput
              label={SCAN_LABEL}
              practice
              pretend={pretendFor(PRETEND.hole)}
              onScan={(v) => {
                if (v === PRETEND.hole || v === READY_ORDER.code) {
                  ctx.next({ holeScanned: true });
                  return true;
                }
                if (v === PRETEND.pass)
                  ctx.coach("That's Asha's pass. Scan the pigeonhole label B4 first; her pass is the last scan.");
                else ctx.coach("Scan pigeonhole B4's label: PRACTICE-HOLE-B4 on the sheet.");
                return false;
              }}
            />
          </Card>
        </DeskFrame>
      ),
    },
    // 5: the real handover pop-up, above the run (choice H)
    {
      say: (s) =>
        s.holeScanned
          ? "Take one bag and scan bag box BAG-B; last, scan Asha's pass"
          : "Scan pigeonhole B4, then the bag box, then Asha's pass",
      why: () => "The count of bags at your desk drops by one. Her pass proves the kit goes to the right runner.",
      render: (ctx) => (
        <DeskFrame stage="ready">
          <HandoverModal
            key={`practice:${ctx.state.holeScanned}`}
            order={READY_ORDER}
            holeScanned={ctx.state.holeScanned}
            canCancel={false}
            practice
            onClose={() => ctx.goTo(3)}
            onConfirm={() => ctx.next()}
            onCancelOrder={() => undefined}
          />
        </DeskFrame>
      ),
    },
    // 6
    {
      say: () => "Handed over. That's the whole desk.",
      why: () => "One more card, then you're done.",
      render: () => (
        <DeskFrame stage="none">
          <ResultBanner banner={{ tone: "done", title: "Handed over K-0417", text: "Pigeonhole B4 is free · 1 bag from BAG-B" }} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">No free pigeonhole:</span> finish a handover first; the order waits.
              </li>
              <li>
                <span className="font-semibold">No pass, or a kit change:</span> send the runner to the Support desk.
              </li>
              <li>
                <span className="font-semibold">Ready for over a minute, runner gone:</span> the card turns orange; call the
                supervisor.
              </li>
              <li>
                <span className="font-semibold">Anything stuck:</span> call the supervisor. Don&apos;t hand over without the
                three scans.
              </li>
            </ul>
          </Card>
        </DeskFrame>
      ),
    },
  ],
  finish: {
    title: "You're ready for the desk",
    text: "The practice leaves your app now; ask the supervisor if you want another go.",
    back: "Back to my desk",
  },
};
