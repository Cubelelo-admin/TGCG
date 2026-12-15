import { Card } from "@/components/ds";
import { codeKind } from "@/lib/codes";
import { alertFrom, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { RestockView, type BoxInfo } from "../../../admin/(protected)/kit/restock/RestockView";
import type { ScanVerdict } from "../../../admin/(protected)/kit/sound";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { REFILL_QTY, TEE_BOX, TEE_FLOOR, restockBoard } from "./data";

/*
 * The restock practice (docs/v-practice-run-part2-design.md 2.4): four steps. Bin T-M is low: scan T-M-4, refill
 * 20, then close a BIB folder's alert with its label. The real RestockView with a pretend board: nothing is sent.
 * There is no T-M code: the real screen works the bin out from the box.
 */

type RestockRun = { box: BoxInfo | null; qty: string; banner: Alert | null; confirmUndo: boolean };
type Moment = "tee" | "bib" | "done";

const TEE_PRETEND: Pretend = { label: "stock box T-M-4", code: "PRACTICE-SB-TEE", wrongCode: TEE_FLOOR.code };
const BIB_PRETEND: Pretend = { label: "BIB file FC-3", code: "PRACTICE-BIN-BIB", wrongCode: "T-M-99" };

const WHOLE_TIP: Coach = {
  head: "Whole box:",
  text: `for real it moves all ${TEE_BOX.qtyLeft}. Here, type ${REFILL_QTY} and tap Refill.`,
};
const UNDO_TIP: Coach = { head: "Undo:", text: "for real it takes your last refill back. Here, carry on." };
const CLEAR_TIP: Coach = { head: "Clear:", text: `for real it puts ${PRETEND.teeBox} down. Here, type ${REFILL_QTY} and tap Refill.` };
const BIB_DONE: Alert = { tone: "done", title: `${PRETEND.bibBin} refilled` };

/** A scan, by moment. Box first, always (spec 2.4). True = taken (beep), false = refused (low tone), as for real. */
function scan(ctx: RunContext<RestockRun>, moment: Moment, raw: string): ScanVerdict {
  const code = raw.trim().toUpperCase();
  if (moment === "tee" && !ctx.state.box) {
    if (code === PRETEND.teeBox) {
      ctx.next({ box: TEE_BOX, banner: null });
      return true;
    }
    if (code === TEE_FLOOR.code) {
      ctx.set({ banner: alertFrom(false, `Scan a stock box (T-M-1, KIT-1…) first: ${code} is refilled from it`) });
      ctx.coach(`Scan a stock box (T-M-1, KIT-1…) first: ${code} is refilled from it. Box first, always: the screen works out the bin.`);
      return false;
    }
    ctx.coach(`Scan stock box ${PRETEND.teeBox}: PRACTICE-SB-TEE on the sheet.`);
    return false;
  }
  if (moment === "tee") {
    ctx.coach(`${PRETEND.teeBox} is open: type ${REFILL_QTY} and tap Refill.`);
    return false;
  }
  if (moment === "bib") {
    if (code === PRETEND.bibBin) {
      ctx.next({ banner: BIB_DONE });
      return true;
    }
    if (codeKind(code) === "stock_box") {
      ctx.set({ banner: alertFrom(false, `Unknown stock box ${code}`) });
      ctx.coach(`Unknown stock box ${code}. Scan the BIB file's own label.`);
      return false;
    }
    ctx.coach("Scan the BIB file's label: PRACTICE-BIN-BIB on the sheet.");
    return false;
  }
  ctx.coach("All bins are stocked: nothing to scan.");
  return false;
}

/** Step 2: only 20 moves on (choice U). */
function refill(ctx: RunContext<RestockRun>, n: number) {
  if (n === TEE_BOX.qtyLeft) return ctx.coach(WHOLE_TIP);
  if (n !== REFILL_QTY) return ctx.coach(`Here, type ${REFILL_QTY}.`);
  ctx.next({
    box: null,
    qty: "",
    banner: { tone: "done", title: `${TEE_FLOOR.code} +${REFILL_QTY} from ${PRETEND.teeBox}: now ${TEE_FLOOR.count + REFILL_QTY}` },
  });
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
        to={null}
        qty={ctx.state.qty}
        onQty={(qty) => ctx.set({ qty })}
        onScan={(code) => scan(ctx, moment, code)}
        onRefill={(n) => refill(ctx, n)}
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
    "A chime: a bin is low. Fetch the box it names",
    "Scan the box, type how many, Refill",
    "BIB files: refill, then scan the file's label",
  ],
  sheetLine: "Scan the codes on the Restock page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { box: null, qty: "", banner: null, confirmUndo: false },
  steps: [
    // 1: the chime on entry (choice H)
    {
      say: () => `${TEE_FLOOR.code} is running low: fetch ${PRETEND.teeBox} from TSHIRT and scan it`,
      why: () => "The alert names the box to take from. Scan the box, not the bin.",
      chime: true,
      tick: true,
      render: screen("tee", TEE_PRETEND),
    },
    // 2
    {
      say: () => `Put ${REFILL_QTY} T-shirts in the ${TEE_FLOOR.code} bin, type ${REFILL_QTY}, tap Refill`,
      why: () => "The count moves from the box to the bin. Type what you put in.",
      render: screen("tee", null),
    },
    // 3
    {
      say: () => "A picker flagged BIB file FC-3 (10201–10300) empty. Refill it from the BIB store, then scan its label",
      why: () => "BIB files have no count: the label scan closes the alert.",
      tick: true,
      render: screen("bib", BIB_PRETEND),
    },
    // 4
    {
      say: () => "All bins stocked",
      why: () => "The screen stays quiet until the next chime.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          {screen("done", null)(ctx)}
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">Wrong amount:</span> Undo takes your last refill back.
              </li>
              <li>
                <span className="font-semibold">Kit and SUPERHERO boxes</span> go to a desk stack: scan the box, then the
                desk&apos;s A-0 or KID-A label.
              </li>
              <li>
                <span className="font-semibold">Still below the refill level:</span> refill it again.
              </li>
              <li>
                <span className="font-semibold">Corporate box refused:</span> refills take Retail boxes until every
                corporate order is packed.
              </li>
              <li>
                <span className="font-semibold">No box to refill from:</span> tell the supervisor.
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
