"use client";

import { useEffect, useState } from "react";
import { Button, Icon } from "@/components/ds";
import { buzz, chime, useRinging } from "../../admin/(protected)/kit/sound";
import { DEFAULT_SIREN_AFTER_S } from "@/lib/alerts-shared";
import type { Coach, RunContext, Script } from "./script";

type Phase = "intro" | "run" | "finish";
type SaveState = "saving" | "saved" | "preview" | "failed";

/** The clock, read only in event handlers and effects (a step change, a timer): never while rendering. */
const clock = () => Date.now();

/**
 * The practice run's frame (docs/v-practice-run-design.md section 2.2): the yellow PRACTICE bar with Step N of M and
 * Leave, a progress line, the blue real-task bar, Your turn with its coaching, the step's real card, then Finish
 * practice and the save. Owns every bit of state; Leave keeps nothing. Its only request is POST /api/v/practice.
 */
export default function PracticeRunner<S>({
  script,
  save,
  attention,
  onLeave,
  onSaved,
  sirenAfterS = DEFAULT_SIREN_AFTER_S,
}: {
  script: Script<S>;
  /** A volunteer's run is saved; an admin's preview never is (nothing is sent). */
  save: boolean;
  /** A real offer, task or desk alert is waiting on the role's screen underneath (the station's onAttention). */
  attention: boolean;
  onLeave: () => void;
  /** Saved: the page re-reads its data, so the card and the menu item go. */
  onSaved: () => void;
  /** 0061: a ring step chimes once, then sirens after this many seconds. */
  sirenAfterS?: number;
}) {
  const [phase, setPhase] = useState<Phase>("intro");
  const [index, setIndex] = useState(0);
  const [state, setState] = useState<S>(script.initial);
  const [coach, setCoach] = useState<Coach | null>(null);
  const [since, setSince] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [saveState, setSaveState] = useState<SaveState>("saving");
  const total = script.steps.length;
  const step = phase === "run" ? script.steps[index] : null;

  // 0061: a ring step chimes and buzzes once, then sirens once it has rung sirenAfterS seconds (0 = at once).
  // The ring step ticks every second (tick: true), so now moves on; since is the step's start.
  const ringing = !!step?.ring;
  useRinging(ringing && (now - since) / 1000 >= sirenAfterS);
  useEffect(() => {
    if (!ringing || sirenAfterS <= 0) return;
    chime();
    buzz(300);
  }, [ringing, sirenAfterS]);

  // One chime as a step that asks for it begins (choice H).
  const chimeNow = !!step?.chime;
  useEffect(() => {
    if (chimeNow) chime();
  }, [chimeNow, index]);

  const tick = !!step?.tick;
  useEffect(() => {
    if (!tick) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [tick]);

  // A step that moves on by itself (desk step 3). Never the last step.
  const auto = step?.auto;
  useEffect(() => {
    if (!auto) return;
    const timer = setTimeout(() => {
      const t = Date.now();
      setIndex((i) => i + 1);
      setCoach(null);
      setSince(t);
      setNow(t);
    }, auto);
    return () => clearTimeout(timer);
  }, [auto, index]);

  async function finish() {
    if (!save) {
      setSaveState("preview");
      return;
    }
    setSaveState("saving");
    const res = await fetch("/api/v/practice", { method: "POST" })
      .then((r) => r.json() as Promise<{ ok?: boolean; saved?: boolean }>)
      .catch(() => null);
    if (res?.ok && res.saved) {
      setSaveState("saved");
      onSaved();
    } else {
      setSaveState("failed");
    }
  }

  function goTo(i: number, patch?: Partial<S>) {
    if (patch) setState((s) => ({ ...s, ...patch }));
    setCoach(null);
    const t = clock();
    setSince(t);
    setNow(t);
    if (i < total) {
      setPhase("run");
      setIndex(i);
      return;
    }
    setPhase("finish");
    void finish();
  }

  const ctx: RunContext<S> = {
    state,
    set: (patch) => setState((s) => ({ ...s, ...patch })),
    next: (patch) => goTo(index + 1, patch),
    goTo,
    coach: (c) => {
      if (typeof c === "string") buzz();
      setCoach(typeof c === "string" ? { text: c } : c);
    },
    since,
    now,
    preview: !save,
  };

  const pct = phase === "intro" ? 0 : phase === "finish" ? 100 : Math.round((index / total) * 100);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={script.title}
      className="fixed inset-0 z-[90] flex flex-col overflow-y-auto bg-surface-page"
    >
      <div className="sticky top-0 z-10 bg-[#FEF0C7] pt-[env(safe-area-inset-top)] text-[#93370D]">
        <div className="mx-auto flex h-12 max-w-5xl items-center gap-2 px-3">
          <span className="rounded-4 bg-[#93370D] px-1.5 py-0.5 text-12 font-bold tracking-wide text-[#FEF0C7]">PRACTICE</span>
          <span className="text-14">nothing is real</span>
          <span className="ml-auto text-14 font-semibold tabular-nums">{phase === "run" ? `Step ${index + 1} of ${total}` : ""}</span>
          <button
            type="button"
            onClick={onLeave}
            aria-label="Leave the practice"
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#FEDF89]"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="h-1 bg-[#FEDF89]">
          <div className="h-full bg-[#DC6803] transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        {attention && (
          <div role="status" className="flex items-center gap-3 bg-[#EFF8FF] px-3 py-2.5 text-14 text-on-tint-blue">
            <p className="min-w-0 flex-1">
              <span className="font-semibold">A real task is waiting.</span> Leave the practice to take it.
            </p>
            <Button size="sm" variant="dark" onClick={onLeave}>
              Leave practice
            </Button>
          </div>
        )}
      </div>

      <div className={`mx-auto w-full px-3 pb-8 pt-4 ${script.wide ? "max-w-5xl" : "max-w-lg"}`}>
        {phase === "intro" && (
          <section className="mx-auto max-w-lg rounded-12 border border-line bg-white p-5">
            <h1 className="text-24 font-semibold text-ink">{script.title}</h1>
            <p className="mt-1 text-14 text-ink-secondary">{script.intro}</p>
            <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-14 text-ink">
              {script.outline.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
            <p className="mt-4 rounded-8 bg-surface-tertiary px-3 py-2.5 text-12 text-ink-secondary">{script.sheetLine}</p>
            <Button variant="dark" className="mt-5 h-12! w-full text-16!" onClick={() => goTo(0)}>
              Begin
            </Button>
          </section>
        )}

        {step && (
          <>
            <section aria-live="polite" className="mb-4 rounded-12 border border-line border-l-[5px] border-l-dark bg-white px-4 py-3">
              <p className="text-12 font-semibold uppercase tracking-wide text-ink-tertiary">Your turn</p>
              <p className="mt-1 text-18 font-semibold text-ink">{step.say(state)}</p>
              <p className="mt-0.5 text-14 text-ink-secondary">{step.why(state)}</p>
              {coach && (
                <p
                  className={`mt-2 rounded-8 px-3 py-2 text-14 ${
                    coach.head ? "bg-tint-orange text-on-tint-orange" : "bg-tint-red text-on-tint-red"
                  }`}
                >
                  <span className="font-semibold">{coach.head ?? "Not that one."}</span> {coach.text}
                </p>
              )}
            </section>
            {step.render(ctx)}
            {index === total - 1 && (
              <Button variant="dark" className="mt-4 h-12! w-full text-16!" onClick={() => goTo(total)}>
                Finish practice
              </Button>
            )}
          </>
        )}

        {phase === "finish" && (
          <section className="mx-auto flex max-w-lg flex-col items-center gap-3 rounded-12 border border-line bg-white p-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-tint-green text-on-tint-green">
              <Icon name="check" size={28} />
            </span>
            <h1 className="text-24 font-semibold text-ink">{script.finish.title}</h1>
            <p className="text-14 text-ink-secondary">
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? `Saved. ${script.finish.text}`
                  : saveState === "preview"
                    ? "Admin preview: not saved."
                    : "Couldn't save it: the practice stays in your menu."}
            </p>
            <Button variant="dark" disabled={saveState === "saving"} className="h-12! w-full text-16!" onClick={onLeave}>
              {script.finish.back}
            </Button>
          </section>
        )}
      </div>
    </div>
  );
}
