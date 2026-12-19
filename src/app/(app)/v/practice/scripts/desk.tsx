import type { ReactNode } from "react";
import { Card, StatusPill } from "@/components/ds";
import ScanInput, { ResultBanner } from "../../../admin/(protected)/kit/ScanInput";
import { DeskNow, HandoverModal, NewOrderCard } from "../../../admin/(protected)/kit/desk/DeskStation";
import { EMPTY_VISIT, addScan, type Visit } from "../../../admin/(protected)/kit/desk/visit";
import { PRETEND, pretendFor } from "../practice-codes";
import type { Script } from "../script";
import { ASHA, LOOKUP, READY_ORDER } from "./data";

/*
 * The desk practice (docs/v-practice-run-design.md section 2.3): six steps, one pretend runner, Asha K, from her pass
 * to her kit in hand. The real scan field, Now cards (DeskNow, New order) and handover pop-up, with pretend data. The
 * Being picked row is drawn here with the desk's own look: in DeskStation it is inline, not a component (choice G).
 */

type DeskRun = { visit: Visit; holeScanned: boolean };

const SCAN_LABEL = "Scan runner pass / BIB / booking code, or a pigeonhole label to hand over";
const ORDER_MADE = { tone: "done" as const, title: "Order K-0417 → pigeonhole B-4", text: "Ask the runner to wait; it turns Ready at the top." };

/** The desk as on the station: the Now card (DeskNow or the New order), then Being picked. */
function DeskFrame({ now, children, stage }: { now: ReactNode; children?: ReactNode; stage: "none" | "picking" | "ready" }) {
  return (
    <div className="flex flex-col gap-4">
      {now}
      {children}
      <Card title={`Being picked (${stage === "picking" ? 1 : 0})`}>
        {stage === "picking" ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-1">
            <span className="w-16 text-16 font-semibold text-ink">{PRETEND.hole}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-14 text-ink">{ASHA.name}</span>
              <span className="block text-14 text-ink-tertiary">{READY_ORDER.code} · 0:05</span>
            </span>
            <span className="flex gap-1">
              <StatusPill tone="active">BIB ✓</StatusPill>
              <StatusPill tone="info">T-shirt …</StatusPill>
            </span>
            <span className="basis-full text-14 text-ink-tertiary">In the practice it turns Ready in a few seconds.</span>
          </div>
        ) : (
          <p className="text-14 text-ink-muted">No orders being picked.</p>
        )}
      </Card>
    </div>
  );
}

/** "ready just now" on the practice's Ready card: its clock is the order's own ready time. */
const READY_AT = READY_ORDER.readyAt ? Date.parse(READY_ORDER.readyAt) : 0;

/** Nothing ready: the desk's Now card asks for the next pass. */
const nothingReady = (scan: ReactNode) => <DeskNow ready={[]} now={0} onOpen={() => undefined} scan={scan} />;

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
    "Hand over: pigeonhole, give the kit, her pass",
  ],
  sheetLine: "Scan the codes on the practice sheet with the camera, as on the day. No sheet? Tap Pretend scan.",
  initial: { visit: EMPTY_VISIT, holeScanned: false },
  steps: [
    // 1
    {
      say: () => "Scan Asha's runner pass",
      why: () => "Her pass QR is on her phone or printout. Tap the camera button, or use the sheet.",
      render: (ctx) => (
        <DeskFrame
          stage="none"
          now={nothingReady(
            <ScanInput
              big
              label={SCAN_LABEL}
              practice
              pretend={pretendFor(PRETEND.pass)}
              onScan={(v) => {
                if (v === PRETEND.pass) {
                  ctx.next({ visit: addScan(EMPTY_VISIT, LOOKUP).visit });
                  return true;
                }
                if (v === PRETEND.hole) ctx.coach("That's the pigeonhole label. Scan Asha's runner pass first.");
                else ctx.coach("Scan Asha's runner pass: PRACTICE-PASS-ASHA on the sheet.");
                return false;
              }}
            />,
          )}
        />
      ),
    },
    // 2
    {
      say: () => "Check the runner, then Create order",
      why: () => "Tick who is collecting now. Scanning another pass adds that booking below, for one order.",
      render: (ctx) => (
        <DeskFrame
          stage="none"
          now={
            <NewOrderCard
              visit={ctx.state.visit}
              onChange={(visit) => ctx.set({ visit })}
              busy={false}
              onCreate={async () => {
                ctx.next();
                return true;
              }}
              onClear={() =>
                ctx.coach({ head: "Clear:", text: "for real it drops the runner and you scan again. Here, tap Create order." })
              }
            />
          }
        />
      ),
    },
    // 3: moves on by itself (spec 9.5)
    {
      say: () => "Ask Asha to wait",
      why: () => "A picker is filling pigeonhole B-4. It moves to Ready by itself.",
      auto: 3000,
      render: (ctx) => (
        <DeskFrame
          stage="picking"
          now={nothingReady(
            <ScanInput
              big
              label={SCAN_LABEL}
              practice
              onScan={() => {
                ctx.coach("Wait: B-4 turns ready in a few seconds.");
                return false;
              }}
            />,
          )}
        >
          <ResultBanner banner={ORDER_MADE} />
        </DeskFrame>
      ),
    },
    // 4
    {
      say: () => "B-4 is ready: take the kit and scan pigeonhole B-4",
      why: () => "Scanning its label opens the handover.",
      render: (ctx) => (
        <DeskFrame
          stage="ready"
          now={
            <DeskNow
              ready={[READY_ORDER]}
              now={READY_AT}
              onOpen={() => ctx.next({ holeScanned: false })}
              scan={
                <ScanInput
                  big
                  label={SCAN_LABEL}
                  practice
                  pretend={pretendFor(PRETEND.hole)}
                  onScan={(v) => {
                    if (v === PRETEND.hole || v === READY_ORDER.code) {
                      ctx.next({ holeScanned: true });
                      return true;
                    }
                    if (v === PRETEND.pass)
                      ctx.coach("That's Asha's pass. Scan the pigeonhole label B-4 first; her pass is the last scan.");
                    else ctx.coach("Scan pigeonhole B-4's label: PRACTICE-HOLE-B4 on the sheet.");
                    return false;
                  }}
                />
              }
            />
          }
        />
      ),
    },
    // 5: the real handover pop-up, above the run (choice H)
    {
      say: (s) =>
        s.holeScanned
          ? "Give her one kit by hand; last, scan Asha's pass"
          : "Scan pigeonhole B-4, give her one kit, then scan Asha's pass",
      why: () => "Kits are counted out by hand: no kit scan. Her pass proves the kit goes to the right runner.",
      render: (ctx) => (
        <DeskFrame stage="ready" now={<DeskNow ready={[READY_ORDER]} now={READY_AT} onOpen={() => undefined} scan={null} />}>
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
        <DeskFrame stage="none" now={null}>
          <ResultBanner banner={{ tone: "done", title: "Handed over K-0417", text: "Pigeonhole B-4 is free · 1 kit" }} />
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
                <span className="font-semibold">Anything stuck:</span> call the supervisor. Don&apos;t hand over without both
                scans: the pigeonhole and the runner&apos;s QR.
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
