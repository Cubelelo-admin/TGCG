"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, Icon, StatusPill } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import type { PickerBin, PickerLine, PickerTask } from "@/lib/expo";
import { PretendScan, REFUSED_ALERT, ResultBanner, isTouchFirst, type Alert } from "../ScanInput";
import { buzz, scanRefused, scanSound } from "../sound";
import { fromPractice, isPracticeCode, type Pretend } from "../../../../v/practice/practice-codes";
import TaskCamera from "./TaskCamera";
import { NO_FILE, deskOf, isUnprintedBib } from "@/lib/codes";
import DeskTag from "../DeskTag";
import { cameraLine, currentStep, progress, takeWhat, taskSteps, type Step } from "./steps";

// "Camera off" is remembered on this phone (localStorage), read through useSyncExternalStore.
const CAMERA_KEY = "tgcg.picker.camera";
const CAMERA_EVENT = "tgcg-picker-camera";
function subscribeCamera(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CAMERA_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CAMERA_EVENT, onChange);
  };
}
const readCameraOff = () => window.localStorage.getItem(CAMERA_KEY) === "off";
function saveCameraOff(off: boolean) {
  if (off) window.localStorage.setItem(CAMERA_KEY, "off");
  else window.localStorage.removeItem(CAMERA_KEY);
  window.dispatchEvent(new Event(CAMERA_EVENT));
}

/**
 * The picker's screen during an accepted task (docs/volunteer-assignments-design.md §4.1,
 * docs/volunteer-now-card-design.md 3). Top: the step in large type, with the live camera and a box to type a code
 * (it also takes a hardware scanner) inside the same card under it; then BIB not found (0082, BIB steps) / Bin is empty /
 * Give task back; a progress bar pinned to the bottom. Every scan (camera, typed or hardware) goes to onScan: one server action per scan.
 */
export default function TaskScreen({
  task,
  alert,
  note,
  onDismissNote,
  connError,
  busy,
  onScan,
  onBinEmpty,
  onGiveBack,
  onBibMissing,
  practice,
}: {
  task: PickerTask;
  /** The last scan's result (or another action's): over the camera's bottom edge. */
  alert: Alert | null;
  /** An assignment change (0033), until dismissed. */
  note: Alert | null;
  onDismissNote: () => void;
  connError: boolean;
  busy: boolean;
  /** Sends one scan. Resolves true when it moved the task on (a green answer). */
  onScan: (code: string) => Promise<boolean>;
  onBinEmpty: (bin: PickerBin) => void;
  onGiveBack: () => void;
  /** 0082: this BIB can't be found anywhere (asked first, inline). Without it, no BIB not found button (practice). */
  onBibMissing?: (line: PickerLine) => void;
  /**
   * Inside a practice run (v/practice): practice codes become what they stand for, and the script gives the Pretend
   * scan for each step. Without it, a PRACTICE- code is refused here and never reaches onScan (spec 3.2).
   */
  practice?: { pretend: (step: Step) => Pretend | null };
}) {
  const cameraOff = useSyncExternalStore(subscribeCamera, readCameraOff, () => true);
  // Why the camera couldn't start (blocked, missing, not https), shown in its place.
  const [problem, setProblem] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  // Codes that already did their job in this task (a bin or BIB picked). The camera keeps seeing a
  // label after it is scanned: those repeats are dropped instead of showing "already picked". Not a T-shirt task's
  // codes (0051): every shirt of a size carries the same QR, so it is scanned once per shirt.
  const usedCodes = useRef(new Set<string>());

  // A laptop with a hardware scanner types straight into the box. (On a phone, focusing it would
  // pop the keyboard up.)
  useEffect(() => {
    if (!isTouchFirst()) inputRef.current?.focus();
  }, []);

  const steps = taskSteps(task);
  const step = currentStep(steps);
  const p = progress(task, steps);
  const pretend = practice?.pretend(step) ?? null;
  const showCamera = !cameraOff && problem === null;
  // A practice code outside a run (spec 3.2): shown in place of the last answer until the next scan.
  const [refused, setRefused] = useState<Alert | null>(null);
  const shown = refused ?? alert;

  async function scan(raw: string, fromCamera: boolean) {
    let value = raw.trim().toUpperCase();
    if (!value) return;
    if (isPracticeCode(value)) {
      if (!practice) {
        setRefused(REFUSED_ALERT);
        buzz();
        scanRefused();
        return;
      }
      value = fromPractice(value);
    }
    if (fromCamera && usedCodes.current.has(value)) return;
    setRefused(null);
    const moved = await onScan(value);
    scanSound(moved);
    // Every SUPERHERO BIB carries the same QR (0065): scanned once per child, like a size's shirts.
    if (moved && task.kind !== "tshirt" && task.kind !== "superhero") usedCodes.current.add(value);
  }

  // The camera and the type box: inside the step's card, under the step (docs/volunteer-now-card-design.md 3).
  const scanner = (
    <div>
      {showCamera ? (
        <TaskCamera
          line={cameraLine(task, step)}
          alert={shown}
          onScan={(v) => scan(v, true)}
          onOff={() => saveCameraOff(true)}
          onError={setProblem}
        />
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-12 bg-surface-tertiary px-3 py-2.5">
          <p className="min-w-0 text-14 font-medium text-ink-tertiary">{problem ?? "Camera off: type the code below"}</p>
          <Button
            className="h-11! shrink-0"
            onClick={() => {
              setProblem(null);
              saveCameraOff(false);
            }}
          >
            Turn camera on
          </Button>
        </div>
      )}
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const typed = code;
          setCode("");
          void scan(typed, false).then(() => {
            if (!isTouchFirst()) inputRef.current?.focus();
          });
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Code
        </label>
        <input
          id={inputId}
          ref={inputRef}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="Camera can't read it? Type the code"
          className="h-12 min-w-0 flex-1 rounded-6 border border-line bg-white px-3 font-mono text-18 uppercase tracking-wide text-ink outline-hidden placeholder:font-sans placeholder:text-14 placeholder:normal-case placeholder:tracking-normal placeholder:text-ink-muted focus:border-accent focus:ring-2 focus:ring-accent-soft"
        />
        <Button type="submit" variant="dark" className="h-12! px-5!">
          Enter
        </Button>
      </form>
      {pretend && <PretendScan pretend={pretend} disabled={busy} onScan={(c) => void scan(c, false)} />}
      {!showCamera && <ResultBanner banner={shown} className="mt-2" />}
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <ResultBanner banner={note} onDismiss={onDismissNote} />
      {connError && (
        <p>
          <StatusPill tone="expired">Connection problem: retrying</StatusPill>
        </p>
      )}
      <StepCard
        task={task}
        step={step}
        busy={busy}
        scanner={scanner}
        onBinEmpty={onBinEmpty}
        onGiveBack={onGiveBack}
        onBibMissing={onBibMissing}
      />

      <div className="sticky bottom-0 z-10 -mx-3 border-t border-line-secondary bg-white px-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-2.5 text-14 text-ink-tertiary">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <span className="font-semibold text-ink">{p.label}</span>
          <span>
            {p.picked} · {task.orderCode} → <span className="font-mono font-semibold text-ink">{task.crate ?? "—"}</span>
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Task progress"
          aria-valuemin={0}
          aria-valuemax={p.total}
          aria-valuenow={p.done}
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-tertiary"
        >
          <div
            className="h-full rounded-full bg-[#079455] transition-[width] duration-300"
            style={{ width: `${Math.round((p.done / p.total) * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

/** One instruction in large type, the scanner under it. When a scan finishes it, the next step replaces it. */
function StepCard({
  task,
  step,
  busy,
  scanner,
  onBinEmpty,
  onGiveBack,
  onBibMissing,
}: {
  task: PickerTask;
  step: Step;
  busy: boolean;
  /** The camera and the type box. */
  scanner: ReactNode;
  onBinEmpty: (bin: PickerBin) => void;
  onGiveBack: () => void;
  onBibMissing?: (line: PickerLine) => void;
}) {
  // Which question is open: give back, "is this bin empty?" for one bin, or "BIB not found?" for one BIB (so a step
  // change can't apply it to the next bin or BIB).
  const [ask, setAsk] = useState<
    { kind: "giveback" } | { kind: "empty"; bin: string } | { kind: "missing"; line: string } | null
  >(null);
  const giveBackConfirm = (
    <InlineConfirm
      size="md"
      buttonClassName="h-12!"
      confirmLabel="Give it back"
      cancelLabel="Keep it"
      busy={busy}
      onConfirm={() => {
        setAsk(null);
        onGiveBack();
      }}
      onCancel={() => setAsk(null)}
    >
      Give this task back? It goes back in the queue.
    </InlineConfirm>
  );

  if (step.type === "drop") {
    return (
      <>
        <section className="rounded-12 bg-tint-green px-4 py-3.5 text-center">
          <p className="flex items-center justify-center gap-1 text-14 font-semibold uppercase tracking-wide text-on-tint-green">
            <Icon name="check" size={16} />
            All picked
          </p>
          <p className="mt-1.5 text-18 font-semibold text-ink">Drop everything in pigeonhole</p>
          {/* One exception to the Dock type scale: read at arm's length while carrying the items. */}
          <p className="my-1 break-all font-mono text-[56px] font-bold leading-[62px] text-on-tint-green">{task.crate ?? "—"}</p>
          {task.crate && deskOf(task.crate) && <DeskTag station={deskOf(task.crate)!} className="mb-1" />}
          <p className="text-16 text-ink-secondary">Then scan its label to finish.</p>
        </section>
        {scanner}
        {ask?.kind === "giveback" ? (
          giveBackConfirm
        ) : (
          <Button onClick={() => setAsk({ kind: "giveback" })} disabled={busy} className="h-12! w-full">
            Can&apos;t finish: give this task back
          </Button>
        )}
      </>
    );
  }

  const bin = step.bin;
  // 0065: no "Bin is empty" for a BIB in no file, or for SUPERHERO files (any other SUPERHERO file will do).
  const canFlag = !bin.empty && bin.code !== NO_FILE && task.kind !== "superhero";
  // 0082: a BIB nobody can find. The desk sends the runner to the support desk; the rest of the task goes on.
  const missingLine = (step.type === "bib" || step.type === "hero") && onBibMissing ? step.line : null;
  const what = step.type === "hero" ? "a SUPERHERO BIB" : `BIB ${missingLine?.bib ?? "?"}`;
  return (
    <>
      <section className="rounded-12 border-2 border-dark bg-white px-4 py-3.5">
        {step.type === "shirts" && (
          <>
            <p className="text-14 font-semibold uppercase tracking-wide text-ink-tertiary">Take</p>
            <p className="text-36 font-bold text-ink">
              {bin.count - bin.picked} × size {bin.size ?? "?"}
            </p>
            <p className="mt-0.5 text-16 text-ink-secondary">
              from bin <span className="break-all font-mono text-24 font-bold text-ink">{bin.code}</span>
            </p>
            <p className="mt-2 text-14 text-ink-secondary">Scan the QR on each shirt.</p>
            <p className="mt-1 text-14 font-semibold tabular-nums text-ink">
              {bin.picked} of {bin.count} picked
            </p>
          </>
        )}
        {step.type === "take" && (
          <>
            <p className="text-14 font-semibold uppercase tracking-wide text-ink-tertiary">Take</p>
            <p className="text-36 font-bold text-ink">{takeWhat(task.kind, bin)}</p>
            <p className="mt-0.5 text-16 text-ink-secondary">
              from bin <span className="break-all font-mono text-24 font-bold text-ink">{bin.code}</span>
            </p>
            <p className="mt-2 text-14 text-ink-secondary">
              Then scan the bin label: that picks {bin.count - bin.picked === 1 ? "it" : "them"}.
            </p>
          </>
        )}
        {step.type === "bib" && (
          <>
            <p className="text-14 font-semibold uppercase tracking-wide text-ink-tertiary">Get it from</p>
            {isUnprintedBib(step.line.bib) ? (
              <p className="mt-0.5 text-16 font-semibold text-[#B54708]">
                BIB {step.line.bib} wasn&apos;t printed: take a spare BIB from the 40xxx stack and scan it. Its number becomes theirs.
              </p>
            ) : bin.code === NO_FILE ? (
              <p className="mt-0.5 text-16 font-semibold text-[#B54708]">Not in a file yet: find it, then scan it</p>
            ) : (
              <BibPath path={bin.path} file={bin.code} />
            )}
            <p className="mt-3 text-14 font-semibold uppercase tracking-wide text-ink-tertiary">Scan BIB</p>
            <p className="text-36 font-bold text-ink">{step.line.bib ?? "?"}</p>
            <p className="mt-1 text-14 text-ink-secondary">Scan the number on the BIB. No need to scan the file.</p>
          </>
        )}
        {step.type === "hero" && (
          <>
            <p className="text-14 font-semibold uppercase tracking-wide text-ink-tertiary">
              Take a SUPERHERO BIB · {step.n} of {step.of}
            </p>
            {bin.code === NO_FILE ? (
              <p className="mt-0.5 text-16 font-semibold text-[#B54708]">No SUPERHERO file filled yet: take one and scan it</p>
            ) : (
              <BibPath path={bin.path} file={bin.code} />
            )}
            <p className="mt-2 text-36 font-bold text-ink">SUPERHERO</p>
            <p className="mt-1 text-14 text-ink-secondary">Scan its QR, once for each child. No need to scan the file.</p>
          </>
        )}
        <div className="mt-3">{scanner}</div>
        {bin.empty && (
          <ResultBanner
            className="mt-3"
            banner={{ tone: "warn", title: "Bin marked empty", text: "Restock is on the way. Wait here or give the task back." }}
          />
        )}
      </section>
      {ask?.kind === "giveback" ? (
        giveBackConfirm
      ) : ask?.kind === "missing" && missingLine && ask.line === missingLine.lineId ? (
        <InlineConfirm
          size="md"
          danger
          buttonClassName="h-12!"
          confirmLabel="Not found"
          cancelLabel="Keep looking"
          busy={busy}
          onConfirm={() => {
            setAsk(null);
            onBibMissing?.(missingLine);
          }}
          onCancel={() => setAsk(null)}
        >
          Can&apos;t find {what} anywhere? Check the files next to it, the floor and the table first. The desk will send
          the runner to the support desk.
        </InlineConfirm>
      ) : ask?.kind === "empty" && ask.bin === bin.code && canFlag ? (
        <InlineConfirm
          size="md"
          danger
          buttonClassName="h-12!"
          confirmLabel="Yes, empty"
          cancelLabel="No"
          busy={busy}
          onConfirm={() => {
            setAsk(null);
            onBinEmpty(bin);
          }}
          onCancel={() => setAsk(null)}
        >
          Is <span className="font-mono font-semibold">{bin.code}</span> empty? Restock will be told to refill it.
        </InlineConfirm>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {missingLine && (
            <Button
              onClick={() => setAsk({ kind: "missing", line: missingLine.lineId })}
              disabled={busy}
              className="col-span-2 h-12! text-[#B42318]!"
            >
              {step.type === "hero" ? "SUPERHERO BIB not found" : "BIB not found"}
            </Button>
          )}
          {canFlag && (
            <Button onClick={() => setAsk({ kind: "empty", bin: bin.code })} disabled={busy} className="h-12! text-[#B42318]!">
              Bin is empty
            </Button>
          )}
          <Button onClick={() => setAsk({ kind: "giveback" })} disabled={busy} className={`h-12! ${canFlag ? "" : "col-span-2"}`}>
            Give task back
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * Where to get a BIB (0067): BIB box › file, big. No location: the BIB boxes stand together. A file not in a BIB box
 * yet still shows its code, with a warning.
 */
function BibPath({ path, file }: { path: { location: string | null; box: string | null } | null; file: string }) {
  return (
    <>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-24 font-bold text-ink">
        {path?.box && (
          <>
            <span className="break-all">{path.box}</span>
            <Icon name="chevronRight" size={20} className="text-ink-tertiary" />
          </>
        )}
        <span className="break-all">{file}</span>
      </p>
      {!path?.box && <p className="mt-0.5 text-14 font-semibold text-[#B54708]">Not in a BIB box yet: ask the BIB lead</p>}
    </>
  );
}
