"use client";

import { useState } from "react";
import { Button, Card, Icon } from "@/components/ds";
import { OLD_LABEL, codeKind, isOldCode, normCode, raceOfBib } from "@/lib/codes";
import type { Pretend } from "../../../../v/practice/practice-codes";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import NowCard, { NOW_BUTTON, NowField } from "../NowCard";
import { buzzFor, int, WIDE_GRID, type LookupAnswer } from "./InboundViews";
import type { ScanVerdict } from "../sound";

/**
 * Fill a file (0065; docs/superhero-files-plan.md choices B, C, E): the step between Create and Put away, on the Inbound
 * phone and the Inventory page's Inbound tab. Scan the file (FA-3), then its first and last BIB; or, for SUPERHERO
 * BIBs, the common SUPERHERO QR as the first BIB, then type how many went in. kit_bib_file_fill decides (one race, at
 * most the folder size apart, no BIB in two files) and filling again replaces what the file held. Then "Now scan the
 * BIB box": the file goes into it (0063's put away); Not now leaves it for Put away.
 * Props in, callbacks out, no request: InboundStation passes the real calls, the practice run pretend ones.
 */

export type FillAnswer = { ok: boolean; message?: string; result?: string; count?: number };

/** Where Fill a file is: the file, its first BIB, its last BIB (or the SUPERHERO count), then the BIB box. */
export type FillStep = "file" | "first" | "last" | "count" | "box";
type Step = FillStep;

/** The file in hand: its code and what it held when scanned ("empty", or "BIB 42001–42100 · 87"). */
/** The file in hand; box = the BIB box it is kept in (0069: FA in BIB-1 …), confirmed by the box scan. */
type Held = { code: string; was: string; box?: string | null };

export default function FillView({
  wide,
  lookup,
  fill,
  place,
  onChanged,
  start = null,
  practice = false,
  pretend = null,
  onStep,
}: {
  /** The Inventory page: the scan on the left, Done here on the right from lg. */
  wide: boolean;
  /** stock-lookup: the file, filled or empty. */
  lookup: (code: string) => Promise<LookupAnswer>;
  /** file-fill: first and last BIB, the SUPERHERO QR as the first BIB, or a count alone. */
  fill: (code: string, first: string | null, last: string | null, count: number | null) => Promise<FillAnswer>;
  /** stock-place: the filled file into its BIB box. */
  place: (file: string, box: string) => Promise<{ ok: boolean; message?: string; result?: string }>;
  onChanged: () => void;
  /** A file to start with (Put away's "Fill it now"). */
  start?: string | null;
  /** Practice runs: practice codes become what they stand for; the Pretend scan for the code expected now. */
  practice?: boolean;
  pretend?: Pretend | null;
  /** Each move to another step (the practice run follows the volunteer with it). */
  onStep?: (step: FillStep) => void;
}) {
  const [step, setStepState] = useState<Step>(start ? "first" : "file");
  const setStep = (s: Step) => {
    setStepState(s);
    onStep?.(s);
  };
  const [held, setHeld] = useState<Held | null>(start ? { code: start, was: "" } : null);
  const [first, setFirst] = useState<string | null>(null);
  const [heroQr, setHeroQr] = useState<string | null>(null);
  const [count, setCount] = useState("");
  const [filledText, setFilledText] = useState("");
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [done, setDone] = useState<{ key: number; text: string }[]>([]);

  function reset() {
    setStep("file");
    setHeld(null);
    setFirst(null);
    setHeroQr(null);
    setCount("");
    setFilledText("");
  }

  const noteDone = (text: string) => setDone((d) => [{ key: Date.now(), text }, ...d].slice(0, 8));

  /** The file label: what it holds now, then the first BIB. */
  async function takeFile(code: string): Promise<ScanVerdict> {
    setBusy(true);
    const res = await lookup(code);
    setBusy(false);
    if (!res.ok || !res.folder) {
      buzzFor(false);
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return false;
    }
    const f = res.folder;
    const was = f.filled ? `${f.holds} · ${f.count}` : "empty";
    setHeld({ code: f.code, was, box: f.box });
    setFirst(null);
    setHeroQr(null);
    setCount("");
    setStep("first");
    setBanner(
      f.filled
        ? { tone: "warn", title: `${f.code} holds ${f.holds}`, text: "Filling it again replaces what it holds." }
        : { tone: "note", title: `${f.code} · empty`, text: "Now scan the first BIB going in (or the SUPERHERO QR)." }
    );
    return true;
  }

  /** A fill answer: done (then the BIB box), a SUPERHERO count to type, or a refusal. */
  function answer(res: FillAnswer, code: string): boolean {
    if (res.result === "hero-count") {
      setStep("count");
      setBanner({ tone: "note", title: "SUPERHERO BIBs", text: `Type how many went into ${code}.` });
      return true;
    }
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Filled" : "Try again")));
    if (!res.ok) return false;
    setFilledText(res.message ?? `${code} filled`);
    noteDone(res.message ?? `${code} filled`);
    setStep("box");
    onChanged();
    return true;
  }

  async function onScan(raw: string): Promise<ScanVerdict> {
    const v = normCode(raw);
    if (isOldCode(v)) {
      buzzFor(false);
      setBanner({ tone: "error", title: OLD_LABEL });
      return false;
    }
    const kind = codeKind(v);
    // Another file label at any step starts again with that file (except as the BIB box step's answer).
    if (kind === "bib_file" && step !== "box") return takeFile(v);
    if (step === "file") {
      buzzFor(false);
      setBanner({ tone: "error", title: "Scan a BIB file label first", text: "FA-1, FB-3… on the file." });
      return false;
    }
    if (!held) return false;

    if (step === "box") {
      if (kind !== "bib_box") {
        buzzFor(false);
        setBanner({
          tone: "error",
          title: `${held.code} goes into ${held.box ?? "a BIB box"}`,
          text: held.box ? `Scan the ${held.box} label, or tap Not now.` : "Scan its BIB-… label, or tap Not now.",
        });
        return false;
      }
      // 0069: a file kept in a box goes back into that box: another box is the wrong one.
      if (held.box && v !== held.box) {
        buzzFor(false);
        setBanner({ tone: "error", title: `${held.code} belongs in ${held.box}, not ${v}`, text: `Put it back in ${held.box} and scan ${held.box}.` });
        return false;
      }
      setBusy(true);
      const res = await place(held.code, v);
      setBusy(false);
      buzzFor(res.ok);
      const back = res.ok && res.result === "same" && held.box ? `${held.code} is back in ${held.box}` : null;
      setBanner(back ? { tone: "done", title: back } : alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
      if (!res.ok) return false;
      noteDone(back ?? res.message ?? `${held.code} put into ${v}`);
      if (res.result !== "same") onChanged();
      reset();
      return true;
    }

    if (kind) {
      buzzFor(false);
      setBanner({ tone: "error", title: "That's one of our labels, not a BIB", text: `Scan the ${step === "last" ? "last" : "first"} BIB going into ${held.code}.` });
      return false;
    }

    if (step === "first") {
      // A BIB number waits for the last one; anything else may be the SUPERHERO QR: the server says.
      if (/^\d{1,9}$/.test(v)) {
        setFirst(v);
        setStep("last");
        const race = raceOfBib(v);
        setBanner({ tone: "note", title: `First BIB ${v}${race ? ` · ${race}` : ""}`, text: `Now scan the last BIB going into ${held.code}.` });
        return true;
      }
      setBusy(true);
      const res = await fill(held.code, raw.trim(), null, null);
      setBusy(false);
      if (res.result === "hero-count") setHeroQr(raw.trim());
      return answer(res, held.code);
    }

    if (step === "last") {
      setBusy(true);
      const res = await fill(held.code, first, v, null);
      setBusy(false);
      return answer(res, held.code);
    }
    return false;
  }

  async function saveCount() {
    const n = int(count);
    if (!held || n === null) return;
    setBusy(true);
    const res = await fill(held.code, heroQr, null, n);
    setBusy(false);
    answer(res, held.code);
  }

  // Four steps either way: the file, the first BIB, the last BIB (or the SUPERHERO count), the BIB box. The fill is
  // saved before the box step, which keeps the green card.
  const label =
    step === "file"
      ? "Fill a file · 1 of 4"
      : step === "first"
        ? "Fill a file · 2 of 4"
        : step === "last"
          ? "Fill a file · 3 of 4"
          : step === "count"
            ? "Fill a file · 3 of 4 · SUPERHERO"
            : "Fill a file · 4 of 4";
  const title =
    step === "file" ? (
      "Scan the BIB file"
    ) : step === "first" ? (
      <>
        Scan the first BIB going into <span className="whitespace-nowrap">{held?.code}</span>
      </>
    ) : step === "last" ? (
      <>
        Scan the last BIB going into <span className="whitespace-nowrap">{held?.code}</span>
      </>
    ) : step === "count" ? (
      <>
        How many SUPERHERO BIBs went into <span className="whitespace-nowrap">{held?.code}</span>?
      </>
    ) : held?.box ? (
      <>
        Put <span className="whitespace-nowrap">{held.code}</span> back in <span className="whitespace-nowrap">{held.box}</span>, scan{" "}
        <span className="whitespace-nowrap">{held.box}</span>
      </>
    ) : (
      <>
        Now scan the BIB box for <span className="whitespace-nowrap">{held?.code}</span>
      </>
    );

  const scan = (
    <NowCard
      tone={step === "box" ? "done" : "wait"}
      label={label}
      title={title}
      aside={
        held && step !== "file" ? (
          <Button size="sm" onClick={reset} disabled={busy}>
            Clear
          </Button>
        ) : undefined
      }
    >
      {step === "count" ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void saveCount();
          }}
        >
          <NowField label="SUPERHERO BIBs in the file" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} autoFocus />
          <Button type="submit" variant="dark" className={NOW_BUTTON} disabled={busy || int(count) === null}>
            <Icon name="save" size={18} />
            Save {held?.code}
          </Button>
        </form>
      ) : (
        <ScanInput
          key={step}
          big
          label={
            step === "file"
              ? "BIB file label (FA-…)"
              : step === "first"
                ? "First BIB (or the SUPERHERO QR)"
                : step === "last"
                  ? "Last BIB"
                  : held?.box
                    ? `BIB box label (${held.box})`
                    : "BIB box label (BIB-…)"
          }
          onScan={onScan}
          disabled={busy}
          practice={practice}
          pretend={pretend}
        />
      )}
      {step === "box" && (
        <>
          <p className="text-16 text-ink">{filledText}</p>
          <Button className="h-11! self-start" onClick={reset} disabled={busy}>
            Not now
          </Button>
        </>
      )}
      {(step === "first" || step === "last") && held && (
        <p className="text-14 text-ink-muted">
          {held.was ? `${held.code} · ${held.was}. ` : ""}
          {step === "last" && first ? `First BIB ${first}. ` : ""}
          One race per file, up to the folder size in numbers.
        </p>
      )}
      {step === "file" && (
        <p className="text-14 text-ink-muted">
          Scan the file, then its first and last BIB. SUPERHERO BIBs: scan the SUPERHERO QR, then type how many.
        </p>
      )}
    </NowCard>
  );

  const doneCard = (done.length > 0 || wide) && (
    <Card title="Done here">
      {done.length === 0 ? (
        <p className="text-14 text-ink-muted">Files filled and put into BIB boxes from here show up here.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {done.map((d) => (
            <li key={d.key} className="py-2 text-14 text-ink">
              {d.text}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  const main = (
    <div className="flex flex-col gap-4">
      {scan}
      <ResultBanner banner={banner} />
    </div>
  );
  if (!wide) {
    return (
      <div className="flex flex-col gap-4">
        {main}
        {doneCard}
      </div>
    );
  }
  return (
    <div className={WIDE_GRID}>
      {main}
      {doneCard}
    </div>
  );
}
