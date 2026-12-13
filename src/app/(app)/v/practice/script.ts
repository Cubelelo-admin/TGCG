import type { ReactNode } from "react";
import type { ScriptRole } from "@/lib/practice-shared";

/** A wrong scan ("Not that one." and the line) or a tip (its own head, e.g. "Decline:"). */
export type Coach = { head?: string; text: string };

/** What a step's render gets from the runner. */
export interface RunContext<S> {
  state: S;
  /** Changes the script's state (merged into it). */
  set: (patch: Partial<S>) => void;
  /** The next step, with a state change; clears the coaching. After the last step: the finish screen. */
  next: (patch?: Partial<S>) => void;
  /** An earlier step (index from 0), e.g. desk step 5's Close back to step 4. */
  goTo: (index: number, patch?: Partial<S>) => void;
  /** A wrong scan (a string: "Not that one." and a buzz) or a tip (with its own head); null clears it. */
  coach: (c: Coach | string | null) => void;
  /** When this step began, and now (a step with tick re-renders every second). */
  since: number;
  now: number;
  /** An admin's preview: nothing is saved, and the picker alarm rings in the app only (Part 2 spec 2.2 point 7). */
  preview: boolean;
}

export interface ScriptStep<S> {
  /** "Your turn": one bold instruction. */
  say: (s: S) => string;
  /** And one line of why. */
  why: (s: S) => string;
  /** The real card for that moment, filled with pretend data. No hooks here: it is called during the runner's render. */
  render: (ctx: RunContext<S>) => ReactNode;
  /** Moves on by itself after this many ms (desk step 3). */
  auto?: number;
  /** The offer chime and vibration while on this step (picker step 2). */
  ring?: boolean;
  /** Re-render every second (the offer countdown). */
  tick?: boolean;
  /** One chime as the step begins (restock step 1: a bin ran low). ring is the offer's repeating ring. */
  chime?: boolean;
}

export interface Script<S> {
  role: ScriptRole;
  /** As wide as the role's real screen (the desk: max-w-5xl). Otherwise the phone column. */
  wide?: boolean;
  /** "Practise your role · N min" and the menu's "N min" (choice A). */
  minutes: number;
  /** The offer card's line, before "Nothing you do in the practice is real." */
  offer: string;
  /** The intro card: title, one line, a 3-line outline and the sheet line. */
  title: string;
  intro: string;
  outline: [string, string, string];
  sheetLine: string;
  initial: S;
  steps: ScriptStep<S>[];
  /** The finish card. text follows "Saved. ". */
  finish: { title: string; text: string; back: string };
}
