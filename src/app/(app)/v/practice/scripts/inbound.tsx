import { Button, Card, SegmentedControl } from "@/components/ds";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { CreateView, PlaceView, STEPS, type LookupAnswer, type Tab } from "../../../admin/(protected)/kit/inbound/InboundViews";
import type { InboundRowIn } from "@/lib/inventory-shared";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { INBOUND_ITEMS, INBOUND_RETAIL, MADE_ANSWER, NEW_BOX } from "./data";
import { stockBoxFace } from "@/lib/label-face";
import PracticeLabel from "./PracticeLabel";

/*
 * The inbound practice (docs/v-practice-run-part2-design.md 2.5): six steps. Create 3 boxes of 50 T-shirts M (their
 * label drawn on screen), put T-M-1 away at TSHIRT. The kit build moved to the Kits practice (0064, kits.tsx). The
 * real views (InboundViews.tsx) with pretend answers: nothing is sent, nothing prints.
 * No print-station picker: choosing one would change this phone's saved station.
 */

type InboundRun = { banner: Alert | null };

const STATION = "P1";
const IGNORE = () => undefined;

const NEW_PRETEND: Pretend = { label: "new box T-M-1", code: "PRACTICE-SB-NEW", wrongCode: "PRACTICE-LOC-A" };
const RACK_PRETEND: Pretend = { label: "TSHIRT", code: "PRACTICE-LOC-A", wrongCode: "TABLEX" };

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
          wanted={step === 3 ? "place" : null}
          other={step === 3 ? "Here, open Put away." : "Here, stay on Create."}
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

/** Put away's lookup (step 4). */
function lookup(ctx: RunContext<InboundRun>, step: number, code: string): LookupAnswer {
  if (code === PRETEND.newBox) {
    if (step === 4) ctx.next();
    return { ok: true, box: NEW_BOX };
  }
  ctx.coach(`Scan ${PRETEND.newBox}, the box you just made: PRACTICE-SB-NEW on the sheet.`);
  return { ok: false, message: `Practice: scan ${PRETEND.newBox}, the box you just made.` };
}

/** Put away's place (step 5). An unknown location keeps the box in hand, as on the real screen. */
function place(ctx: RunContext<InboundRun>, step: number, box: string, location: string) {
  if (location === PRETEND.rack) {
    if (step === 5) ctx.next({ banner: { tone: "done", title: `${box} put away at TSHIRT` } });
    return { ok: true, message: `${box} put away at TSHIRT`, result: "placed" };
  }
  const text = `Unknown location ${location}. Scan the location label (TSHIRT, BIB…).`;
  ctx.coach(text);
  return { ok: false, message: text };
}

/** Steps 4–5: Put away. */
function placeScreen(step: 4 | 5) {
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
          pretend={step === 4 ? NEW_PRETEND : RACK_PRETEND}
        />
      </div>
    );
  };
}

export const INBOUND_SCRIPT: Script<InboundRun> = {
  role: "inbound",
  minutes: 3,
  offer: "Make stock boxes for a carton and put one away.",
  title: "Practice: Inbound",
  intro: "You'll make stock boxes for a new carton and put one away. About 3 minutes.",
  outline: ["Create: the boxes for a carton", "Labels: RETAIL or CORPORATE, one per box", "Put away: the box, then the location"],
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
      say: () => "Now put a box away: open Put away",
      why: () => "A box isn't in stock until it's at a location.",
      render: createScreen(3),
    },
    // 4
    {
      say: () => "Scan the label of the box you just made",
      why: () => "First the box…",
      render: placeScreen(4),
    },
    // 5
    {
      say: () => "Put it at TSHIRT and scan the TSHIRT label",
      why: () => "…then where it goes. The same two scans move a box later.",
      render: placeScreen(5),
    },
    // 6
    {
      say: () => "Done",
      why: () => "That's inbound: boxes and where they go.",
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
