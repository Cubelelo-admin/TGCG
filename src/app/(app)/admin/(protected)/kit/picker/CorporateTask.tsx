"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button, Card, Icon, StatusPill, TextField } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  CORP_ITEM_NAME,
  corpStep,
  fmt,
  itemNoun,
  type CorpBibRun,
  type CorpHeroFile,
  type CorpLine,
  type CorpShareBox,
  type CorpSizeSources,
  type CorpTaskView,
} from "@/lib/corporate-shared";
import ScanInput, { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import PrintPicker from "../print/PrintPicker";
import { usePrinter } from "../print/PrintNotices";
import { usePrintJobs } from "../inventory-client";
import { buzz, useLatestReply, usePoll, type ScanVerdict } from "../expo-client";
import { postCorp } from "../corporate-client";
import { NO_FILE, codeKind } from "@/lib/codes";

type Job = { id: string; ref: string };

/** What a packing action answers (the corporate route): the function's answer plus the task as it is now. */
type Answer = {
  result?: string;
  count?: number;
  zone?: string;
  task?: CorpTaskView | null;
  job?: Job | null;
  jobs?: Job[];
};

/** One buzz when it worked, two on a refusal (as the inbound screen). */
const buzzFor = (ok: boolean) => (ok ? buzz(150) : navigator.vibrate?.([200, 120, 200]));

/** "24 × T-shirt M", "BIB 1201–1250", "1 × SUPERHERO BIB". */
function lineText(l: CorpLine) {
  if (l.how === "bib") return l.bibFrom === l.bibTo ? `BIB ${l.bibFrom}` : `BIB ${l.bibFrom}–${l.bibTo}`;
  return `${fmt(l.qty)} × ${CORP_ITEM_NAME[l.item]}${l.size ? ` ${l.size}` : ""}`;
}

type BibDraft = { folder: string | null; first: string | null; last: string | null; count: number | null };
const NO_BIB: BibDraft = { folder: null, first: null, last: null, count: null };

/**
 * The picker's packing screen for an accepted corporate task (0047; plan Task 7). One step at a time, driven by the
 * task's unfinished box (corpStep), so a reload resumes where it was: New box, scan its label, fill it (a whole stock
 * box, or counted from a stock box: shirt scans, a typed or weighed quantity, BIB runs), Close (the manifest prints),
 * scan the manifest and the box label, then the next box or Drop boxes into the order's zone. One scan field reads
 * every scan and the step decides what it means. Every answer carries the fresh task and the screen redraws from it.
 * No runner names or contact details anywhere: the company, codes, items, sizes, quantities, BIB numbers, locations.
 */
export default function CorporateTask({
  eventId,
  taskId,
  note,
  onDismissNote,
  connError,
  onDone,
}: {
  eventId: string;
  taskId: string;
  /** An assignment change (0033), until dismissed. */
  note: Alert | null;
  onDismissNote: () => void;
  connError: boolean;
  /** The last drop finished the task: the picker goes back to waiting for offers. */
  onDone: (message: string) => void;
}) {
  const [task, setTask] = useState<CorpTaskView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  const latest = useLatestReply();
  // /v (14 Dec): a print asks for the printer when none is saved (the pop-up); its news goes to the bell.
  const printer = usePrinter();
  const station = printer.station;
  /** Can print: a saved printer, or /v, where the button asks for one. */
  const canPrint = station !== null || printer.managed;
  /** A print action with the printer: the saved one or the one picked now; nothing when none is picked. */
  async function withPrinter(body: Record<string, unknown>) {
    const at = await printer.ensure();
    if (!at) return;
    await act({ ...body, station: at });
  }
  const print = usePrintJobs(eventId);

  // What the current step has collected so far; cleared whenever the step changes.
  const [mode, setMode] = useState<"whole" | "count" | null>(null);
  const [typing, setTyping] = useState(false);
  const [qty, setQty] = useState("");
  const [grams, setGrams] = useState("");
  const [bib, setBib] = useState<BibDraft>(NO_BIB);
  const [manifest, setManifest] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [zoneScanned, setZoneScanned] = useState<string | null>(null);
  // 0072: adding this item to a box of the same order (its label is scanned next).
  const [taking, setTaking] = useState(false);
  // The task finished (a drop, or another picker took its last box): onDone once.
  const doneRef = useRef(false);
  function finished(message: string) {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(message);
  }

  const step = task ? corpStep(task) : null;
  const stepKey = task ? `${task.open?.code ?? ""}|${task.open?.status ?? ""}|${step}` : "";
  const [seenKey, setSeenKey] = useState(stepKey);
  if (seenKey !== stepKey) {
    setSeenKey(stepKey);
    setMode(null);
    setTyping(false);
    setQty("");
    setGrams("");
    setBib((b) => ({ ...NO_BIB, folder: b.folder }));
    setManifest(null);
    setTaking(false);
  }

  async function load() {
    if (busyRef.current) return; // an action is on its way; its answer carries the task
    const ticket = latest.begin();
    const res = await postCorp<{ task?: CorpTaskView }>({ action: "task", taskId });
    if (latest.isStale(ticket)) return;
    if (!res.ok || !res.task) {
      setLoadError(res.message ?? "Can't load the task: retrying");
      return;
    }
    setLoadError(null);
    setTask(res.task);
    // 0072: another picker took this task's last box (kit_corp_box_take) and that finished the task.
    if (res.task.status === "done") finished(`Task done: ${CORP_ITEM_LABEL[res.task.item]} for ${res.task.company}`);
  }
  // Now, then every 15 s: other pickers take stock from the same boxes.
  usePoll(load, 15_000);

  /** The alert and the buzz; answers ok, so a scan path can return it as its sound (true = beep, false = low tone). */
  function say(ok: boolean, message: string): boolean {
    buzzFor(ok);
    setAlert(alertFrom(ok, message));
    return ok;
  }

  /** One packing action. The answer's task redraws the screen; its message is the alert. */
  async function act(body: Record<string, unknown>): Promise<Answer & { ok: boolean; message?: string }> {
    busyRef.current = true;
    setBusy(true);
    const ticket = latest.begin();
    const res = await postCorp<Answer>({ ...body, taskId });
    busyRef.current = false;
    setBusy(false);
    if (!latest.isStale(ticket) && res.task) setTask(res.task);
    if (res.job) print.add([res.job]);
    if (res.jobs) print.add(res.jobs);
    say(res.ok, res.message ?? (res.ok ? "Done" : "Try again"));
    if (res.ok && res.result === "task_done") {
      const msg = res.message ?? "Task done";
      const at = msg.indexOf("Task done");
      finished(at >= 0 ? msg.slice(at) : msg);
    }
    return res;
  }

  if (!task || !step) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">{loadError ?? "Loading the task…"}</p>
      </Card>
    );
  }

  const box = task.open;
  const hasWhole = !!box?.lines.some((l) => l.how === "whole");
  // 0072: a box can hold other tasks' items; Undo takes back only this task's last line.
  const lastLine = box?.lines.filter((l) => l.item === task.item).at(-1) ?? null;
  /** This task's open box is still empty: taking another box cancels it. */
  const emptyBox = !!box && box.status === "open" && box.lines.length === 0;
  const canTake = task.shareable.length > 0;
  /** 0072: a box of the order left open for the next item (no task): it is added to before any new box. */
  const firstLeft = task.shareable.find((b) => b.status === "open" && b.withItem === null) ?? null;
  /** This task is the order's last item: its box can't be left open, and a box left open is its to close. */
  const lastItem = task.othersOpen === 0;
  const mustTake = lastItem && firstLeft !== null && task.total.left === 0;
  const toDrop = task.boxes.filter((b) => b.status === "ready");
  const showDrop =
    dropping ||
    (task.total.left === 0 && (step === "packed" || step === "done") && toDrop.length > 0);
  const itemName = CORP_ITEM_LABEL[task.item];

  function startDrop() {
    setDropping(true);
    setZoneScanned(null);
  }

  /** 0073: the boxes go in any free zone, or one the order's boxes are in: its label first (answered at once), then each
   *  box; the first box dropped takes the zone. A full zone: scan another one. */
  async function scanDrop(v: string): Promise<boolean> {
    if (codeKind(v) === "zone") {
      const res = await act({ action: "zone-check", zone: v });
      setZoneScanned(res.ok ? v : null);
      return res.ok;
    }
    if (!zoneScanned) return say(false, "Scan the label of a free zone first, then each box (its label or manifest)");
    const res = await act({ action: "drop", zone: zoneScanned, box: v });
    // 0072: the last item, with a box of the order left open: back to the step, which says to take it and close it.
    if (res.ok && res.result === "take_left") setDropping(false);
    if (!res.ok && /another order|isn't a zone/.test(res.message ?? "")) setZoneScanned(null);
    return res.ok;
  }

  async function scanBib(v: string): Promise<boolean> {
    if (codeKind(v) === "bib_file") {
      setBib({ ...NO_BIB, folder: v });
      return say(true, `File ${v}: now scan the first BIB of the run`);
    }
    if (!bib.folder) return say(false, "Scan the BIB file first (FA-…)");
    if (!/^\d+$/.test(v)) return say(false, "Scan the BIB barcode");
    if (!bib.first || bib.count !== null) {
      setBib({ ...NO_BIB, folder: bib.folder, first: v });
      return say(true, `First BIB ${v}: now scan the last BIB of the run`);
    }
    return checkRun(bib.first, v);
  }

  /** 0065 (choice N): the SUPERHERO file, then the common SUPERHERO QR once per child. */
  async function scanHero(v: string): Promise<boolean> {
    if (codeKind(v) === "bib_file") {
      setBib({ ...NO_BIB, folder: v });
      return say(true, `File ${v}: now scan a SUPERHERO BIB for each child`);
    }
    if (!bib.folder) return say(false, "Scan the SUPERHERO file first (FA-…)");
    const res = await act({ action: "hero", file: bib.folder, code: v });
    if (!res.ok && /isn't a SUPERHERO file/.test(res.message ?? "")) setBib(NO_BIB);
    return res.ok;
  }

  async function checkRun(first: string, last: string): Promise<boolean> {
    const res = await act({ action: "bib", folder: bib.folder, first, last, count: null });
    if (res.ok && res.result === "count") setBib({ folder: bib.folder, first, last, count: res.count ?? null });
    else setBib({ ...NO_BIB, folder: bib.folder });
    return res.ok;
  }

  /** One scan in the packing task: true = taken (beep), false = refused (low tone). */
  async function onScan(raw: string): Promise<ScanVerdict> {
    const v = raw.trim().toUpperCase();
    if (!v) return;
    if (showDrop) return scanDrop(v);
    if (taking) {
      if (codeKind(v) !== "order_box") return say(false, "Scan the box label (CB-…)");
      const res = await act({ action: "take", box: v });
      if (res.ok) setTaking(false);
      return res.ok;
    }
    switch (step) {
      case "new-box":
        return say(false, "Tap New box first: its label prints, then scan it");
      case "label":
        return (await act({ action: "box-label", code: v })).ok;
      case "choose":
        if (!mode) return say(false, "Tap Whole stock box or Count into this box first");
        return (await act({ action: mode === "whole" ? "whole" : "source", code: v })).ok;
      case "count":
        if (hasWhole) return say(false, "The box holds a whole stock box: close it");
        if (codeKind(v) === "stock_box") return (await act({ action: "source", code: v })).ok;
        if (task!.item === "tshirt") return (await act({ action: "shirt", code: v })).ok;
        return say(false, "Scan a stock box (T-M-1, WB-1…): type the quantity below");
      case "bib":
        return scanBib(v);
      case "hero":
        return scanHero(v);
      case "check": {
        if (codeKind(v) === "manifest") {
          setManifest(v);
          return say(true, `Manifest ${v}: now scan the box label`);
        }
        if (!manifest) return say(false, "Scan the manifest first (MF-…), then the box label");
        const res = await act({ action: "check", manifest, box: v });
        if (!res.ok && /manifest/i.test(res.message ?? "")) setManifest(null);
        return res.ok;
      }
      case "packed":
        return say(false, task!.total.left > 0 ? "Tap New box or Drop boxes" : "Tap Drop boxes");
      default:
        return say(false, "Nothing to scan now");
    }
  }

  async function add() {
    const n = /^\d+$/.test(qty.trim()) ? Number(qty.trim()) : 0;
    const g = grams.trim() === "" ? null : Number(grams.trim());
    if (g !== null && !Number.isFinite(g)) return say(false, "Type the weight in grams");
    const res = await act({ action: "add", qty: n, grams: g });
    if (res.ok) {
      setQty("");
      setGrams("");
    }
  }

  async function addBib() {
    if (!bib.folder || !bib.first || !bib.last) return;
    const n = /^\d+$/.test(qty.trim()) ? Number(qty.trim()) : 0;
    const res = await act({ action: "bib", folder: bib.folder, first: bib.first, last: bib.last, count: n });
    if (res.ok) {
      setQty("");
      setBib({ ...NO_BIB, folder: bib.folder });
    }
  }

  async function reprint(kind: "order_box" | "manifest", code: string) {
    const at = await printer.ensure();
    if (!at) return say(false, "Pick a print station first");
    await act({ action: "reprint", kind, code, station: at });
  }

  /** What the scan field is waiting for, in a few words. */
  const scanLabel = showDrop
    ? zoneScanned
      ? `Scan each box or its manifest into ${zoneScanned}`
      : "Scan the label of a free zone"
    : taking
      ? "Scan the label of the box you add to"
    : step === "label"
      ? `Scan the label of box ${box?.no ?? ""}`
      : step === "choose"
        ? mode === "whole"
          ? "Scan the whole stock box"
          : mode === "count"
            ? "Scan the stock box you take from"
            : "Choose below, then scan the stock box"
        : step === "count"
          ? hasWhole
            ? "Nothing else goes in: close the box"
            : task.item === "tshirt"
            ? box?.source
              ? `Scan each shirt (another stock box label switches the box)`
              : "Scan the stock box you take from"
            : "Scan the stock box you take from"
          : step === "bib"
            ? !bib.folder
              ? "Scan the BIB file"
              : !bib.first || bib.count !== null
                ? "Scan the first BIB of the run"
                : "Scan the last BIB of the run"
            : step === "hero"
              ? !bib.folder
                ? "Scan the SUPERHERO file"
                : "Scan a SUPERHERO BIB for each child"
            : step === "check"
              ? manifest
                ? `Now scan the label of box ${box?.no ?? ""}`
                : "Scan the manifest that just printed"
              : "Scan";

  // The scan field: inside the step's card (docs/volunteer-now-card-design.md 3), or under the drop panel's zone.
  const scanField = <ScanInput big label={scanLabel} onScan={onScan} disabled={busy} />;
  const scanning = step !== "new-box" && step !== "packed" && step !== "done";

  // The step and its scan first; the due table, print station and sources below.
  return (
    <div className="flex flex-col gap-3">
      <ResultBanner banner={note} onDismiss={onDismissNote} />
      {(connError || loadError) && (
        <p>
          <StatusPill tone="expired">Connection problem: retrying</StatusPill>
        </p>
      )}

      {showDrop ? (
        <DropPanel
          task={task}
          zoneScanned={zoneScanned}
          busy={busy}
          onBack={task.total.left > 0 ? () => setDropping(false) : null}
          scan={scanField}
        />
      ) : (
        <section className="rounded-12 border-2 border-dark bg-white px-4 py-3.5">
          {taking ? (
            <TakePanel task={task} cancels={emptyBox ? box : null} busy={busy} onCancel={() => setTaking(false)} scan={scanField} />
          ) : (
          <>
          {step === "new-box" && firstLeft && (
            <>
              <p className="text-24 font-semibold text-ink">Add to box {firstLeft.no} first</p>
              <p className="mt-1 text-14 text-ink-secondary">
                Box {firstLeft.no} ({firstLeft.code}) is left open for the next item{firstLeft.contents ? ` (${firstLeft.contents})` : ""}.
                Get it and add your {CORP_ITEM_LABEL[task.item]}; a new box only once it is closed.
              </p>
              <Button variant="dark" className="mt-3 h-12! w-full text-16!" disabled={busy} onClick={() => setTaking(true)}>
                <Icon name="box" size={18} />
                Add to box {firstLeft.no} ({firstLeft.code})
              </Button>
              {toDrop.length > 0 && (
                <Button className="mt-2 h-11! w-full" disabled={busy} onClick={startDrop}>
                  Drop {toDrop.length === 1 ? "1 packed box" : `${toDrop.length} packed boxes`} first
                </Button>
              )}
            </>
          )}

          {step === "new-box" && !firstLeft && (
            <>
              <p className="text-24 font-semibold text-ink">
                {task.boxes.length === 0 ? "Start the first box" : "Start the next box"}
              </p>
              <p className="mt-1 text-14 text-ink-secondary">Its label prints at your print station.</p>
              <Button
                variant="dark"
                className="mt-3 h-12! w-full text-16!"
                disabled={busy || !canPrint}
                onClick={() => void withPrinter({ action: "box-new" })}
              >
                <Icon name="box" size={18} />
                {canPrint ? "New box" : "Pick a print station first"}
              </Button>
              {canTake && (
                <Button className="mt-2 h-11! w-full" disabled={busy} onClick={() => setTaking(true)}>
                  Add to a box of this order
                </Button>
              )}
              {toDrop.length > 0 && (
                <Button className="mt-2 h-11! w-full" disabled={busy} onClick={startDrop}>
                  Drop {toDrop.length === 1 ? "1 packed box" : `${toDrop.length} packed boxes`} first
                </Button>
              )}
            </>
          )}

          {step === "label" && box && (
            <>
              <p className="text-14 font-semibold text-ink-tertiary">Box {box.no}</p>
              <p className="font-mono text-24 font-bold text-ink">{box.code}</p>
              <p className="mt-2 text-14 text-ink-secondary">Stick the label that just printed on the box, then scan it.</p>
              {canTake && (
                <Button
                  variant={firstLeft ? "dark" : "outline"}
                  className="mt-2 h-11! w-full"
                  disabled={busy}
                  onClick={() => setTaking(true)}
                >
                  {firstLeft ? `Use box ${firstLeft.no} (${firstLeft.code}), left open, instead` : "Use a box of this order instead"}
                </Button>
              )}
            </>
          )}

          {step === "choose" && box && (
            <>
              <p className="text-14 font-semibold text-ink-tertiary">
                Box {box.no} · <span className="font-mono">{box.code}</span>
              </p>
              <p className="mt-1 text-24 font-semibold text-ink">What goes in?</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant={mode === "whole" ? "dark" : "outline"} className="h-14!" disabled={busy} onClick={() => setMode("whole")}>
                  Whole stock box
                </Button>
                <Button variant={mode === "count" ? "dark" : "outline"} className="h-14!" disabled={busy} onClick={() => setMode("count")}>
                  Count into this box
                </Button>
              </div>
              <p className="mt-2 text-14 text-ink-muted">
                {mode === "whole"
                  ? "The whole stock box goes in, sealed: nothing else fits after it."
                  : mode === "count"
                    ? "Scan the stock box, then count from it."
                    : "A whole box only when it holds no more than is left to pack."}
              </p>
              {canTake && (
                <Button
                  variant={firstLeft ? "dark" : "outline"}
                  className="mt-2 h-11! w-full"
                  disabled={busy}
                  onClick={() => setTaking(true)}
                >
                  {firstLeft ? `Use box ${firstLeft.no} (${firstLeft.code}), left open, instead` : "Use a box of this order instead"}
                </Button>
              )}
            </>
          )}

          {step === "count" && box && (
            <CountStep
              task={task}
              hasWhole={hasWhole}
              typing={typing}
              setTyping={setTyping}
              qty={qty}
              setQty={setQty}
              grams={grams}
              setGrams={setGrams}
              busy={busy}
              onAdd={() => void add()}
            />
          )}

          {step === "bib" && box && (
            <>
              <p className="text-14 font-semibold text-ink-tertiary">
                Box {box.no} · <span className="font-mono">{box.code}</span>
              </p>
              <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-16">
                <dt className="text-ink-tertiary">File</dt>
                <dd className="font-mono font-semibold text-ink">{bib.folder ?? "—"}</dd>
                <dt className="text-ink-tertiary">First</dt>
                <dd className="font-mono font-semibold text-ink">{bib.first ?? "—"}</dd>
                <dt className="text-ink-tertiary">Last</dt>
                <dd className="font-mono font-semibold text-ink">{bib.last ?? "—"}</dd>
              </dl>
              {bib.first && !bib.last && (
                <Button className="h-11! mt-2" disabled={busy} onClick={() => void checkRun(bib.first!, bib.first!)}>
                  Only this one BIB
                </Button>
              )}
              {bib.count !== null && (
                <form
                  className="mt-3 flex items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addBib();
                  }}
                >
                  <TextField
                    label="Count them and type the number"
                    inputMode="numeric"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-full"
                  />
                  <Button type="submit" variant="dark" className="h-10! shrink-0" disabled={busy || qty.trim() === ""}>
                    Add
                  </Button>
                </form>
              )}
            </>
          )}

          {step === "hero" && box && (
            <>
              <p className="text-14 font-semibold text-ink-tertiary">
                Box {box.no} · <span className="font-mono">{box.code}</span>
              </p>
              <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-16">
                <dt className="text-ink-tertiary">File</dt>
                <dd className="font-mono font-semibold text-ink">{bib.folder ?? "—"}</dd>
                <dt className="text-ink-tertiary">Packed</dt>
                <dd className="font-semibold text-ink">
                  {fmt(task.total.packed)} of {fmt(task.total.due)}
                </dd>
              </dl>
              <p className="mt-2 text-14 text-ink-secondary">
                Every SUPERHERO BIB has the same QR: take one from the file and scan it, once for each child.
              </p>
            </>
          )}

          {step === "check" && box && (
            <>
              <p className="text-14 font-semibold text-ink-tertiary">Box {box.no} closed</p>
              <p className="mt-1 text-24 font-semibold text-ink">Scan the manifest that just printed, then the box label</p>
              <p className="mt-2 text-14 text-ink-secondary">
                Manifest:{" "}
                <span className="font-mono font-semibold text-ink">{manifest ?? "not scanned yet"}</span>
                {box.manifest && !manifest && <span className="text-ink-tertiary"> (the newest is {box.manifest})</span>}
              </p>
            </>
          )}

          {step === "packed" && box && (
            <>
              <p className="flex items-center gap-1 text-14 font-semibold text-on-tint-green">
                <Icon name="check" size={16} />
                Box {box.no} packed
              </p>
              <p className="mt-1 text-24 font-semibold text-ink">
                {task.total.left > 0 ? `${itemNoun(task.item, task.total.left)} still to pack` : "Everything is packed"}
              </p>
              <div className="mt-3 grid gap-2">
                {task.total.left > 0 && !firstLeft && (
                  <Button variant="dark" className="h-12! text-16!" disabled={busy || !canPrint} onClick={() => void withPrinter({ action: "box-new" })}>
                    <Icon name="box" size={18} />
                    {canPrint ? "New box" : "Pick a print station first"}
                  </Button>
                )}
                {task.total.left > 0 && canTake && (
                  <Button variant={firstLeft ? "dark" : "outline"} className="h-12! text-16!" disabled={busy} onClick={() => setTaking(true)}>
                    {firstLeft ? `Add to box ${firstLeft.no} (${firstLeft.code}), left open` : "Add to a box of this order"}
                  </Button>
                )}
                <Button variant={task.total.left > 0 ? "outline" : "dark"} className="h-12! text-16!" disabled={busy} onClick={startDrop}>
                  Drop boxes
                </Button>
              </div>
            </>
          )}

          {step === "done" && mustTake && firstLeft && (
            <>
              <p className="text-24 font-semibold text-ink">Close box {firstLeft.no}</p>
              <p className="mt-1 text-14 text-ink-secondary">
                Box {firstLeft.no} ({firstLeft.code}) is left open and yours is the last item of this order: take it, close it and
                drop it.
              </p>
              <Button variant="dark" className="mt-3 h-12! w-full text-16!" disabled={busy} onClick={() => setTaking(true)}>
                Take box {firstLeft.no} ({firstLeft.code})
              </Button>
            </>
          )}
          {step === "done" && !mustTake && (
            <p className="text-16 font-semibold text-ink">Everything is packed and dropped.</p>
          )}

          {scanning && <div className="mt-3">{scanField}</div>}

          {/* Under the step: the box's contents, Undo last, Close, Reprint, Reopen. */}
          {box && box.lines.length > 0 && (step === "count" || step === "bib" || step === "hero" || step === "choose") && (
            <div className="mt-4 border-t border-line-secondary pt-3">
              <p className="text-14 font-medium uppercase tracking-wide text-ink-tertiary">In box {box.no}</p>
              <ul className="mt-1 text-14 text-ink">
                {box.lines.map((l) => (
                  <li key={l.id} className="flex justify-between gap-3 py-0.5">
                    <span>{lineText(l)}</span>
                    <span className="font-mono text-14 text-ink-tertiary">{l.how === "bib" || l.how === "file" ? l.folder : l.stock}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button className="h-11!" disabled={busy || !lastLine} onClick={() => void act({ action: "undo" })}>
                  <Icon name="undo" size={16} />
                  {lastLine ? `Undo ${lineText(lastLine)}` : "Nothing of yours to undo"}
                </Button>
                <Button
                  variant="dark"
                  className="h-11!"
                  disabled={busy || !canPrint}
                  onClick={() => void withPrinter({ action: "close" })}
                >
                  {canPrint ? "Close box" : "Pick a print station"}
                </Button>
              </div>
              {/* 0072: this item is all packed. Room left: leave the box for the next item; the last item closes it. */}
              {task.total.left === 0 && !hasWhole && !lastItem && (
                <>
                  <Button className="mt-2 h-11! w-full" disabled={busy} onClick={() => void act({ action: "leave" })}>
                    Leave open for the next item
                  </Button>
                  <p className="mt-1 text-14 text-ink-muted">
                    Room left in the box? Your {CORP_ITEM_LABEL[task.item]} is all packed: leave it open, the next picker adds to it,
                    and your task is done.
                  </p>
                </>
              )}
              {task.total.left === 0 && !hasWhole && lastItem && (
                <p className="mt-2 text-14 font-semibold text-ink">Yours is the last item of this order: close the box.</p>
              )}
            </div>
          )}
          {box && step !== "new-box" && step !== "done" && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button className="h-11!" disabled={busy || !canPrint} onClick={() => void reprint("order_box", box.code)}>
                <Icon name="print" size={14} />
                Reprint label
              </Button>
              {box.manifest && (step === "check" || step === "packed") && (
                <Button className="h-11!" disabled={busy || !canPrint} onClick={() => void reprint("manifest", box.manifest!)}>
                  <Icon name="print" size={14} />
                  Reprint manifest
                </Button>
              )}
              {(step === "check" || step === "packed") && (
                <Button className="h-11!" disabled={busy} onClick={() => void act({ action: "reopen", box: box.code })}>
                  Reopen box {box.no}
                </Button>
              )}
            </div>
          )}
          </>
          )}
        </section>
      )}

      {/* A green alert hides itself after 3 s. The slot keeps its height, so what is below doesn't jump up under
          the picker's thumb (seen in the 5 Dec check: a tap meant for Drop boxes hit Reprint manifest). */}
      {alert && (
        <div className="min-h-[4.75rem]">
          <ResultBanner banner={alert} />
        </div>
      )}

      {/* Header: company, order, item, and what is due, packed and left. */}
      <Card>
        <p className="flex flex-wrap items-center gap-2 text-14 font-medium text-ink-tertiary">
          <span className="uppercase tracking-wide">
            {task.orderCode} · {itemName}
          </span>
          {/* 0048 (choice N): a short's top-up went into this task. */}
          {task.topup && <StatusPill tone="info">Top-up</StatusPill>}
        </p>
        <p className="mt-0.5 break-words text-24 font-semibold text-ink">{task.company}</p>
        <table className="mt-3 w-full text-14">
          <thead>
            <tr className="text-left text-14 text-ink-tertiary">
              <th className="pb-1 font-medium">{task.item === "tshirt" ? "Size" : "Item"}</th>
              <th className="pb-1 text-right font-medium">Due</th>
              <th className="pb-1 text-right font-medium">Packed</th>
              <th className="pb-1 text-right font-medium">Left</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {task.due.map((d) => (
              <tr key={d.size ?? "-"} className="border-t border-line-secondary">
                <td className="py-1.5 font-semibold text-ink">{d.size ?? CORP_ITEM_NAME[task.item]}</td>
                <td className="py-1.5 text-right text-ink-secondary">{fmt(d.due)}</td>
                <td className="py-1.5 text-right text-ink">{fmt(d.packed)}</td>
                <td className={`py-1.5 text-right font-semibold ${d.left === 0 ? "text-on-tint-green" : "text-ink"}`}>{fmt(d.left)}</td>
              </tr>
            ))}
            {task.due.length > 1 && (
              <tr className="border-t border-line">
                <td className="py-1.5 font-semibold text-ink">Total</td>
                <td className="py-1.5 text-right text-ink-secondary">{fmt(task.total.due)}</td>
                <td className="py-1.5 text-right text-ink">{fmt(task.total.packed)}</td>
                <td className="py-1.5 text-right font-semibold text-ink">{fmt(task.total.left)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      {!printer.managed && <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />}

      {task.total.left > 0 && !showDrop && <Sources task={task} />}

      <p className="px-1 text-14 text-ink-muted">
        Can&apos;t finish? This task stays with you until it is done: ask a supervisor to release it.
      </p>
    </div>
  );
}

/** Counting into the box: T-shirt scans with a big running count, or a typed (and weighed) quantity. */
function CountStep({
  task,
  hasWhole,
  typing,
  setTyping,
  qty,
  setQty,
  grams,
  setGrams,
  busy,
  onAdd,
}: {
  task: CorpTaskView;
  hasWhole: boolean;
  typing: boolean;
  setTyping: (on: boolean) => void;
  qty: string;
  setQty: (v: string) => void;
  grams: string;
  setGrams: (v: string) => void;
  busy: boolean;
  onAdd: () => void;
}) {
  const box = task.open!;
  const src = box.source;
  if (hasWhole) {
    const whole = box.lines.find((l) => l.how === "whole")!;
    return (
      <>
        <p className="text-14 font-semibold text-ink-tertiary">
          Box {box.no} · <span className="font-mono">{box.code}</span>
        </p>
        <p className="mt-1 text-24 font-semibold text-ink">
          {whole.stock} went in whole ({lineText(whole)})
        </p>
        <p className="mt-1 text-14 text-ink-secondary">Nothing else goes in: close the box.</p>
      </>
    );
  }
  const row = src ? task.due.find((d) => (d.size ?? null) === (src.size ?? null)) : null;
  const showQty = task.item !== "tshirt" || typing;
  return (
    <>
      <p className="text-14 font-semibold text-ink-tertiary">
        Box {box.no} · <span className="font-mono">{box.code}</span>
      </p>
      {src ? (
        <p className="mt-1 text-16 text-ink">
          Taking from <span className="font-mono font-semibold">{src.code}</span>
          {src.size ? ` · size ${src.size}` : ""} · {fmt(src.qtyLeft)} left
        </p>
      ) : (
        <p className="mt-1 text-16 font-semibold text-[#B54708]">Scan the stock box you take from</p>
      )}
      {task.item === "tshirt" && src && row && (
        <p className="mt-2 text-center">
          <span className="block text-14 font-semibold text-ink-tertiary">Size {row.size}</span>
          {/* One exception to the type scale: read at arm's length while scanning shirts. */}
          <span className="block font-mono text-[56px] font-bold leading-[62px] tabular-nums text-ink">
            {fmt(row.packed)}
            <span className="text-24 text-ink-tertiary"> of {fmt(row.due)}</span>
          </span>
        </p>
      )}
      {task.item === "tshirt" && src && !typing && (
        <Button className="h-11! mt-2" disabled={busy} onClick={() => setTyping(true)}>
          Type a quantity
        </Button>
      )}
      {showQty && src && (
        <form
          className="mt-3 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onAdd();
          }}
        >
          <TextField label="How many" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-28" />
          {task.weigh && (
            <TextField
              label={`Weight (g) · 1 = ${task.weigh.unitG} g`}
              inputMode="decimal"
              value={grams}
              onChange={(e) => setGrams(e.target.value)}
              className="w-40"
            />
          )}
          <Button type="submit" variant="dark" className="h-10!" disabled={busy || qty.trim() === ""}>
            Add
          </Button>
        </form>
      )}
      {task.weigh && src && <p className="mt-1 text-14 text-ink-muted">Weigh them too: the scale checks your count.</p>}
    </>
  );
}

/** Where a box of the order is now, for the take list. */
function shareWhere(b: CorpShareBox, item: CorpTaskView["item"]): { tone: "info" | "pending" | "active" | "warning"; text: string } {
  if (b.status === "staged") return { tone: "active", text: `In ${b.zone ?? "the zone"}` };
  if (b.status === "open" && !b.withItem) return { tone: "warning", text: "Left open for the next item" };
  const who = b.withItem ? (b.withItem === item ? "you" : `the ${CORP_ITEM_LABEL[b.withItem]} picker`) : "a picker";
  if (b.status === "open") return { tone: "info", text: `Open with ${who}` };
  if (b.status === "closed") return { tone: "pending", text: `Closed by ${who}` };
  return { tone: "pending", text: `Packed by ${who}, not dropped` };
}

/**
 * 0072: add this task's item to a box of the same order instead of a new half-empty one. The picker takes the box
 * (from another picker, the packing table or the zone) and scans its label; it becomes this task's open box with what
 * is already in it. An empty box of this task is cancelled; the task the box came from finishes if that was all.
 */
function TakePanel({
  task,
  cancels,
  busy,
  onCancel,
  scan,
}: {
  task: CorpTaskView;
  /** This task's open box that is still empty: it is cancelled. */
  cancels: CorpTaskView["open"];
  busy: boolean;
  onCancel: () => void;
  scan: ReactNode;
}) {
  return (
    <>
      <p className="text-24 font-semibold text-ink">Add to a box of this order</p>
      <p className="mt-1 text-14 text-ink-secondary">
        Get the box and scan its label. Your {CORP_ITEM_LABEL[task.item]} goes in with what is already there; close it when it is
        full, or leave it open for the next item.
      </p>
      {cancels && (
        <p className="mt-1 text-14 font-semibold text-[#B54708]">
          Box {cancels.no} ({cancels.code}) is still empty: it is cancelled. Throw its label away.
        </p>
      )}
      <ul className="mt-2 divide-y divide-line-secondary">
        {task.shareable.map((b) => {
          const where = shareWhere(b, task.item);
          return (
            <li key={b.code} className="py-2">
              <p className="flex flex-wrap items-center justify-between gap-2 text-16">
                <span>
                  Box {b.no} · <span className="font-mono font-semibold">{b.code}</span>
                </span>
                <StatusPill tone={where.tone}>{where.text}</StatusPill>
              </p>
              <p className="text-14 text-ink-secondary">{b.contents || "Nothing in it yet"}</p>
            </li>
          );
        })}
      </ul>
      <div className="mt-3">{scan}</div>
      <Button className="mt-2 h-11! w-full" disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
    </>
  );
}

/**
 * 0073: take the packed boxes to any free zone, or one the order's boxes are in when there is room: scan the zone, then
 * each box, by its label or its manifest (0074); the list ticks them off. A full zone: scan another free one (no zone is
 * given out, none fills up).
 */
function DropPanel({
  task,
  zoneScanned,
  busy,
  onBack,
  scan,
}: {
  task: CorpTaskView;
  zoneScanned: string | null;
  busy: boolean;
  onBack: (() => void) | null;
  /** The scan field, under the zone. */
  scan: ReactNode;
}) {
  const shown = task.boxes.filter((b) => b.status === "ready" || b.status === "staged");
  const inZones = task.zones.join(", ");
  return (
    <>
      <section className="rounded-12 bg-tint-green px-4 py-3.5 text-center">
        {zoneScanned ? (
          <>
            <p className="text-14 font-semibold text-on-tint-green">Put the boxes in</p>
            <p className="my-1 break-all font-mono text-[56px] font-bold leading-[62px] text-on-tint-green">{zoneScanned}</p>
            <p className="text-14 text-ink-secondary">Scan each box as you put it down: its label or its manifest. Full? Scan another free zone.</p>
          </>
        ) : (
          <>
            <p className="my-1 text-32 font-semibold text-on-tint-green">Any free zone</p>
            <p className="text-14 text-ink-secondary">
              {inZones ? `This order is in ${inZones}: add to it if there's room. ` : ""}Scan the zone label, then each box (its label or manifest).
            </p>
          </>
        )}
      </section>
      {scan}
      <Card>
        <ul className="divide-y divide-line-secondary">
          {shown.map((b) => (
            <li key={b.code} className="flex items-center justify-between gap-3 py-2 text-16">
              <span>
                Box {b.no} · <span className="font-mono">{b.code}</span>
              </span>
              {b.status === "staged" ? (
                <StatusPill tone="active">In {b.zone ?? "zone"}</StatusPill>
              ) : (
                <StatusPill tone="pending">To drop</StatusPill>
              )}
            </li>
          ))}
        </ul>
        {onBack && (
          <Button className="mt-3 h-11! w-full" disabled={busy} onClick={onBack}>
            Back to packing
          </Button>
        )}
      </Card>
    </>
  );
}

/**
 * Where to take from: per size, the whole stock boxes, newest put away first (0050, choice H: last in, first out),
 * then the box to count the rest from: a box already open first, else the next newest unopened one. BIBs: each run.
 */
function Sources({ task }: { task: CorpTaskView }) {
  if (task.item === "bib") {
    const runs: CorpBibRun[] = task.sources.bib;
    if (runs.length === 0) return null;
    return (
      <Card title="BIBs still to pack">
        <ul className="divide-y divide-line-secondary text-14">
          {runs.map((r) => (
            <li key={`${r.folder}|${r.from}`} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
              <span className="font-mono text-16 font-semibold text-ink">{r.from === r.to ? r.from : `${r.from}–${r.to}`}</span>
              <span className="text-ink-secondary">
                {itemNoun("bib", r.count)} ·{" "}
                {r.folder === NO_FILE ? (
                  <span className="text-[#B54708]">not in a file yet: can&apos;t be packed until its file is filled</span>
                ) : r.box ? (
                  <>
                    {r.location ?? <span className="text-[#B54708]">box not put away</span>} → {r.box} → {r.folder}
                  </>
                ) : (
                  <>
                    {r.folder} · <span className="text-[#B54708]">not in a BIB box</span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  if (task.item === "superhero") {
    const files: CorpHeroFile[] = task.sources.files;
    if (task.total.left === 0) return null;
    return (
      <Card title="SUPERHERO files">
        {files.length === 0 ? (
          <p className="text-14 text-[#B54708]">No SUPERHERO file is filled yet: ask the inbound desk</p>
        ) : (
          <ul className="divide-y divide-line-secondary text-14">
            {files.map((f) => (
              <li key={f.code} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                <span>
                  <span className="text-16 font-semibold text-ink">{f.code}</span>{" "}
                  <span className="text-ink-tertiary">about {fmt(f.left)} left</span>
                </span>
                <span className="text-ink-secondary">
                  {f.box ? (
                    <>
                      {f.location ?? <span className="text-[#B54708]">box not put away</span>} → {f.box}
                    </>
                  ) : (
                    <span className="text-[#B54708]">not in a BIB box</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  }
  const groups: CorpSizeSources[] = task.sources.sizes.filter((s) => s.left > 0);
  if (groups.length === 0) return null;
  return (
    <Card title="Where to take from">
      <ul className="flex flex-col gap-3 text-14">
        {groups.map((g) => (
          <li key={g.size ?? "-"}>
            <p className="font-semibold text-ink">
              {g.size ? `Size ${g.size}` : CORP_ITEM_NAME[task.item]} · {fmt(g.left)} left
            </p>
            {g.whole.length === 0 && !g.part ? (
              <p className="text-[#B54708]">No stock box for this: ask the inbound desk</p>
            ) : (
              <ul className="mt-1 divide-y divide-line-secondary">
                {g.whole.map((s) => (
                  <li key={s.code} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                    <span>
                      <span className="font-mono font-semibold text-ink">{s.code}</span>{" "}
                      <span className="text-ink-tertiary">whole · {fmt(s.qtyLeft)}</span>
                    </span>
                    <span className="text-ink-secondary">{s.location}</span>
                  </li>
                ))}
                {g.part && (
                  <li className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                    <span>
                      <span className="font-mono font-semibold text-ink">{g.part.code}</span>{" "}
                      <span className="text-ink-tertiary">
                        count from · {g.part.open === false ? "open this box" : "open box"} · {fmt(g.part.qtyLeft)} in it
                      </span>
                    </span>
                    <span className="text-ink-secondary">{g.part.location}</span>
                  </li>
                )}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
