import { Button, Card, SegmentedControl } from "@/components/ds";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { CreateView, PlaceView, STEPS, type LookupAnswer, type Tab } from "../../../admin/(protected)/kit/inbound/InboundViews";
import FillView, { type FillAnswer, type FillStep } from "../../../admin/(protected)/kit/inbound/FillView";
import type { InboundRowIn } from "@/lib/inventory-shared";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { INBOUND_ITEMS, INBOUND_RETAIL, MADE_ANSWER, NEW_BOX } from "./data";
import { stockBoxFace } from "@/lib/label-face";
import PracticeLabel from "./PracticeLabel";

/*
 * The inbound practice (docs/v-practice-run-part2-design.md 2.5): eleven steps. Create 3 boxes of 50 T-shirts M (their
 * label drawn on screen); Fill a file (0065, docs/superhero-files-plan.md choice P): FA-1 gets BIBs 42001 to 42100,
 * then goes into BIB box BIB-1; put T-M-1 away at TSHIRT. The kit build moved to the Kits practice (0064, kits.tsx).
 * The real views (InboundViews.tsx, FillView.tsx) with pretend answers: nothing is sent, nothing prints.
 * No print-station picker: choosing one would change this phone's saved station.
 */

type InboundRun = { banner: Alert | null };

const STATION = "P1";
const IGNORE = () => undefined;

const NEW_PRETEND: Pretend = { label: "new box T-M-1", code: "PRACTICE-SB-NEW", wrongCode: "PRACTICE-LOC-A" };
const RACK_PRETEND: Pretend = { label: "TSHIRT", code: "PRACTICE-LOC-A", wrongCode: "TABLEX" };
const FILE_PRETEND: Pretend = { label: "file FA-1", code: "PRACTICE-FILE-FA1", wrongCode: "PRACTICE-SB-NEW" };
const FIRST_PRETEND: Pretend = { label: "BIB 42001", code: "PRACTICE-BIB-42001", wrongCode: "PRACTICE-SB-NEW" };
const LAST_PRETEND: Pretend = { label: "BIB 42100", code: "PRACTICE-BIB-42100", wrongCode: "PRACTICE-SB-NEW" };
const BIBBOX_PRETEND: Pretend = { label: "BIB box BIB-1", code: "PRACTICE-BIBBOX-1", wrongCode: "PRACTICE-LOC-A" };
const FILL_TIP = `Here: file ${PRETEND.file}, then BIB ${PRETEND.fileFirst}, then BIB ${PRETEND.fileLast}. Scan ${PRETEND.file} again to start over.`;

const CREATE_TIP: Coach = { head: "Here:", text: "T-shirt, M, 50 a box, 3 boxes." };
const MADE_TIP: Coach = { head: "Made:", text: "the boxes are made. Stick the labels on, then go on." };
const REPRINT_TIP: Coach = { head: "Reprint:", text: "for real it prints the label again. Here, nothing prints." };

/** The tabs, as on /v (STEPS.volunteer). shown is on; wanted (if any) is the one the step asks for, ringed. */
function InboundTabs({
  shown,
  wanted,
  other,
  onWanted,
  onOther,
}: {
  shown: Tab;
  wanted: Tab | null;
  other: string;
  onWanted: () => void;
  onOther: (text: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SegmentedControl
        size="md"
        ariaLabel="Inbound"
        className={wanted ? "rounded-8 ring-2 ring-[#F79009] ring-offset-2" : ""}
        value={shown}
        options={STEPS.volunteer}
        onChange={(t) => {
          if (t === wanted) onWanted();
          else if (t !== shown) onOther(other);
        }}
      />
    </div>
  );
}

/** Steps 1–3: Create. One structure, so CreateView keeps its choices and its made list from step to step. */
function createScreen(step: 1 | 2 | 3) {
  return function createStep(ctx: RunContext<InboundRun>) {
    return (
      <div className="flex flex-col gap-4">
        <InboundTabs
          shown="create"
          wanted={step === 3 ? "fill" : null}
          other={step === 3 ? "Here, open Fill a file." : "Here, stay on Create."}
          onWanted={() => ctx.next()}
          onOther={(text) => ctx.coach(text)}
        />
        <CreateView
          items={INBOUND_ITEMS}
          retail={INBOUND_RETAIL}
          station={STATION}
          wide={false}
          onReprint={async () => {
            ctx.coach(REPRINT_TIP);
            return { tone: "note", title: "Practice: nothing printed" };
          }}
          onMade={() => {
            if (step === 1) ctx.next();
          }}
          make={async (rows: InboundRowIn[]) => {
            if (step !== 1) {
              ctx.coach(MADE_TIP);
              return { ok: false, message: "Practice: the boxes are already made." };
            }
            const r = rows[0];
            if (r?.item === "tshirt" && r.size === "M" && Number(r.qty) === 50 && Number(r.boxes) === 3) return MADE_ANSWER;
            ctx.coach(CREATE_TIP);
            return { ok: false, message: "Practice: pick T-shirt, M, 50 a box and 3 boxes." };
          }}
          packingList={() => null}
        />
        {step === 2 && (
          <Card title={`Label for ${PRETEND.newBox}`}>
            <div className="flex flex-col items-center gap-3">
              <PracticeLabel
                code={PRETEND.newBox}
                face={stockBoxFace({ code: PRETEND.newBox, item: "tshirt", itemName: "T-shirt", size: "M", qty: 50, retail: true, supplierRef: null, buildCode: null })}
                qrText={NEW_PRETEND.code}
              />
              <p className="text-14 text-ink-tertiary">In the real app this prints on {STATION}.</p>
              <Button variant="dark" className="h-12! w-full" onClick={() => ctx.next()}>
                Labels are on: next
              </Button>
            </div>
          </Card>
        )}
      </div>
    );
  };
}

/** Fill a file's lookup (step 4): FA-1 is empty. */
function fileLookup(ctx: RunContext<InboundRun>, step: number, code: string): LookupAnswer {
  if (code === PRETEND.file) {
    if (step === 4) ctx.next();
    return {
      ok: true,
      folder: { code, filled: false, holds: "", race: "", hero: false, count: 0, box: null, location: null },
    };
  }
  ctx.coach(`Scan file ${PRETEND.file}: PRACTICE-FILE-FA1 on the sheet.`);
  return { ok: false, message: `Practice: scan file ${PRETEND.file}.` };
}

/** Fill a file's fill (step 6): 42001 to 42100, one race (42K), 100 numbers. */
function fileFill(ctx: RunContext<InboundRun>, first: string | null, last: string | null): FillAnswer {
  if (first === PRETEND.fileFirst && last === PRETEND.fileLast) {
    return { ok: true, result: "filled", count: 100, message: `${PRETEND.file} filled: BIB 42001–42100 · 100 BIBs` };
  }
  ctx.coach(FILL_TIP);
  return { ok: false, message: `Practice: ${PRETEND.file} gets BIB ${PRETEND.fileFirst} to ${PRETEND.fileLast}.` };
}

/** Fill a file's BIB box (step 7). */
function fileBox(ctx: RunContext<InboundRun>, step: number, file: string, box: string) {
  if (box === PRETEND.bibBox) {
    if (step === 7) ctx.next({ banner: { tone: "done", title: `${file} is in ${box}` } });
    return { ok: true, message: `${file} is in ${box}`, result: "placed" };
  }
  ctx.coach(`Scan BIB box ${PRETEND.bibBox}: PRACTICE-BIBBOX-1 on the sheet.`);
  return { ok: false, message: `Practice: put ${file} into ${PRETEND.bibBox}.` };
}

/** Steps 4–8: Fill a file. One structure, so FillView keeps the file in hand from step to step. */
function fillScreen(step: 4 | 5 | 6 | 7 | 8) {
  return function fillStep(ctx: RunContext<InboundRun>) {
    const onStep = (s: FillStep) => {
      // The first BIB is kept on the phone: step 5 moves on when the screen asks for the last one.
      if (step === 5 && s === "last") ctx.next();
      if (step === 6 && s === "box") ctx.next();
    };
    return (
      <div className="flex flex-col gap-4">
        <InboundTabs
          shown="fill"
          wanted={step === 8 ? "place" : null}
          other={step === 8 ? "Here, open Put away." : "Here, stay on Fill a file."}
          onWanted={() => ctx.next()}
          onOther={(text) => ctx.coach(text)}
        />
        {step === 8 && <ResultBanner banner={ctx.state.banner} />}
        <FillView
          wide={false}
          lookup={async (code) => fileLookup(ctx, step, code)}
          fill={async (_code, first, last) => fileFill(ctx, first, last)}
          place={async (file, box) => fileBox(ctx, step, file, box)}
          onChanged={IGNORE}
          onStep={onStep}
          practice
          pretend={step === 4 ? FILE_PRETEND : step === 5 ? FIRST_PRETEND : step === 6 ? LAST_PRETEND : step === 7 ? BIBBOX_PRETEND : null}
        />
      </div>
    );
  };
}

/** Put away's lookup (step 9). */
function lookup(ctx: RunContext<InboundRun>, step: number, code: string): LookupAnswer {
  if (code === PRETEND.newBox) {
    if (step === 9) ctx.next();
    return { ok: true, box: NEW_BOX };
  }
  ctx.coach(`Scan ${PRETEND.newBox}, the box you just made: PRACTICE-SB-NEW on the sheet.`);
  return { ok: false, message: `Practice: scan ${PRETEND.newBox}, the box you just made.` };
}

/** Put away's place (step 10). An unknown location keeps the box in hand, as on the real screen. */
function place(ctx: RunContext<InboundRun>, step: number, box: string, location: string) {
  if (location === PRETEND.rack) {
    if (step === 10) ctx.next({ banner: { tone: "done", title: `${box} put away at TSHIRT` } });
    return { ok: true, message: `${box} put away at TSHIRT`, result: "placed" };
  }
  const text = `Unknown location ${location}. Scan the location label (TSHIRT, BIB…).`;
  ctx.coach(text);
  return { ok: false, message: text };
}

/** Steps 9–10: Put away. */
function placeScreen(step: 9 | 10) {
  return function placeStep(ctx: RunContext<InboundRun>) {
    return (
      <div className="flex flex-col gap-4">
        <InboundTabs shown="place" wanted={null} other="Here, stay on Put away." onWanted={IGNORE} onOther={(text) => ctx.coach(text)} />
        <PlaceView
          wide={false}
          station={STATION}
          onPlaced={IGNORE}
          lookup={async (code) => lookup(ctx, step, code)}
          place={async (box, location) => place(ctx, step, box, location)}
          practice
          pretend={step === 9 ? NEW_PRETEND : RACK_PRETEND}
        />
      </div>
    );
  };
}

export const INBOUND_SCRIPT: Script<InboundRun> = {
  role: "inbound",
  minutes: 4,
  offer: "Make stock boxes for a carton, fill a BIB file and put a box away.",
  title: "Practice: Inbound",
  intro: "You'll make stock boxes for a new carton, fill a BIB file and put a box away. About 4 minutes.",
  outline: [
    "Create: the boxes for a carton, a RETAIL or CORPORATE label each",
    "Fill a file: the file, its first and last BIB, then its BIB box",
    "Put away: the box, then the location",
  ],
  sheetLine: "Scan the codes on the Inbound page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { banner: null },
  steps: [
    // 1
    {
      say: () => "The carton holds 3 boxes of 50 T-shirts M: pick T-shirt, M, 50, 3 boxes, then Print labels",
      why: () => "New boxes go to Retail until the expo has enough. The screen says which.",
      render: createScreen(1),
    },
    // 2
    {
      say: () => `The labels print on ${STATION}: stick each one on its box`,
      why: () => "The label says RETAIL or CORPORATE: shelve the box by it.",
      render: createScreen(2),
    },
    // 3
    {
      say: () => "BIBs arrive too: open Fill a file",
      why: () => "Each BIB file is filled with a run of BIBs before it goes into a BIB box.",
      render: createScreen(3),
    },
    // 4
    {
      say: () => `Take an empty file and scan its label: ${PRETEND.file}`,
      why: () => "Files are blank until you fill them: FA-1, FA-2…",
      render: fillScreen(4),
    },
    // 5
    {
      say: () => `Put BIBs 42001 to 42100 in it. Scan the first BIB: ${PRETEND.fileFirst}`,
      why: () => "One race per file, at most 100 numbers. SUPERHERO BIBs: scan the SUPERHERO QR, then type how many.",
      render: fillScreen(5),
    },
    // 6
    {
      say: () => `Now scan the last BIB: ${PRETEND.fileLast}`,
      why: () => "The file now holds 42001 to 42100: pickers come to it for those BIBs.",
      render: fillScreen(6),
    },
    // 7
    {
      say: () => `Put the file into BIB box ${PRETEND.bibBox} and scan the box`,
      why: () => "Files go into BIB boxes, and the boxes to the BIB location.",
      render: fillScreen(7),
    },
    // 8
    {
      say: () => "Now put a box away: open Put away",
      why: () => "A box isn't in stock until it's at a location.",
      render: fillScreen(8),
    },
    // 9
    {
      say: () => "Scan the label of the T-shirt box you made",
      why: () => "First the box…",
      render: placeScreen(9),
    },
    // 10
    {
      say: () => "Put it at TSHIRT and scan the TSHIRT label",
      why: () => "…then where it goes. The same two scans move a box later.",
      render: placeScreen(10),
    },
    // 11
    {
      say: () => "Done",
      why: () => "That's inbound: boxes, BIB files and where they go.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          <ResultBanner banner={ctx.state.banner} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">A supplier packing list:</span> the admin loads it on the Inventory page.
              </li>
              <li>
                <span className="font-semibold">A label didn&apos;t print:</span> Put away → Reprint a label, and check
                the {STATION} laptop.
              </li>
              <li>
                <span className="font-semibold">A file filled wrong:</span> scan it again on Fill a file and fill it
                again: that replaces what it held.
              </li>
              <li>
                <span className="font-semibold">Kit boxes:</span> the Kits volunteers make them and put them away; a
                kit box brought to you goes to KIT like any box.
              </li>
            </ul>
          </Card>
        </div>
      ),
    },
  ],
  finish: {
    title: "You're ready for inbound",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
