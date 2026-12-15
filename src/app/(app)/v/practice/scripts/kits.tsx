import { Card, SegmentedControl } from "@/components/ds";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { MadeList, PlaceView, type LookupAnswer } from "../../../admin/(protected)/kit/inbound/InboundViews";
import { OpenBuild, type Act } from "../../../admin/(protected)/kit/inbound/OpenBuild";
import { KITS_STEPS } from "../../../admin/(protected)/kit/kits/KitsStation";
import type { KitBuild } from "@/lib/inventory-shared";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import { BUILD, INBOUND_ITEMS, KIT_BOX, KIT_BOXES, KIT_QTY } from "./data";

/*
 * The Kits practice (0064; docs/kits-role-plan.md choice H): the kit-build part of the Inbound practice before 0064,
 * then the kit box's put away (choice A). Finish kit build MK-0007 with 40 bottles from Retail box WB-3, make 4 kit
 * boxes of 10, put KIT-1 away at KIT. The real views (OpenBuild.tsx, InboundViews.tsx) with pretend answers: nothing
 * is sent, nothing prints. No print-station picker: choosing one would change this phone's saved station.
 */

type KitsRun = { build: KitBuild; banner: Alert | null };
type Step = (typeof KITS_STEPS)[number]["value"];

const STATION = "P1";
const CORPORATE_BOX = "T-M-3";
const IGNORE = () => undefined;

const BOTTLE_PRETEND: Pretend = { label: "Retail box WB-3", code: "PRACTICE-SB-BOTTLE", wrongCode: CORPORATE_BOX };
const KIT_PRETEND: Pretend = { label: "kit box KIT-1", code: "PRACTICE-KIT-1", wrongCode: "PRACTICE-SB-BOTTLE" };
const RACK_PRETEND: Pretend = { label: "KIT", code: "PRACTICE-LOC-KIT", wrongCode: "TABLEX" };

const UNDO_TIP: Coach = { head: "Undo last:", text: "for real it puts the last lot back. Here, carry on." };
const CANCEL_TIP: Coach = { head: "Cancel build:", text: "for real everything taken goes back. Here, carry on." };
const REPRINT_TIP: Coach = { head: "Reprint:", text: "for real it prints the label again. Here, nothing prints." };

/** The steps, as on /v (KITS_STEPS). shown is on; wanted (if any) is the one the step asks for, ringed. */
function KitsTabs({
  shown,
  wanted,
  other,
  onWanted,
  onOther,
}: {
  shown: Step;
  wanted: Step | null;
  other: string;
  onWanted: () => void;
  onOther: (text: string) => void;
}) {
  return (
    <SegmentedControl
      size="md"
      ariaLabel="Kits"
      className={`self-start ${wanted ? "rounded-8 ring-2 ring-[#F79009] ring-offset-2" : ""}`}
      value={shown}
      options={KITS_STEPS}
      onChange={(t) => {
        if (t === wanted) onWanted();
        else if (t !== shown) onOther(other);
      }}
    />
  );
}

/** Make kits' calls. Each moves the run on only on its own step. */
function kitAct(ctx: RunContext<KitsRun>, step: number): Act {
  return async (body) => {
    const { build } = ctx.state;
    switch (body.action) {
      case "kit-build-source": {
        const box = String(body.box ?? "").trim().toUpperCase();
        if (box === PRETEND.bottleBox) {
          const next: KitBuild = { ...build, source: { code: box, item: "bottle", qtyLeft: 200 } };
          if (step === 1) ctx.next({ build: next, banner: { tone: "done", title: `Taking from ${box}` } });
          return { ok: true, build: step === 1 ? next : build };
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
        if (step !== 2 || !src || Number(body.qty) !== KIT_QTY) {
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
        if (step !== 3 || Number(body.lot) !== 10) {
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

/** Steps 1–3: the open build. One structure, so OpenBuild keeps its typed numbers. */
function buildScreen(step: 1 | 2 | 3) {
  return function buildStep(ctx: RunContext<KitsRun>) {
    return (
      <div className="flex flex-col gap-4">
        <KitsTabs shown="kits" wanted={null} other="Here, stay on Make kits." onWanted={IGNORE} onOther={(text) => ctx.coach(text)} />
        <OpenBuild
          build={ctx.state.build}
          items={INBOUND_ITEMS}
          station={STATION}
          busy={false}
          act={kitAct(ctx, step)}
          onFinished={IGNORE}
          practice
          pretend={step === 1 ? BOTTLE_PRETEND : null}
        />
        <ResultBanner banner={ctx.state.banner} />
      </div>
    );
  };
}

/** Step 4: the kit boxes are made; open Put away. */
function madeScreen(ctx: RunContext<KitsRun>) {
  return (
    <div className="flex flex-col gap-4">
      <KitsTabs
        shown="kits"
        wanted="place"
        other="Here, open Put away."
        onWanted={() => ctx.next({ banner: null })}
        onOther={(text) => ctx.coach(text)}
      />
      <ResultBanner banner={ctx.state.banner} />
      <MadeList
        codes={KIT_BOXES.map((code) => ({ code, retail: true }))}
        onReprint={() => ctx.coach(REPRINT_TIP)}
      />
    </div>
  );
}

/** Put away's lookup (step 5). Any other kit box is coached; other codes are refused by the view itself. */
function lookup(ctx: RunContext<KitsRun>, step: number, code: string): LookupAnswer {
  if (code === PRETEND.kitBox) {
    if (step === 5) ctx.next();
    return { ok: true, box: KIT_BOX };
  }
  ctx.coach(`Scan ${PRETEND.kitBox}, the first kit box: PRACTICE-KIT-1 on the sheet.`);
  return { ok: false, message: `Practice: scan ${PRETEND.kitBox}.` };
}

/** Put away's place (step 6). An unknown location keeps the box in hand, as on the real screen. */
function place(ctx: RunContext<KitsRun>, step: number, box: string, location: string) {
  if (location === PRETEND.kitRack) {
    if (step === 6) ctx.next();
    return { ok: true, message: `${box} put away at KIT`, result: "placed" };
  }
  const text = `Unknown location ${location}. Scan the KIT location label.`;
  ctx.coach(text);
  return { ok: false, message: text };
}

/** Steps 5–6: Put away, kit boxes only. */
function placeScreen(step: 5 | 6) {
  return function placeStep(ctx: RunContext<KitsRun>) {
    return (
      <div className="flex flex-col gap-4">
        <KitsTabs shown="place" wanted={null} other="Here, stay on Put away." onWanted={IGNORE} onOther={(text) => ctx.coach(text)} />
        <PlaceView
          kitsOnly
          wide={false}
          station={STATION}
          onPlaced={IGNORE}
          lookup={async (code) => lookup(ctx, step, code)}
          place={async (box, location) => place(ctx, step, box, location)}
          practice
          pretend={step === 5 ? KIT_PRETEND : RACK_PRETEND}
        />
      </div>
    );
  };
}

export const KITS_SCRIPT: Script<KitsRun> = {
  role: "kits",
  minutes: 4,
  offer: "Finish a kit build and put a kit box away.",
  title: "Practice: Kits",
  intro: "You'll finish a kit build from a Retail box, make the kit boxes and put one away. About 4 minutes.",
  outline: ["Make kits: from Retail boxes only", "Kit boxes: the size, then the labels", "Put away: the kit box, then KIT"],
  sheetLine: "Scan the codes on the Kits page of the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { build: BUILD, banner: null },
  steps: [
    // 1
    {
      say: () => `${BUILD.code} is waiting for bottles: fetch Retail box ${PRETEND.bottleBox} and scan it`,
      why: () => "Bags, napkins and bib clip sets are in. Only Retail boxes count.",
      render: buildScreen(1),
    },
    // 2
    {
      say: () => `Count out ${KIT_QTY} bottles into the kits, then tap Take ${KIT_QTY}`,
      why: () => "The build counts what you take from the box.",
      render: buildScreen(2),
    },
    // 3
    {
      say: () => "All in: pick the kit box size 10, then Make 4 kit boxes",
      why: () => `Each kit box gets a label, printed on ${STATION}.`,
      render: buildScreen(3),
    },
    // 4
    {
      say: () => "Stick the labels on, then open Put away",
      why: () => "A kit box isn't in stock until it's at a location.",
      render: madeScreen,
    },
    // 5
    {
      say: () => `Scan the label of ${PRETEND.kitBox}`,
      why: () => "First the box…",
      render: placeScreen(5),
    },
    // 6
    {
      say: () => "Put it at KIT and scan the KIT label",
      why: () => "…then where it goes. The same two scans move a box later.",
      render: placeScreen(6),
    },
    // 7
    {
      say: () => "Done",
      why: () => "That's kits: build, box, put away.",
      render: () => (
        <Card title="When it doesn't go like this">
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
            <li>
              <span className="font-semibold">Weighed items:</span> the scale checks your count.
            </li>
            <li>
              <span className="font-semibold">A mistake in a build:</span> Undo last, or Cancel build.
            </li>
            <li>
              <span className="font-semibold">A label didn&apos;t print:</span> Reprint on the kit box just made, or Put
              away → Reprint a label, and check the {STATION} laptop.
            </li>
            <li>
              <span className="font-semibold">&quot;Isn&apos;t put away yet&quot;:</span> a Retail box must be put away
              before kits are made from it.
            </li>
          </ul>
        </Card>
      ),
    },
  ],
  finish: {
    title: "You're ready for kits",
    text: "The practice leaves your app now.",
    back: "Back to my screen",
  },
};
