import { Button, Card, StatusPill } from "@/components/ds";
import { closeNotifications } from "@/lib/push-listen";
import { ResultBanner, type Alert } from "../../../admin/(protected)/kit/ScanInput";
import { OfferCard } from "../../../admin/(protected)/kit/picker/PickerStation";
import TaskScreen from "../../../admin/(protected)/kit/picker/TaskScreen";
import type { Step } from "../../../admin/(protected)/kit/picker/steps";
import { chime } from "../../../admin/(protected)/kit/sound";
import { PRETEND, type Pretend } from "../practice-codes";
import type { Coach, RunContext, Script } from "../script";
import AlarmWait, { RingStopper, stopRing } from "./AlarmWait";
import { SHIRTS, bibTask, teeTask } from "./data";

/*
 * The picker practice (docs/v-practice-run-design.md section 2.4): eight steps. Start, lock the phone until a real push
 * rings it (Part 2, docs/v-practice-run-part2-design.md 2.2), accept the T-shirt task, scan 2 shirts and pigeonhole
 * B4, then a BIB task (bin label, BIB 10234, B4: choice A), Pause, and the two buttons for when it goes wrong. The
 * real offer card and task screen, with pretend data. The paused / active card is drawn here with the station's look
 * (choice G).
 */

type PickerRun = { shirts: number; binOpen: boolean; bibPicked: boolean; alert: Alert | null };

const BIN_TIP: Coach = { head: "Bin empty:", text: "for real it moves you to the next bin or back to the queue. Here, keep scanning." };
const GIVE_TIP: Coach = { head: "Give back:", text: "for real the task goes to someone else. Here, keep going." };

/** The picker's paused / active card, as on the station. */
function StationCard({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-18 font-semibold text-ink">{active ? "You're active" : "You're paused"}</p>
          <p className="text-14 text-ink-tertiary">{active ? "Waiting for a task · 0 in the queue" : "Tap Start to receive tasks."}</p>
        </div>
        {active ? (
          <Button onClick={onToggle} className="h-12! px-5!">
            Pause
          </Button>
        ) : (
          <Button variant="green" onClick={onToggle} className="h-12! px-6! text-16!">
            Start
          </Button>
        )}
      </div>
      <div className="mt-4 border-t border-line-secondary pt-3">
        <p className="mb-2 text-12 font-medium uppercase tracking-wide text-ink-tertiary">Your items</p>
        <div className="flex flex-wrap gap-2">
          <StatusPill tone="pending">T-shirt</StatusPill>
          <StatusPill tone="pending">BIB</StatusPill>
        </div>
        <p className="mt-2 text-12 text-ink-muted">In the practice: T-shirt and BIB, whatever the supervisor gave you.</p>
      </div>
    </Card>
  );
}

/** The T-shirt task's Pretend scans: each shirt, then the pigeonhole. */
function teePretend(step: Step): Pretend | null {
  if (step.type === "shirts") return { label: "T-shirt M", code: "PRACTICE-TEE-M", wrongCode: "PRACTICE-HOLE-B4" };
  if (step.type === "drop") return { label: "pigeonhole B4", code: "PRACTICE-HOLE-B4", wrongCode: "PRACTICE-TEE-M" };
  return null;
}

/** The BIB task's Pretend scans: the bin label, the BIB, then the pigeonhole. */
function bibPretend(step: Step): Pretend | null {
  if (step.type === "open") return { label: "BIB bin BF-10201-10300", code: "PRACTICE-BIN-BIB", wrongCode: "PRACTICE-BIB-10234" };
  if (step.type === "bib") return { label: "BIB 10234", code: "PRACTICE-BIB-10234", wrongCode: "PRACTICE-TEE-M" };
  if (step.type === "drop") return { label: "pigeonhole B4", code: "PRACTICE-HOLE-B4", wrongCode: "PRACTICE-BIB-10234" };
  return null;
}

/** One scan in the T-shirt task (steps 3 and 4). True = it moved the task on, as TaskScreen's onScan expects. */
function teeScan(ctx: RunContext<PickerRun>, code: string): boolean {
  const { shirts } = ctx.state;
  if (code === PRETEND.shirt) {
    if (shirts >= SHIRTS) {
      ctx.set({ alert: { tone: "error", title: "Not needed: you have both shirts", text: "Now scan pigeonhole B4." } });
      ctx.coach("That's another shirt: you already have both. Now scan pigeonhole B4.");
      return false;
    }
    const n = shirts + 1;
    chime();
    const alert: Alert = { tone: "done", title: `T-shirt M ${n} of ${SHIRTS} ✓` };
    if (n >= SHIRTS) ctx.next({ shirts: n, alert: { ...alert, text: "Now put them in pigeonhole B4 and scan its label." } });
    else {
      ctx.set({ shirts: n, alert });
      ctx.coach(null);
    }
    return true;
  }
  if (code === PRETEND.hole) {
    if (shirts < SHIRTS) {
      ctx.set({ alert: { tone: "warn", title: "Not all picked yet", text: `Scan ${SHIRTS - shirts} more T-shirt M first.` } });
      ctx.coach("That's pigeonhole B4. Scan the shirts first, the pigeonhole last.");
      return false;
    }
    ctx.next({ alert: { tone: "done", title: "Done: B4 has its T-shirts", text: "Here comes the next task." } });
    return true;
  }
  ctx.set({ alert: { tone: "error", title: `Not for this task: ${code}`, text: shirts < SHIRTS ? "Scan the QR on a size M shirt." : "Scan pigeonhole B4." } });
  ctx.coach(shirts < SHIRTS ? "Scan a T-shirt M: PRACTICE-TEE-M on the sheet." : "Scan pigeonhole B4: PRACTICE-HOLE-B4 on the sheet.");
  return false;
}

/** One scan in the BIB task (step 5): the bin label, BIB 10234, then B4. */
function bibScan(ctx: RunContext<PickerRun>, code: string): boolean {
  const { binOpen, bibPicked } = ctx.state;
  if (!binOpen) {
    if (code === PRETEND.bibBin) {
      ctx.set({ binOpen: true, alert: { tone: "done", title: `Bin ${PRETEND.bibBin} open`, text: "Take BIB 10234, then scan it." } });
      ctx.coach(null);
      return true;
    }
    ctx.set({ alert: { tone: "warn", title: "Scan the bin first", text: `Bin ${PRETEND.bibBin}, then BIB 10234.` } });
    ctx.coach(
      code === PRETEND.bib
        ? "That's the BIB. Scan the bin's label first: it opens the bin."
        : "Scan the BIB bin's label: PRACTICE-BIN-BIB on the sheet."
    );
    return false;
  }
  if (!bibPicked) {
    if (code === PRETEND.bib) {
      ctx.set({ bibPicked: true, alert: { tone: "done", title: "BIB 10234 ✓", text: "Now put it in pigeonhole B4 and scan its label." } });
      ctx.coach(null);
      return true;
    }
    ctx.set({ alert: { tone: "error", title: `Not BIB 10234: ${code}`, text: "Take BIB 10234 from the bin and scan it." } });
    ctx.coach(
      code === PRETEND.hole
        ? "That's pigeonhole B4. Scan BIB 10234 first, the pigeonhole last."
        : code === PRETEND.shirt
          ? "That's a T-shirt QR. Take BIB 10234 from the bin and scan it."
          : "Scan BIB 10234: PRACTICE-BIB-10234 on the sheet."
    );
    return false;
  }
  if (code === PRETEND.hole) {
    ctx.next({ alert: { tone: "done", title: "Done: B4 has its BIB", text: "Waiting for the next task." } });
    return true;
  }
  ctx.set({ alert: { tone: "warn", title: "Already picked", text: "Now scan pigeonhole B4." } });
  ctx.coach(code === PRETEND.bib ? "That's the BIB again. Scan pigeonhole B4." : "Scan pigeonhole B4: PRACTICE-HOLE-B4 on the sheet.");
  return false;
}

/** The real task screen with the pretend T-shirt task (steps 3 and 4: one instance, so the camera keeps running). */
function teeScreen(ctx: RunContext<PickerRun>) {
  return (
    <TaskScreen
      key="practice-tee"
      task={teeTask("accepted", ctx.state.shirts)}
      alert={ctx.state.alert}
      note={null}
      onDismissNote={() => undefined}
      connError={false}
      busy={false}
      practice={{ pretend: teePretend }}
      onScan={async (code) => teeScan(ctx, code)}
      onBinEmpty={() => ctx.coach(BIN_TIP)}
      onGiveBack={() => ctx.coach(GIVE_TIP)}
    />
  );
}

export const PICKER_SCRIPT: Script<PickerRun> = {
  role: "picker",
  title: "Practice: Picker",
  intro: "You'll take two pretend tasks for runner Asha K and put them in pigeonhole B4. About 3 minutes.",
  outline: [
    "Start, then accept the task that rings",
    "Scan each thing you pick, then the pigeonhole",
    "Pause when you take a break",
  ],
  sheetLine: "Point the camera at the practice sheet, as on the day. No sheet? Tap Pretend scan.",
  initial: { shirts: 0, binOpen: false, bibPicked: false, alert: null },
  steps: [
    // 1
    {
      say: () => "Tap Start to get tasks",
      why: () => "You only get tasks for your items. Paused, nothing rings.",
      render: (ctx) => <StationCard active={false} onToggle={() => ctx.next()} />,
    },
    // 2: the alarm (Part 2 spec 2.2): one real push to this phone; the coaching says how it went (choice G)
    {
      say: () => "Lock your phone or put it in your pocket",
      why: () => "On the day the phone is in your pocket. This is how a task finds you.",
      render: (ctx) => (
        <AlarmWait
          preview={ctx.preview}
          onRing={(c) => {
            ctx.next();
            ctx.coach(c);
          }}
        />
      ),
    },
    // 3: the offer rings (choice I)
    {
      say: () => "A task rings: tap Accept",
      why: () => "Accept it quickly: it rings until you accept or decline, and after a minute the supervisor is told.",
      ring: true,
      tick: true,
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          {/* Leave on this step stops the server's ringing (0060). */}
          <RingStopper />
          <StationCard
            active
            onToggle={() => ctx.coach({ head: "Pause:", text: "for real it hands the ringing task back. Here, tap Accept." })}
          />
          <OfferCard
            task={teeTask("offered", 0)}
            notMine={false}
            ringingFor={Math.max(0, Math.floor((ctx.now - ctx.since) / 1000))}
            busy={false}
            onAccept={() => {
              // The server's ringing (0060), and the practice notifications still in the tray (decision 11).
              stopRing();
              void closeNotifications("/v", "practice-ring");
              ctx.next();
            }}
            onDecline={() => ctx.coach({ head: "Decline:", text: "only when you can't take it right now. Here, tap Accept." })}
          />
        </div>
      ),
    },
    // 4
    {
      say: () => "Pick 2 T-shirts size M: scan each one",
      why: () => "Every M shirt has the same QR. Scan it once per shirt.",
      render: teeScreen,
    },
    // 5
    {
      say: () => "Put them in pigeonhole B4 and scan its label",
      why: () => "The scan tells the desk the shirts are in.",
      render: teeScreen,
    },
    // 6: a BIB task, no offer step (choice A: the bin label first)
    {
      say: (s) =>
        !s.binOpen
          ? "Next task, BIB 10234: scan the BIB bin's label"
          : !s.bibPicked
            ? "Take BIB 10234 and scan it"
            : "Now scan pigeonhole B4",
      why: (s) =>
        !s.binOpen
          ? "BIBs are filed in bins of 100. The label opens the bin."
          : !s.bibPicked
            ? "Scan the BIB itself, not the bin."
            : "Same as before: the pigeonhole is always the last scan.",
      render: (ctx) => (
        <TaskScreen
          key="practice-bib"
          task={bibTask(ctx.state.binOpen, ctx.state.bibPicked)}
          alert={ctx.state.alert}
          note={null}
          onDismissNote={() => undefined}
          connError={false}
          busy={false}
          practice={{ pretend: bibPretend }}
          onScan={async (code) => bibScan(ctx, code)}
          onBinEmpty={() => ctx.coach(BIN_TIP)}
          onGiveBack={() => ctx.coach(GIVE_TIP)}
        />
      ),
    },
    // 7
    {
      say: () => "Going on a break? Tap Pause",
      why: () => "Pause hands back any task that is still ringing. Start again when you're back.",
      render: (ctx) => (
        <div className="flex flex-col gap-4">
          <StationCard active onToggle={() => ctx.next()} />
          <ResultBanner banner={ctx.state.alert} />
        </div>
      ),
    },
    // 8
    {
      say: () => "Two buttons for when it goes wrong",
      why: () => "They're on the task screen, under the step.",
      render: () => (
        <Card>
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-14 text-ink">
            <li>
              <span className="font-semibold">Bin empty:</span> the bin has none of that size. Tap it; the task moves to the
              next bin or back to the queue.
            </li>
            <li>
              <span className="font-semibold">Give back:</span> you can&apos;t finish (wrong items, called away). The task goes
              to someone else.
            </li>
            <li>
              <span className="font-semibold">Battery under 10%:</span> no new tasks until you charge. Finish the one you have.
            </li>
            <li>
              <span className="font-semibold">Anything else:</span> call the supervisor.
            </li>
          </ul>
        </Card>
      ),
    },
  ],
  finish: {
    title: "You're ready to pick",
    text: "The practice leaves your app now. Tap Start on your screen when the supervisor says go.",
    back: "Back to my screen",
  },
};
