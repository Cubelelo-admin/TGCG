import type { PickerBin, PickerLine, PickerTask, PickerTaskKind } from "@/lib/expo";
import { NO_FILE } from "@/lib/codes";

/*
 * A picker's task as single steps (docs/volunteer-assignments-design.md §4.1). The task screen
 * shows only the first step not done yet. A scan that finishes a later step still counts, and that
 * step is skipped when its turn comes. T-shirts and packs: one step per bin (take, then scan the
 * bin label, which picks them). BIBs: open the bin, then one step per BIB. Last: the pigeonhole.
 * T-shirts since 0051 (choice C): one step per size, "shirts": scan each shirt's QR (kit_expo_scan); no bin label.
 * The size's floor box stays T-M (0063), so "Bin is empty" still flags it.
 * 0065 (docs/superhero-files-plan.md choices F, J): a BIB in no file yet (bin NO-FILE) has no open step, the picker
 * finds the BIB and scans it. SUPERHERO BIBs: open the SUPERHERO file (any one will do), then one step per child
 * ("hero": scan the common SUPERHERO QR), then the pigeonhole.
 */

export type Step =
  | { type: "shirts"; bin: PickerBin; done: boolean }
  | { type: "take"; bin: PickerBin; done: boolean }
  | { type: "open"; bin: PickerBin; done: boolean }
  | { type: "bib"; bin: PickerBin; line: PickerLine; done: boolean }
  | { type: "hero"; bin: PickerBin; line: PickerLine; n: number; of: number; done: boolean }
  | { type: "drop"; done: false };

export function taskSteps(task: PickerTask): Step[] {
  const steps: Step[] = [];
  const heroes = task.bins.reduce((n, b) => n + b.lines.length, 0);
  let hero = 0;
  for (const bin of task.bins) {
    if (task.kind === "bib") {
      if (bin.code !== NO_FILE) steps.push({ type: "open", bin, done: bin.opened });
      for (const line of bin.lines) steps.push({ type: "bib", bin, line, done: line.picked });
    } else if (task.kind === "superhero") {
      if (bin.code !== NO_FILE) steps.push({ type: "open", bin, done: bin.opened });
      for (const line of bin.lines) steps.push({ type: "hero", bin, line, n: ++hero, of: heroes, done: line.picked });
    } else if (task.kind === "tshirt") {
      steps.push({ type: "shirts", bin, done: bin.picked === bin.count });
    } else {
      steps.push({ type: "take", bin, done: bin.picked === bin.count });
    }
  }
  steps.push({ type: "drop", done: false });
  return steps;
}

/** The step on screen: the first one not done (the pigeonhole, once everything is picked). */
export function currentStep(steps: Step[]): Step {
  return steps.find((s) => !s.done) ?? steps[steps.length - 1];
}

const NOUN: Record<PickerTaskKind, [string, string]> = {
  bib: ["BIB", "BIBs"],
  tshirt: ["T-shirt", "T-shirts"],
  pack: ["pack", "packs"],
  bag: ["bag", "bags"],
  bottle: ["bottle", "bottles"],
  napkin: ["napkin", "napkins"],
  clip: ["bib clip set", "bib clip sets"],
  superhero: ["SUPERHERO BIB", "SUPERHERO BIBs"],
};

/** "1 T-shirt", "3 BIBs", "2 packs". */
export function itemCount(kind: PickerTaskKind, n: number): string {
  return `${n} ${NOUN[kind][n === 1 ? 0 : 1]}`;
}

/** What to take from a T-shirt or pack bin: "1 × size M", "2 packs". */
export function takeWhat(kind: PickerTaskKind, bin: PickerBin): string {
  const left = bin.count - bin.picked;
  return kind === "tshirt" ? `${left} × size ${bin.size ?? "?"}` : itemCount(kind, left);
}

/** The line across the top of the camera: what to point it at now. */
export function cameraLine(task: PickerTask, step: Step): string {
  switch (step.type) {
    case "shirts":
      return `Scan the QR on each size ${step.bin.size ?? "?"} shirt (${Math.min(step.bin.picked + 1, step.bin.count)} of ${step.bin.count})`;
    case "take":
      return `Take ${takeWhat(task.kind, step.bin)}, then scan the label on bin ${step.bin.code}`;
    case "open":
      return task.kind === "bib" || task.kind === "superhero"
        ? `Scan the label on file ${step.bin.code}`
        : `Scan the label on bin ${step.bin.code}`;
    case "bib":
      return step.bin.code === NO_FILE
        ? `Find BIB ${step.line.bib ?? "?"} (not in a file yet), then scan it`
        : `Take BIB ${step.line.bib ?? "?"}, then scan it`;
    case "hero":
      return `Take a SUPERHERO BIB, then scan it (${step.n} of ${step.of})`;
    case "drop":
      return `Scan the label on pigeonhole ${task.crate ?? ""}`;
  }
}

/**
 * The pinned progress bar. It counts finished steps, so a scan that skips ahead still moves it.
 * label: "Step 2 of 3"; picked: "1 of 2 T-shirts picked".
 */
export function progress(task: PickerTask, steps: Step[]) {
  const done = steps.filter((s) => s.done).length;
  const picked = task.bins.reduce((n, b) => n + b.picked, 0);
  const count = task.bins.reduce((n, b) => n + b.count, 0);
  return {
    done,
    total: steps.length,
    label: `Step ${Math.min(done + 1, steps.length)} of ${steps.length}`,
    picked: `${picked} of ${itemCount(task.kind, count)} picked`,
  };
}
