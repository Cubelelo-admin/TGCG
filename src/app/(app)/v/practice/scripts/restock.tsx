import { Card } from "@/components/ds";
import { codeKind } from "@/lib/codes";
import { alertFrom, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { RestockView, type BoxInfo } from "../../../admin/(protected)/kit/restock/RestockView";
import type { ScanVerdict } from "../../../admin/(protected)/kit/sound";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { REFILL_QTY, TEE_BOX, TEE_FLOOR, restockBoard } from "./data";

/*
 * The restock practice (docs/v-practice-run-part2-design.md 2.4; 0066: one task in three steps). Bin T-M is low: scan
 * T-M-4, take 40, scan the T-M box; then close a BIB file's call with its label. The real RestockView with a pretend
 * board: nothing is sent.
 */

type RestockRun = { box: BoxInfo | null; qty: string; placing: boolean; banner: Alert | null; confirmUndo: boolean };
type Moment = "tee" | "bib" | "done";

const TEE_PRETEND: Pretend = { label: "stock box T-M-4", code: "PRACTICE-SB-TEE", wrongCode: TEE_FLOOR.code };
const FLOOR_PRETEND: Pretend = { label: "T-shirt box T-M", code: "PRACTICE-FLOOR-TM", wrongCode: "PRACTICE-SB-TEE" };
const BIB_PRETEND: Pretend = { label: "BIB file FC-3", code: "PRACTICE-BIN-BIB", wrongCode: "T-M-99" };

const UNDO_TIP: Coach = { head: "Undo:", text: "for real it takes your last refill back. Here, carry on." };
const CLEAR_TIP: Coach = { head: "Clear:", text: `for real it puts ${PRETEND.teeBox} down. Here, carry on.` };
const BIB_DONE: Alert = { tone: "done", title: `${PRETEND.bibBin} refilled` };

/** A scan, by moment and step. True = taken (beep), false = refused (low tone), as for real. */
function scan(ctx: RunContext<RestockRun>, moment: Moment, raw: string): ScanVerdict {
  const code = raw.trim().toUpperCase();
  if (moment === "tee" && !ctx.state.box) {
    if (code === PRETEND.teeBox) {
      ctx.next({ box: TEE_BOX, qty: String(REFILL_QTY), placing: false, banner: null });
      return true;
    }
    if (code === TEE_FLOOR.code) {
      ctx.set({ banner: alertFrom(false, `Scan the stock box first: ${code} is refilled from it`) });
      ctx.coach(`Scan the stock box first: ${code} is refilled from it. The box, then how many, then ${code}.`);
      return false;
    }
    ctx.coach(`Scan stock box ${PRETEND.teeBox}: PRACTICE-SB-TEE on the sheet.`);
    return false;
  }
  if (moment === "tee" && !ctx.state.placing) {
    ctx.coach(`Check the count (${REFILL_QTY}) and tap Take ${REFILL_QTY} first.`);
    return false;
  }
  if (moment === "tee") {
    if (code === TEE_FLOOR.code) {
      ctx.next({
        box: null,
        qty: "",
        placing: false,
        banner: { tone: "done", title: `${TEE_FLOOR.code} +${REFILL_QTY} from ${PRETEND.teeBox}: now ${TEE_FLOOR.count + REFILL_QTY}` },
      });
      return true;
    }
    ctx.set({ banner: alertFrom(false, `That's ${code}: put them into ${TEE_FLOOR.code}`) });
    ctx.coach(`Scan the ${TEE_FLOOR.code} box: PRACTICE-FLOOR-TM on the sheet.`);
    return false;
  }
  if (moment === "bib") {
    if (code === PRETEND.bibBin) {
      ctx.next({ banner: BIB_DONE });
      return true;
    }
    if (codeKind(code) === "stock_box") {
      ctx.set({ banner: alertFrom(false, `Your task is BIB file ${PRETEND.bibBin}: refill it and scan its label first`) });
      ctx.coach("Scan the BIB file's own label.");
      return false;
    }
    ctx.coach("Scan the BIB file's label: PRACTICE-BIN-BIB on the sheet.");
    return false;
  }
  ctx.coach("All bins are stocked: nothing to scan.");
  return false;
}

/** Step 2: the count the task says (40). */
function next(ctx: RunContext<RestockRun>, n: number) {
  if (n !== REFILL_QTY) return ctx.coach(`Here, keep ${REFILL_QTY}: what fits from ${PRETEND.teeBox}.`);
  ctx.next({ placing: true, banner: null });
}

/** The real restock view at a moment of the run: a plain render function (no hooks), like picker.tsx's teeScreen. */
function screen(moment: Moment, pretend: Pretend | null) {
  return function restockScreen(ctx: RunContext<RestockRun>) {
    return (
      <RestockView
        board={restockBoard(moment, new Date(ctx.since - 5_000).toISOString())}
        serverNow={ctx.now}
        banner={ctx.state.banner}
        busy={false}
        connError={false}
        box={ctx.state.box}
        qty={ctx.state.qty}
        placing={ctx.state.placing}
        onQty={(qty) => ctx.set({ qty })}
        onScan={(code) => scan(ctx, moment, code)}
        onNext={(n) => next(ctx, n)}
        onBack={() => ctx.coach(`Here, keep ${REFILL_QTY} and scan the ${TEE_FLOOR.code} box.`)}
        onClearBox={() => ctx.coach(CLEAR_TIP)}
        confirmUndo={ctx.state.confirmUndo}
        onConfirmUndo={(confirmUndo) => ctx.set({ confirmUndo })}
        onUndo={() => {
          ctx.set({ confirmUndo: false });
          ctx.coach(UNDO_TIP);
        }}
        onRefilled={(bin) => {
          if (moment === "bib" && bin === PRETEND.bibBin) ctx.next({ banner: BIB_DONE });
        }}
        practice
        pretend={pretend}
      />
    );
  };
}

export const RESTOCK_SCRIPT: Script<RestockRun> = {
  role: "restock",
  minutes: 3,
  offer: "Refill a T-shirt floor box and a BIB file that ran low.",
  title: "Practice: Restock",
  intro: "You'll refill a T-shirt floor box and a BIB file that ran low. About 3 minutes.",
  outline: [
    "A chime: a task is yours. Fetch the box it names and scan it",
    "Check how many, then scan the floor box you put them in",
    "BIB files: refill, then scan the file's label",
  ],
  sheetLine: "Scan the codes on the Restock page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { box: null, qty: "", placing: false, banner: null, confirmUndo: false },
  steps: [
    // 1: the chime on entry (choice H)
    {
      say: () => `Your task: refill ${TEE_FLOOR.code}. Fetch ${PRETEND.teeBox} from TSHIRT-M and scan it`,
      why: () => "One task at a time. It names the box to take from: the newest in, or one already open.",
      chime: true,
      tick: true,
      render: screen("tee", TEE_PRETEND),
    },
    // 2
    {
      say: () => `Take ${REFILL_QTY} shirts: the count is filled in. Tap Take ${REFILL_QTY}`,
      why: () => `It fills ${TEE_FLOOR.code} up, at most what the box holds. Change it if you take fewer.`,
      render: screen("tee", null),
    },
    // 3
    {
      say: () => `Put them in the ${TEE_FLOOR.code} box and scan its label`,
      why: () => "Scanning the floor box makes the refill: the count moves from the box to the bin.",
      render: screen("tee", FLOOR_PRETEND),
    },
    // 4
    {
      say: () => "Next task: a picker flagged BIB file FC-3 (10201–10300) empty. Refill it from the BIB store, then scan its label",
      why: () => "BIB files have no count: the label scan closes the call.",
      tick: true,
      render: screen("bib", BIB_PRETEND),
    },
    // 5
    {
      say: () => "All bins stocked",
      why: () => "The screen stays quiet until your next task. Other calls wait in the bell.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          {screen("done", null)(ctx)}
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">Wrong amount:</span> Undo takes your last refill back.
              </li>
              <li>
                <span className="font-semibold">Kit boxes</span> go to a desk stack: scan the box, check how many, then
                the desk&apos;s A-0 label.
              </li>
              <li>
                <span className="font-semibold">Still below the refill level:</span> it stays your task: take more.
              </li>
              <li>
                <span className="font-semibold">Corporate box refused:</span> refills take Retail boxes until every
                corporate order is packed.
              </li>
              <li>
                <span className="font-semibold">No box to refill from:</span> it waits in the bell; tell the supervisor.
              </li>
            </ul>
          </Card>
        </div>
      ),
    },
  ],
  finish: {
    title: "You're ready to restock",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
