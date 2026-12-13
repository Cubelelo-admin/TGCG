import { Button, Card, SegmentedControl } from "@/components/ds";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import {
  CreateView,
  MadeList,
  PlaceView,
  STEPS,
  type LookupAnswer,
  type Tab,
} from "../../../admin/(protected)/kit/inbound/InboundViews";
import { OpenBuild, type Act } from "../../../admin/(protected)/kit/inbound/OpenBuild";
import type { InboundRowIn, KitBuild } from "@/lib/inventory-shared";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { BUILD, INBOUND_ITEMS, INBOUND_RETAIL, KIT_BOXES, KIT_QTY, MADE_ANSWER, NEW_BOX } from "./data";
import { stockBoxFace } from "@/lib/label-face";
import PracticeLabel from "./PracticeLabel";

/*
 * The inbound practice (docs/v-practice-run-part2-design.md 2.5): ten steps. Create 3 boxes of 50 T-shirts M (their
 * label drawn on screen), put SB-000901 away on Rack A, then finish kit build MK-0007 with 40 bottles from Retail box
 * SB-000318. The real views (InboundViews.tsx, OpenBuild.tsx) with pretend answers: nothing is sent, nothing prints.
 * No print-station picker: choosing one would change this phone's saved station.
 */

type InboundRun = { build: KitBuild; banner: Alert | null };

const STATION = "P1";
const CORPORATE_BOX = "SB-000903";
const IGNORE = () => undefined;

const NEW_PRETEND: Pretend = { label: "new box SB-000901", code: "PRACTICE-SB-NEW", wrongCode: "PRACTICE-LOC-A" };
const RACK_PRETEND: Pretend = { label: "Rack A", code: "PRACTICE-LOC-A", wrongCode: "LOC-9999" };
const BOTTLE_PRETEND: Pretend = { label: "Retail box SB-000318", code: "PRACTICE-SB-BOTTLE", wrongCode: CORPORATE_BOX };

const CREATE_TIP: Coach = { head: "Here:", text: "T-shirt, M, 50 a box, 3 boxes." };
const MADE_TIP: Coach = { head: "Made:", text: "the boxes are made. Stick the labels on, then go on." };
const REPRINT_TIP: Coach = { head: "Reprint:", text: "for real it prints the label again. Here, nothing prints." };
const UNDO_TIP: Coach = { head: "Undo last:", text: "for real it puts the last lot back. Here, carry on." };
const CANCEL_TIP: Coach = { head: "Cancel build:", text: "for real everything taken goes back. Here, carry on." };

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
      <span className="text-12 text-ink-tertiary">Prints on {STATION}</span>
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
          packingList={() => (
            <p className="text-14 text-ink-secondary">The packing list isn&apos;t part of the practice. Switch back to Type.</p>
          )}
        />
        {step === 2 && (
          <Card title={`Label for ${PRETEND.newBox}`}>
            <div className="flex flex-col items-center gap-3">
              <PracticeLabel
                code={PRETEND.newBox}
                face={stockBoxFace({ item: "tshirt", itemName: "T-shirt", size: "M", qty: 50, retail: true, supplierRef: null, buildCode: null })}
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
    if (step === 5) ctx.next();
    return { ok: true, message: `${box} put away at Rack A`, result: "placed" };
  }
  const text = `Unknown location ${location}. Scan the label on the rack.`;
  ctx.coach(text);
  return { ok: false, message: text };
}

/** Steps 4–6: Put away. */
function placeScreen(step: 4 | 5 | 6) {
  return function placeStep(ctx: RunContext<InboundRun>) {
    return (
      <div className="flex flex-col gap-4">
        <InboundTabs
          shown="place"
          wanted={step === 6 ? "kits" : null}
          other={step === 6 ? "Here, open Make kits." : "Here, stay on Put away."}
          onWanted={() => ctx.next()}
          onOther={(text) => ctx.coach(text)}
        />
        <PlaceView
          wide={false}
          station={STATION}
          onPlaced={IGNORE}
          lookup={async (code) => lookup(ctx, step, code)}
          place={async (box, location) => place(ctx, step, box, location)}
          practice
          pretend={step === 4 ? NEW_PRETEND : step === 5 ? RACK_PRETEND : null}
        />
      </div>
    );
  };
}

/** Make kits' calls (choice T). Each moves the run on only on its own step. */
function kitAct(ctx: RunContext<InboundRun>, step: number): Act {
  return async (body) => {
    const { build } = ctx.state;
    switch (body.action) {
      case "kit-build-source": {
        const box = String(body.box ?? "").trim().toUpperCase();
        if (box === PRETEND.bottleBox) {
          const next: KitBuild = { ...build, source: { code: box, item: "bottle", qtyLeft: 200 } };
          if (step === 7) ctx.next({ build: next, banner: { tone: "done", title: `Taking from ${box}` } });
          return { ok: true, build: step === 7 ? next : build };
        }
        if (box === CORPORATE_BOX) {
          const text = `${box} is Corporate stock: kits are made from Retail boxes only`;
          ctx.set({ banner: { tone: "error", title: text } });
          ctx.coach(`${text}. Look for RETAIL on the label.`);
          return { ok: false, message: text };
        }
        ctx.coach(`Scan Retail box ${PRETEND.bottleBox}: PRACTICE-SB-BOTTLE on the sheet.`);
        return { ok: false, message: `Unknown stock box ${box}` };
      }
      case "kit-build-add": {
        const src = build.source;
        if (step !== 8 || !src || Number(body.qty) !== KIT_QTY) {
          ctx.coach(`Here, take ${KIT_QTY}: tap Take ${KIT_QTY}.`);
          return null;
        }
        const next: KitBuild = {
          ...build,
          counts: { ...build.counts, bottle: KIT_QTY },
          source: { ...src, qtyLeft: src.qtyLeft - KIT_QTY },
          lines: [{ stock: src.code, item: "bottle", qty: KIT_QTY }, ...build.lines],
        };
        ctx.next({ build: next, banner: { tone: "done", title: `+${KIT_QTY} × Bottle from ${src.code}` } });
        return { ok: true, build: next };
      }
      case "kit-build-finish": {
        if (step !== 9 || Number(body.lot) !== 10) {
          ctx.coach("Here, pick 10 kits a box.");
          return null;
        }
        ctx.next({ banner: { tone: "done", title: `${build.code}: 4 kit boxes made · labels on ${STATION}` } });
        return { ok: true, build: null, codes: KIT_BOXES, print: { ok: true, jobs: [] } };
      }
      case "kit-build-undo":
        ctx.coach(UNDO_TIP);
        return null;
      case "kit-build-cancel":
        ctx.coach(CANCEL_TIP);
        return null;
      default:
        return null;
    }
  };
}

/** Steps 7–9: the open build. One structure, so OpenBuild keeps its typed numbers. */
function kitsScreen(step: 7 | 8 | 9) {
  return function kitsStep(ctx: RunContext<InboundRun>) {
    return (
      <div className="flex flex-col gap-4">
        <InboundTabs shown="kits" wanted={null} other="Here, stay on Make kits." onWanted={IGNORE} onOther={(text) => ctx.coach(text)} />
        <OpenBuild
          build={ctx.state.build}
          items={INBOUND_ITEMS}
          station={STATION}
          busy={false}
          act={kitAct(ctx, step)}
          onFinished={IGNORE}
          practice
          pretend={step === 7 ? BOTTLE_PRETEND : null}
        />
        <ResultBanner banner={ctx.state.banner} />
      </div>
    );
  };
}

export const INBOUND_SCRIPT: Script<InboundRun> = {
  role: "inbound",
  minutes: 5,
  offer: "Make stock boxes for a carton, put one away and finish a kit build.",
  title: "Practice: Inbound",
  intro: "You'll make stock boxes for a new carton, put one away and finish a kit build. About 5 minutes.",
  outline: ["Create: the boxes and their labels", "Put away: the box, then the rack", "Make kits: from Retail boxes only"],
  sheetLine: "Scan the codes on the Inbound page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { build: BUILD, banner: null },
  steps: [
    // 1
    {
      say: () => "The carton holds 3 boxes of 50 T-shirts M: pick T-shirt, M, 50, 3 boxes, then Make",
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
      why: () => "A box isn't in stock until it's on a rack.",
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
      say: () => "Put it on Rack A and scan the rack's label",
      why: () => "…then where it goes. The same two scans move a box later.",
      render: placeScreen(5),
    },
    // 6
    {
      say: () => "Open Make kits",
      why: () => "Kits are built from Retail boxes that are put away.",
      render: placeScreen(6),
    },
    // 7
    {
      say: () => `${BUILD.code} is waiting for bottles: fetch Retail box ${PRETEND.bottleBox} and scan it`,
      why: () => "Bags, napkins and bib clip sets are in. Only Retail boxes count.",
      render: kitsScreen(7),
    },
    // 8
    {
      say: () => `Count out ${KIT_QTY} bottles into the kits, then tap Take ${KIT_QTY}`,
      why: () => "The build counts what you take from the box.",
      render: kitsScreen(8),
    },
    // 9
    {
      say: () => "All in: pick the kit box size 10, then Make 4 kit boxes",
      why: () => "Each kit box gets a label, like the stock boxes.",
      render: kitsScreen(9),
    },
    // 10
    {
      say: () => "Done",
      why: () => "That's inbound: boxes, racks and kits.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          <ResultBanner banner={ctx.state.banner} />
          <MadeList codes={KIT_BOXES.map((code) => ({ code, retail: true }))} />
          <Card title="When it doesn't go like this">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
              <li>
                <span className="font-semibold">A supplier packing list:</span> Create → Packing list.
              </li>
              <li>
                <span className="font-semibold">A label didn&apos;t print:</span> Put away → Reprint a label, and check
                the {STATION} laptop.
              </li>
              <li>
                <span className="font-semibold">Weighed items:</span> the scale checks your count.
              </li>
              <li>
                <span className="font-semibold">A mistake in a build:</span> Undo last, or Cancel build.
              </li>
              <li>
                <span className="font-semibold">&quot;Isn&apos;t put away yet&quot;:</span> put it away first.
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
