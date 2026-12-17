"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { Button, Card, FieldLabel, Icon, Popover, StatusPill, inputClass, type IconName } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  CORP_ITEM_NAME,
  corpStep,
  fmt,
  itemNoun,
  itemPlural,
  type CorpBibRun,
  type CorpHeroFile,
  type CorpLine,
  type CorpShareBox,
  type CorpSource,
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
 * 17 Dec (approved mockup): everything on one phone screen with no scrolling, what to do now at the top. A strip with
 * the order and how many are left (T-shirts: a chip per size) replaces the due table; one card holds the step, its scan
 * field and the box's contents; reprints, Reopen and "Can't finish?" are in its ⋯ menu; the next stock box to take
 * from is one row per size. Once the last packed box is dropped the screen goes back to packing by itself (or, the
 * task done, back to waiting for the next one): no Back to packing tap.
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
  // 17 Dec: only while a packed box waits to be dropped; the last one dropped, the step shows again by itself.
  const showDrop = toDrop.length > 0 && (dropping || (task.total.left === 0 && (step === "packed" || step === "done")));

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
    if (!res.ok) {
      if (/another order|isn't a zone/.test(res.message ?? "")) setZoneScanned(null);
      return false;
    }
    // The task done (task_done): onDone already took the picker back to waiting for the next task.
    if (res.result === "task_done") return true;
    // 17 Dec: every packed box is in a zone: back to packing by itself, no tap. 0072 (take_left): the last item, with
    // a box of the order left open: the step says to take it and close it.
    const allIn = res.result === "take_left" || (!!res.task && !res.task.boxes.some((b) => b.status === "ready"));
    if (allIn) {
      setDropping(false);
      setZoneScanned(null);
    }
    const said = alertFrom(true, res.message ?? "Dropped");
    const more = [
      codeKind(v) === "manifest" ? `Scanned by its manifest ${v}` : null,
      allIn && res.result !== "take_left" && res.task && res.task.total.left > 0 ? "All boxes dropped: back to packing" : null,
    ].filter(Boolean);
    if (!said.text && more.length > 0) setAlert({ ...said, text: more.join(". ") });
    return true;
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
        // 17 Dec: T-shirts too are one scan of the stock box, then the count typed (no scan per shirt).
        return say(
          false,
          task!.item === "tshirt"
            ? "Scan the stock box (T-M-1…), not a shirt: then type how many shirts"
            : "Scan a stock box (T-M-1, WB-1…): type the quantity below"
        );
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
            : "Choose above, then scan the stock box"
        : step === "count"
          ? task.item === "tshirt"
            ? box?.source
              ? "Another size in this box? Scan its stock box"
              : box?.lines.length
                ? "Scan the next size's stock box"
                : "Scan the stock box you take from"
            : box?.source
              ? "Another stock box? Scan it to switch"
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

  /**
   * 17 Dec: the camera is full screen and keeps reading from step to step; it closes when the step wants a tap (Whole or
   * Count) or a typed count, and the camera button opens it again. A new value closes it.
   */
  const handsKey =
    showDrop || taking || !box
      ? null
      : step === "choose" && !mode
        ? `choose:${box.code}`
        : step === "count" && box.source && !hasWhole
          ? `count:${box.code}:${box.source.code}`
          : step === "bib" && bib.count !== null
            ? `bib:${box.code}:${bib.first}-${bib.last}`
            : null;
  // On the camera, over what to scan: the order, the item and how many are left.
  const camInfo = (
    <>
      {task.orderCode} · {task.company} · {CORP_ITEM_LABEL[task.item]} · {showDrop ? "drop the boxes" : `${fmt(task.total.left)} left`}
      {task.sponsor && <span className="font-semibold text-[#FDB022]"> · {task.sponsor} shirts only</span>}
    </>
  );
  // The scan field sits inside the step's card, under what the step asks for; with the camera open, the answer is on it.
  const scanField = (
    <ScanInput big label={scanLabel} onScan={onScan} disabled={busy} answer={alert} cameraRun cameraInfo={camInfo} closeCameraOn={handsKey} />
  );

  // The ⋯ menu: what is needed now and then (reprints, reopen), so the card shows only the step.
  const boxMenu = box && step !== "new-box" && step !== "done" && !taking ? box : null;
  const closedMenu = boxMenu && (step === "check" || step === "packed") ? boxMenu : null;
  const moreItems: MoreItem[] = [
    ...(boxMenu
      ? [{ label: `Reprint label ${boxMenu.code}`, icon: "print", onClick: () => void reprint("order_box", boxMenu.code), disabled: busy || !canPrint } as const]
      : []),
    ...(closedMenu?.manifest
      ? [
          {
            label: `Reprint manifest ${closedMenu.manifest}`,
            icon: "print",
            onClick: () => void reprint("manifest", closedMenu.manifest!),
            disabled: busy || !canPrint,
          } as const,
        ]
      : []),
    ...(closedMenu
      ? [{ label: `Reopen box ${closedMenu.no}`, icon: "undo", onClick: () => void act({ action: "reopen", box: closedMenu.code }), disabled: busy } as const]
      : []),
  ];
  const more = <MoreMenu items={moreItems} />;
  const boxTag = box ? (
    <>
      Box {box.no} · <span className="font-mono">{box.code}</span>
    </>
  ) : null;
  /** 0072: take a box of the order instead of this new one; a box left open comes first. */
  const useInstead = canTake && (
    <Button variant={firstLeft ? "dark" : "outline"} className="h-11! w-full" disabled={busy} onClick={() => setTaking(true)}>
      {firstLeft ? `Use box ${firstLeft.no} (${firstLeft.code}), left open, instead` : "Use a box of this order instead"}
    </Button>
  );
  const dropFirst = toDrop.length > 0 && (
    <Button className="h-11! w-full" disabled={busy} onClick={startDrop}>
      Drop {toDrop.length === 1 ? "1 packed box" : `${toDrop.length} packed boxes`} first
    </Button>
  );
  /** The T-shirt size being counted: its chip is marked in the strip, and Where to take from leaves it out. */
  const activeSize = step === "count" && task.item === "tshirt" ? (box?.source?.size ?? null) : null;

  // The card: what the step says and asks (top), the scan field, then what follows it (bottom). The scan field keeps
  // its place in the card from step to step, so an open camera stays open from the box label to the manifest check.
  const inBox =
    box && box.lines.length > 0 && (step === "count" || step === "bib" || step === "hero" || step === "choose") ? (
      <InBox
        box={box}
        lastLine={lastLine}
        busy={busy}
        canPrint={canPrint}
        onUndo={() => void act({ action: "undo" })}
        onClose={() => void withPrinter({ action: "close" })}
        leave={
          task.total.left > 0 || hasWhole
            ? null
            : lastItem
              ? "last"
              : { onLeave: () => void act({ action: "leave" }), item: itemPlural(task.item) }
        }
      />
    ) : null;
  let top: ReactNode = null;
  let bottom: ReactNode = null;
  let scans = true;
  if (showDrop) {
    ({ top, bottom } = dropParts(task, zoneScanned, busy, task.total.left > 0 ? () => setDropping(false) : null));
  } else if (taking) {
    ({ top, bottom } = takeParts(task, emptyBox ? box : null, busy, () => setTaking(false), more));
  } else if (step === "new-box") {
    scans = false;
    top = firstLeft ? (
      <>
        <Head
          kicker={
            <>
              Box {firstLeft.no} · <span className="font-mono">{firstLeft.code}</span> · left open
            </>
          }
          title={`Add your ${itemPlural(task.item)} to box ${firstLeft.no}`}
          sub={firstLeft.contents ? `In it: ${firstLeft.contents}` : null}
          more={more}
        />
        <Button variant="dark" className="h-12! w-full text-16!" disabled={busy} onClick={() => setTaking(true)}>
          <Icon name="box" size={18} />
          Add to box {firstLeft.no} ({firstLeft.code})
        </Button>
        <p className="-mt-1 text-14 text-ink-muted">A new box only once box {firstLeft.no} is closed.</p>
        {dropFirst}
      </>
    ) : (
      <>
        <Head
          title={task.boxes.length === 0 ? "Start the first box" : "Start the next box"}
          sub={`Its label prints at ${station ?? "your printer"}.`}
          more={more}
        />
        <Button variant="dark" className="h-12! w-full text-16!" disabled={busy || !canPrint} onClick={() => void withPrinter({ action: "box-new" })}>
          <Icon name="box" size={18} />
          {canPrint ? "New box" : "Pick a print station first"}
        </Button>
        {canTake && (
          <Button className="h-11! w-full" disabled={busy} onClick={() => setTaking(true)}>
            Add to a box of this order
          </Button>
        )}
        {dropFirst}
      </>
    );
  } else if (step === "label" && box) {
    top = <Head kicker={boxTag} title="Stick the new label on the box" sub="Then scan it." more={more} />;
    bottom = useInstead;
  } else if (step === "choose" && box) {
    top = (
      <>
        <Head kicker={boxTag} title="What goes in?" more={more} />
        <div className="grid grid-cols-2 gap-2">
          <Button variant={mode === "whole" ? "dark" : "outline"} className="h-14!" disabled={busy} onClick={() => setMode("whole")}>
            Whole stock box
          </Button>
          <Button variant={mode === "count" ? "dark" : "outline"} className="h-14!" disabled={busy} onClick={() => setMode("count")}>
            Count into this box
          </Button>
        </div>
        <p className="-mt-1 text-14 text-ink-muted">
          {mode === "whole"
            ? "It goes in sealed: nothing else fits after it."
            : mode === "count"
              ? task.item === "tshirt"
                ? "Scan the stock box, type how many. Other sizes can go in after."
                : "Scan the stock box, then count from it."
              : task.item === "tshirt"
                ? "Count to put several sizes in this box. Whole: nothing else goes in."
                : "Whole only when it holds no more than is left."}
        </p>
      </>
    );
    bottom = (
      <>
        {useInstead}
        {inBox}
      </>
    );
  } else if (step === "count" && box) {
    const head = (h: { title?: ReactNode; sub?: ReactNode }) => <Head kicker={boxTag} {...h} more={more} />;
    top = (
      <CountTop
        task={task}
        hasWhole={hasWhole}
        qty={qty}
        setQty={setQty}
        grams={grams}
        setGrams={setGrams}
        busy={busy}
        onAdd={() => void add()}
        head={head}
      />
    );
    scans = !hasWhole;
    bottom = inBox;
  } else if (step === "bib" && box) {
    top = (
      <>
        <Head
          kicker={boxTag}
          title={
            bib.count !== null && bib.first && bib.last
              ? `Count BIBs ${bib.first === bib.last ? bib.first : `${bib.first}–${bib.last}`}`
              : "Pack a BIB run"
          }
          more={more}
        />
        <dl className="grid grid-cols-3 gap-2 rounded-8 bg-surface-tertiary px-3 py-2 text-center">
          {(
            [
              ["File", bib.folder],
              ["First", bib.first],
              ["Last", bib.last],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="text-12 text-ink-tertiary">{k}</dt>
              <dd className="font-mono text-16 font-semibold text-ink">{v ?? "—"}</dd>
            </div>
          ))}
        </dl>
        {bib.first && !bib.last && (
          <Button className="h-11! w-full" disabled={busy} onClick={() => void checkRun(bib.first!, bib.first!)}>
            Only this one BIB
          </Button>
        )}
        {bib.count !== null && <QtyForm label="How many did you count?" qty={qty} setQty={setQty} busy={busy} onAdd={() => void addBib()} />}
      </>
    );
    bottom = inBox;
  } else if (step === "hero" && box) {
    top = (
      <Head
        kicker={boxTag}
        title={bib.folder ? "One scan per child" : "Take a SUPERHERO file"}
        sub={
          bib.folder ? (
            <>
              File <span className="font-mono font-semibold text-ink">{bib.folder}</span> · every SUPERHERO BIB has the same QR
            </>
          ) : null
        }
        more={more}
      />
    );
    bottom = inBox;
  } else if (step === "check" && box) {
    top = (
      <>
        <Head kicker={<>{boxTag} · closed</>} title={`Check box ${box.no}`} more={more} />
        <ol className="flex flex-col gap-2">
          <CheckRow
            n={1}
            done={manifest !== null}
            active={manifest === null}
            label="Manifest"
            code={manifest ?? box.manifest}
            state={manifest ? "Scanned" : "Scan now"}
          />
          <CheckRow n={2} done={false} active={manifest !== null} label="Box label" code={box.code} state={manifest ? "Scan now" : "Next"} />
        </ol>
      </>
    );
  } else if (step === "packed" && box) {
    scans = false;
    top = (
      <>
        <Head
          kicker={
            <span className="flex items-center gap-1 text-on-tint-green">
              <Icon name="check" size={16} />
              Box {box.no} packed
            </span>
          }
          title={task.total.left > 0 ? `${itemNoun(task.item, task.total.left)} still to pack` : "Everything is packed"}
          more={more}
        />
        <div className="grid gap-2">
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
    );
  } else {
    scans = false;
    top =
      mustTake && firstLeft ? (
        <>
          <Head
            title={`Close box ${firstLeft.no}`}
            sub={`Box ${firstLeft.no} (${firstLeft.code}) is left open and yours is the last item: take it, close it, drop it.`}
            more={more}
          />
          <Button variant="dark" className="h-12! w-full text-16!" disabled={busy} onClick={() => setTaking(true)}>
            Take box {firstLeft.no} ({firstLeft.code})
          </Button>
        </>
      ) : (
        <Head title="Everything is packed and dropped" more={more} />
      );
  }

  // 17 Dec (approved mockup): one screen, no scrolling. The task strip, then the step's card with its actions and the
  // scan field, the scan's answer (on the camera while it is open), and the next stock box to take from.
  return (
    <div className="flex flex-col gap-3 first:-mt-4">
      <TaskStrip task={task} station={station} dropping={showDrop} activeSize={activeSize} />
      <ResultBanner banner={note} onDismiss={onDismissNote} />
      {(connError || loadError) && (
        <p>
          <StatusPill tone="expired">Connection problem: retrying</StatusPill>
        </p>
      )}

      <section aria-label="Now" className="flex flex-col gap-3 rounded-12 border-2 border-dark bg-white px-3.5 pb-3.5 pt-3">
        {top}
        {scans && scanField}
        {bottom}
      </section>

      {/* A green alert hides itself after 3 s. No slot is kept for it any more (it was, so a button below didn't jump
          up under the picker's thumb, 5 Dec): every button is in the card above it now. The camera shows it too. */}
      {alert && <ResultBanner banner={alert} />}

      {task.total.left > 0 && !showDrop && !taking && <Sources task={task} except={activeSize} />}

      {!printer.managed && <PrintPicker eventId={eventId} jobs={print.jobs} now={print.now} />}
    </div>
  );
}

/**
 * The strip under the app's header: order, item, the printer, the company, how many are left and a progress bar.
 * T-shirts: one chip per size, ticked when it is all packed, the size being counted outlined. Replaces the due table.
 */
function TaskStrip({
  task,
  station,
  dropping,
  activeSize,
}: {
  task: CorpTaskView;
  station: string | null;
  dropping: boolean;
  activeSize: string | null;
}) {
  const { due, packed, left } = task.total;
  const pct = due > 0 ? Math.min(100, Math.round((packed / due) * 100)) : 0;
  const chips = task.item === "tshirt" && task.due.length > 1;
  return (
    <section aria-label="Task" className="-mx-3 border-b border-line-secondary bg-white px-3 pb-3 pt-2.5">
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-x-2 text-12 font-medium text-ink-tertiary">
            <span className="min-w-0 truncate uppercase tracking-wide">
              {task.orderCode} · {CORP_ITEM_LABEL[task.item]}
              {station ? ` · prints at ${station}` : ""}
            </span>
            {/* 0075: the order takes shirts printed with its sponsor only. */}
            {task.sponsor && (
              <span className="shrink-0">
                <StatusPill tone="warning">{task.sponsor} shirts only</StatusPill>
              </span>
            )}
            {/* 0048 (choice N): a short's top-up went into this task. */}
            {task.topup && (
              <span className="shrink-0">
                <StatusPill tone="info">Top-up</StatusPill>
              </span>
            )}
          </p>
          <p className="truncate text-20 font-semibold text-ink">{task.company}</p>
        </div>
        <div className="shrink-0 text-right">
          {left === 0 ? (
            <>
              <p className="flex items-center justify-end gap-1 text-16 font-semibold text-on-tint-green">
                <Icon name="check" size={16} />
                All packed
              </p>
              <p className="text-12 tabular-nums text-ink-tertiary">
                {fmt(packed)} of {fmt(due)}
                {dropping ? " · drop the boxes" : ""}
              </p>
            </>
          ) : (
            <>
              <p className="text-[28px] font-bold leading-[30px] tabular-nums text-ink">
                {fmt(left)} <span className="text-14 font-medium text-ink-tertiary">left</span>
              </p>
              <p className="text-12 tabular-nums text-ink-tertiary">
                {fmt(packed)} of {fmt(due)} packed
              </p>
            </>
          )}
        </div>
      </div>
      <div
        role="progressbar"
        aria-label="Packed"
        aria-valuemin={0}
        aria-valuemax={due}
        aria-valuenow={packed}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-tertiary"
      >
        <div className="h-full rounded-full bg-[#079455]" style={{ width: `${pct}%` }} />
      </div>
      {chips && (
        <ul aria-label="Sizes" className="mt-2.5 flex gap-1.5 overflow-x-auto">
          {task.due.map((d) => {
            const done = d.left === 0;
            const on = !done && d.size === activeSize;
            return (
              <li
                key={d.size ?? "-"}
                aria-current={on ? "true" : undefined}
                className={`flex h-[30px] min-w-12 flex-1 shrink-0 items-center justify-center gap-1 rounded-6 px-2 text-14 font-semibold ${
                  done
                    ? "bg-tint-green text-on-tint-green"
                    : on
                      ? "border-2 border-dark bg-white text-ink"
                      : "bg-surface-tertiary text-ink"
                }`}
              >
                {d.size}
                {done ? (
                  <>
                    <Icon name="check" size={14} />
                    <span className="sr-only">all packed</span>
                  </>
                ) : (
                  <span className="font-normal tabular-nums">
                    {fmt(d.left)}
                    <span className="sr-only"> left</span>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The top of the step's card: box and code, what to do in a few words, one line more; the ⋯ menu at the right. */
function Head({ kicker, title, sub, more }: { kicker?: ReactNode; title?: ReactNode; sub?: ReactNode; more: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        {kicker && <p className="text-14 font-semibold text-ink-tertiary">{kicker}</p>}
        {title && <h2 className="break-words text-24 font-semibold text-ink">{title}</h2>}
        {sub && <p className="text-14 text-ink-secondary">{sub}</p>}
      </div>
      {more}
    </div>
  );
}

type MoreItem = { label: string; icon: IconName; onClick: () => void; disabled?: boolean };

/** ⋯ on the step's card: reprints, Reopen, and how to give the task back (a supervisor releases it). */
function MoreMenu({ items }: { items: MoreItem[] }) {
  return (
    <Popover
      align="right"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label="More: reprint, reopen, help"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-8 border ${
            open ? "border-dark bg-surface-tertiary" : "border-line bg-white"
          } text-ink hover:bg-surface-tertiary`}
        >
          <Icon name="dots" size={20} />
        </button>
      )}
    >
      {(close) => (
        <div className="w-[min(280px,calc(100vw-24px))]">
          {items.length > 0 && (
            <div role="menu" className="flex flex-col p-1.5">
              {items.map((it) => (
                <button
                  key={it.label}
                  type="button"
                  role="menuitem"
                  disabled={it.disabled}
                  onClick={() => {
                    close();
                    it.onClick();
                  }}
                  className="flex min-h-11 w-full items-center gap-3 rounded-4 px-3 text-left text-16 text-ink hover:bg-surface-tertiary disabled:cursor-not-allowed disabled:text-ink-disabled"
                >
                  <Icon name={it.icon} size={16} className="shrink-0 text-ink-tertiary" />
                  <span className="min-w-0 flex-1">{it.label}</span>
                </button>
              ))}
            </div>
          )}
          <p className={`px-4 py-3 text-14 text-ink-tertiary ${items.length > 0 ? "border-t border-line-secondary" : ""}`}>
            Can&apos;t finish? Ask a supervisor to release this task.
          </p>
        </div>
      )}
    </Popover>
  );
}

/** One of the two scans that check a closed box: ticked once done, outlined when it is the one to scan now. */
function CheckRow({
  n,
  done,
  active,
  label,
  code,
  state,
}: {
  n: number;
  done: boolean;
  active: boolean;
  label: string;
  code: string | null;
  state: string;
}) {
  return (
    <li
      className={`flex min-h-11 items-center gap-3 rounded-8 px-3 py-2 ${
        done ? "bg-tint-green text-on-tint-green" : active ? "border-2 border-dark bg-white text-ink" : "border border-line-secondary text-ink-tertiary"
      }`}
    >
      {done ? (
        <Icon name="checkCircle" size={22} className="shrink-0 text-[#079455]" />
      ) : (
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-14 font-semibold ${
            active ? "bg-dark text-white" : "bg-surface-tertiary text-ink-tertiary"
          }`}
        >
          {n}
        </span>
      )}
      <span className="min-w-0 flex-1 text-16 font-semibold">
        {label} {code && <span className="font-mono">{code}</span>}
      </span>
      <span className="shrink-0 text-14">{state}</span>
    </li>
  );
}

/** A typed quantity: a 44 px number field and Add. */
function QtyForm({
  label,
  qty,
  setQty,
  busy,
  onAdd,
  extra,
}: {
  label: string;
  qty: string;
  setQty: (v: string) => void;
  busy: boolean;
  onAdd: () => void;
  /** The weight field, for an item weighed on the scale. */
  extra?: ReactNode;
}) {
  const id = useId();
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd();
      }}
    >
      <div className="w-32">
        <FieldLabel label={label} htmlFor={id} />
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          className={`${inputClass} h-11! font-mono text-18!`}
        />
      </div>
      {extra}
      <Button type="submit" variant="dark" className="h-11! w-24" disabled={busy || qty.trim() === ""}>
        Add
      </Button>
    </form>
  );
}

/** The weight field, for an item weighed on the scale. */
function WeighField({ unitG, grams, setGrams }: { unitG: number; grams: string; setGrams: (v: string) => void }) {
  const id = useId();
  return (
    <div className="w-40">
      <FieldLabel label={`Weight (g) · 1 = ${unitG} g`} htmlFor={id} />
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={grams}
        onChange={(e) => setGrams(e.target.value)}
        className={`${inputClass} h-11! font-mono text-18!`}
      />
    </div>
  );
}

/**
 * Counting into the box, above the scan field: T-shirt scans with a big running count, or a typed (and weighed)
 * quantity. A whole stock box in it: nothing to scan (the card shows no scan field), only Close.
 */
function CountTop({
  task,
  hasWhole,
  qty,
  setQty,
  grams,
  setGrams,
  busy,
  onAdd,
  head,
}: {
  task: CorpTaskView;
  hasWhole: boolean;
  qty: string;
  setQty: (v: string) => void;
  grams: string;
  setGrams: (v: string) => void;
  busy: boolean;
  onAdd: () => void;
  /** The card's head, with the box and the ⋯ menu. */
  head: (h: { title?: ReactNode; sub?: ReactNode }) => ReactNode;
}) {
  const box = task.open!;
  const src = box.source;
  if (hasWhole) {
    const whole = box.lines.find((l) => l.how === "whole")!;
    return head({ title: `${whole.stock} went in whole`, sub: `${lineText(whole)}. Nothing else goes in: close the box.` });
  }
  if (!src) {
    // 17 Dec: a T-shirt box takes several sizes, one stock box after another.
    if (task.item === "tshirt" && box.lines.length > 0)
      return task.total.left > 0
        ? head({ title: "Next size: scan its stock box", sub: "It goes in this box too. Or close the box." })
        : head({ title: "Every size is in", sub: "Close the box." });
    return head({ title: "Scan a stock box", sub: "The one you take from: T-M-1, WB-1…" });
  }
  const weigh = task.weigh && <WeighField unitG={task.weigh.unitG} grams={grams} setGrams={setGrams} />;
  if (task.item === "tshirt") {
    const row = task.due.find((d) => (d.size ?? null) === (src.size ?? null));
    // 17 Dec: one scan of the stock box, then the count typed; the scan field asks for the next size's stock box.
    return (
      <>
        {head({
          sub: (
            <>
              From <span className="font-mono font-semibold text-ink">{src.code}</span> · {fmt(src.qtyLeft)} left in it
              {/* 0075: a box not mapped to a sponsor yet: the picker reads the print. */}
              {task.sponsor && !src.sponsor && <> · {amber(`check it says ${task.sponsor}`)}</>}
            </>
          ),
        })}
        {row && (
          <p className="-mt-2 flex items-baseline justify-center gap-2.5" aria-label={`Size ${row.size}: ${row.packed} of ${row.due}`}>
            <span className="text-24 font-semibold text-ink-tertiary">{row.size}</span>
            {/* One exception to the type scale: read at arm's length while counting shirts. */}
            <span className="font-mono text-[56px] font-bold leading-[60px] tabular-nums text-ink">
              {fmt(row.packed)}
              <span className="text-24 text-ink-tertiary"> of {fmt(row.due)}</span>
            </span>
          </p>
        )}
        {row && row.left === 0 ? (
          <p className="text-center text-16 font-semibold text-on-tint-green">Size {row.size} is all packed</p>
        ) : (
          <QtyForm label={`How many ${src.size ?? ""}`.trim()} qty={qty} setQty={setQty} busy={busy} onAdd={onAdd} extra={weigh} />
        )}
      </>
    );
  }
  const where = task.sources.sizes.flatMap((g) => [...g.whole, g.part]).find((s) => s?.code === src.code)?.location;
  return (
    <>
      {head({
        title: (
          <>
            Count from <span className="font-mono">{src.code}</span>
          </>
        ),
        sub: `${itemNoun(task.item, src.qtyLeft)} in it${where ? ` · on ${where}` : ""}${task.weigh ? " · weigh them too" : ""}`,
      })}
      <QtyForm label="How many" qty={qty} setQty={setQty} busy={busy} onAdd={onAdd} extra={weigh} />
    </>
  );
}

/** "6 × T-shirt XS, 8 × T-shirt S, BIB 1201–1250": the box's lines added up by item and size, BIB runs as they are. */
function boxSummary(lines: CorpLine[]): string {
  const parts = new Map<string, { text: string } | { item: CorpLine["item"]; size: string | null; qty: number }>();
  for (const l of lines) {
    if (l.how === "bib") {
      parts.set(`bib|${l.id}`, { text: lineText(l) });
      continue;
    }
    const key = `${l.item}|${l.size ?? ""}`;
    const had = parts.get(key);
    if (had && "qty" in had) had.qty += l.qty;
    else parts.set(key, { item: l.item, size: l.size, qty: l.qty });
  }
  const all = [...parts.values()];
  // One item in sizes (a T-shirt box): "T-shirts: 6 XS, 8 S, 12 M", short enough for one line.
  const first = all[0];
  if (all.length > 1 && "qty" in first && all.every((p) => "qty" in p && p.size !== null && p.item === first.item)) {
    return `${itemPlural(first.item)}: ${all.map((p) => ("qty" in p ? `${fmt(p.qty)} ${p.size}` : "")).join(", ")}`;
  }
  return all.map((p) => ("text" in p ? p.text : `${fmt(p.qty)} × ${CORP_ITEM_NAME[p.item]}${p.size ? ` ${p.size}` : ""}`)).join(", ");
}

/** What is in the box in one line, Undo the task's last line, Close; Leave open when the item is all packed. */
function InBox({
  box,
  lastLine,
  busy,
  canPrint,
  onUndo,
  onClose,
  leave,
}: {
  box: NonNullable<CorpTaskView["open"]>;
  lastLine: CorpLine | null;
  busy: boolean;
  canPrint: boolean;
  onUndo: () => void;
  onClose: () => void;
  /** 0072: the item is all packed. "last" = the order's last item, the box closes; else it can be left for the next. */
  leave: null | "last" | { onLeave: () => void; item: string };
}) {
  return (
    <div className="border-t border-line-secondary pt-2.5">
      <p className="flex items-baseline justify-between gap-3">
        <span className="shrink-0 text-12 font-medium uppercase tracking-wide text-ink-tertiary">In box {box.no}</span>
        <span className="line-clamp-2 min-w-0 text-right text-14 text-ink">{boxSummary(box.lines)}</span>
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button className="h-11! min-w-0" disabled={busy || !lastLine} onClick={onUndo}>
          <Icon name="undo" size={16} className="shrink-0" />
          <span className="truncate">{lastLine ? `Undo ${lineText(lastLine)}` : "Nothing to undo"}</span>
        </Button>
        <Button variant="dark" className="h-11!" disabled={busy || !canPrint} onClick={onClose}>
          {canPrint ? "Close box" : "Pick a print station"}
        </Button>
      </div>
      {leave === "last" && <p className="mt-2 text-14 font-semibold text-ink">Yours is the last item of this order: close the box.</p>}
      {leave && leave !== "last" && (
        <>
          <Button className="mt-2 h-11! w-full" disabled={busy} onClick={leave.onLeave}>
            Leave open for the next item
          </Button>
          <p className="mt-1 text-14 text-ink-muted">Room left? Your {leave.item} are all packed: the next picker adds to it.</p>
        </>
      )}
    </div>
  );
}

/** Where a box of the order is now, for the take list. */
function shareWhere(b: CorpShareBox, item: CorpTaskView["item"]): { tone: "info" | "pending" | "active" | "warning"; text: string } {
  if (b.status === "staged") return { tone: "active", text: `In ${b.zone ?? "the zone"}` };
  if (b.status === "open" && !b.withItem) return { tone: "warning", text: "Left open" };
  const who = b.withItem ? (b.withItem === item ? "you" : `the ${CORP_ITEM_LABEL[b.withItem]} picker`) : "a picker";
  if (b.status === "open") return { tone: "info", text: `Open with ${who}` };
  if (b.status === "closed") return { tone: "pending", text: `Closed by ${who}` };
  return { tone: "pending", text: `Packed by ${who}` };
}

/**
 * 0072: add this task's item to a box of the same order instead of a new half-empty one. The picker takes the box
 * (from another picker, the packing table or the zone) and scans its label; it becomes this task's open box with what
 * is already in it. An empty box of this task is cancelled; the task the box came from finishes if that was all.
 */
function takeParts(
  task: CorpTaskView,
  /** This task's open box that is still empty: it is cancelled. */
  cancels: CorpTaskView["open"],
  busy: boolean,
  onCancel: () => void,
  more: ReactNode
): { top: ReactNode; bottom: ReactNode } {
  const SHOWN = 4;
  const shown = task.shareable.slice(0, SHOWN);
  return {
    top: (
      <>
        <Head
          title="Add to a box of this order"
          sub={`Get the box and scan its label: your ${itemPlural(task.item)} go in with what is there.`}
          more={more}
        />
        {cancels && (
          <p className="text-14 font-semibold text-[#B54708]">
            Box {cancels.no} ({cancels.code}) is still empty: it is cancelled. Throw its label away.
          </p>
        )}
        <ul className="divide-y divide-line-secondary">
          {shown.map((b) => {
            const where = shareWhere(b, task.item);
            return (
              <li key={b.code} className="py-1.5">
                <p className="flex items-center justify-between gap-2 text-16">
                  <span>
                    Box {b.no} · <span className="font-mono font-semibold">{b.code}</span>
                  </span>
                  <StatusPill tone={where.tone}>{where.text}</StatusPill>
                </p>
                <p className="truncate text-14 text-ink-secondary">{b.contents || "Nothing in it yet"}</p>
              </li>
            );
          })}
        </ul>
        {task.shareable.length > SHOWN && <p className="-mt-2 text-14 text-ink-muted">and {task.shareable.length - SHOWN} more boxes</p>}
      </>
    ),
    bottom: (
      <Button className="h-11! w-full" disabled={busy} onClick={onCancel}>
        Cancel
      </Button>
    ),
  };
}

/**
 * 0073: take the packed boxes to any free zone, or one the order's boxes are in when there is room: scan the zone, then
 * each box, by its label or its manifest (0074); the list ticks them off. A full zone: scan another free one (no zone is
 * given out, none fills up). 17 Dec: the last packed box dropped, the screen goes back to packing by itself; the
 * button below only leaves the drop for later.
 */
function dropParts(
  task: CorpTaskView,
  zoneScanned: string | null,
  busy: boolean,
  onLater: (() => void) | null
): { top: ReactNode; bottom: ReactNode } {
  const shown = task.boxes.filter((b) => b.status === "ready" || b.status === "staged");
  const inZones = task.zones.join(", ");
  return {
    top: (
      <div className="rounded-8 bg-tint-green px-3 py-3 text-center">
        {zoneScanned ? (
          <>
            <p className="text-14 font-semibold text-on-tint-green">Put the boxes in</p>
            <p className="break-all font-mono text-[56px] font-bold leading-[60px] text-on-tint-green">{zoneScanned}</p>
            <p className="text-14 text-ink-secondary">Full? Scan another free zone.</p>
          </>
        ) : (
          <>
            <p className="text-32 font-semibold text-on-tint-green">Any free zone</p>
            <p className="text-14 text-ink-secondary">
              {inZones ? `This order is in ${inZones}: add to it if there's room.` : "Scan its label, then each box."}
            </p>
          </>
        )}
      </div>
    ),
    bottom: (
      <>
        <ul className="divide-y divide-line-secondary">
          {shown.map((b) => (
            <li key={b.code} className="flex items-center justify-between gap-3 py-1.5 text-16">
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
        {onLater && (
          <Button className="h-11! w-full" disabled={busy} onClick={onLater}>
            Keep packing, drop later
          </Button>
        )}
      </>
    ),
  };
}

/** "WHERE TO TAKE FROM · 60 LEFT": a compact card, one row for each thing to take next. */
function SourceCard({ title, rows, more }: { title: string; rows: ReactNode[]; more: number }) {
  return (
    <section aria-label="Where to take from" className="rounded-12 border border-line-secondary bg-white px-3 py-2.5">
      <p className="text-12 font-medium uppercase tracking-wide text-ink-tertiary">{title}</p>
      <ul className="mt-1 flex flex-col gap-1 text-14">{rows}</ul>
      {more > 0 && <p className="mt-1 text-14 text-ink-muted">and {more} more</p>}
    </section>
  );
}

/** A row: what to take on the left, where it is on the right. */
function SourceRow({ what, where }: { what: ReactNode; where: ReactNode }) {
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span className="min-w-0">{what}</span>
      <span className="shrink-0 text-right text-ink-secondary">{where}</span>
    </li>
  );
}

const amber = (text: string) => <span className="text-[#B54708]">{text}</span>;

/**
 * Where to take from, the next thing per size: a whole stock box, newest put away first (0050, choice H: last in,
 * first out), else the box to count from (one already open first). BIBs: the next runs; SUPERHERO: the files. The size
 * being counted is left out (its stock box is on the card).
 */
function Sources({ task, except }: { task: CorpTaskView; except: string | null }) {
  const MAX = 3;
  if (task.item === "bib") {
    const runs: CorpBibRun[] = task.sources.bib;
    if (runs.length === 0) return null;
    return (
      <SourceCard
        title={`BIBs to pack · ${fmt(task.total.left)} left`}
        more={runs.length - MAX}
        rows={runs.slice(0, MAX).map((r) => (
          <SourceRow
            key={`${r.folder}|${r.from}`}
            what={
              <>
                <span className="font-mono font-semibold text-ink">{r.from === r.to ? r.from : `${r.from}–${r.to}`}</span>{" "}
                <span className="text-ink-tertiary">{itemNoun("bib", r.count)}</span>
              </>
            }
            where={
              r.folder === NO_FILE ? (
                amber("not in a file yet")
              ) : r.box ? (
                <>
                  {r.location ?? amber("box not put away")} → {r.box} → {r.folder}
                </>
              ) : (
                <>
                  {r.folder} · {amber("not in a BIB box")}
                </>
              )
            }
          />
        ))}
      />
    );
  }
  if (task.item === "superhero") {
    const files: CorpHeroFile[] = task.sources.files;
    return (
      <SourceCard
        title={`SUPERHERO files · ${fmt(task.total.left)} left`}
        more={files.length - MAX}
        rows={
          files.length === 0
            ? [<SourceRow key="none" what={amber("No SUPERHERO file is filled yet")} where="ask the inbound desk" />]
            : files.slice(0, MAX).map((f) => (
                <SourceRow
                  key={f.code}
                  what={
                    <>
                      <span className="font-mono font-semibold text-ink">{f.code}</span>{" "}
                      <span className="text-ink-tertiary">about {fmt(f.left)} left</span>
                    </>
                  }
                  where={f.box ? <>{f.location ?? amber("box not put away")} → {f.box}</> : amber("not in a BIB box")}
                />
              ))
        }
      />
    );
  }
  const groups: CorpSizeSources[] = task.sources.sizes.filter((s) => s.left > 0 && !(except !== null && s.size === except));
  if (groups.length === 0) return null;
  const sized = task.item === "tshirt";
  // 0075: a sponsor's order may take a box not mapped yet: the picker reads the print first.
  const unmapped = (s: CorpSource) => (task.sponsor && !s.sponsor ? <> · {amber("check the print")}</> : null);
  return (
    <SourceCard
      title={`Where to take from · ${fmt(task.total.left)} left`}
      more={groups.length - MAX}
      rows={groups.slice(0, MAX).map((g) => {
        const size = sized && g.size ? <span className="font-semibold text-ink">{g.size} · </span> : null;
        const whole = g.whole[0];
        if (whole) {
          return (
            <SourceRow
              key={g.size ?? "-"}
              what={
                <>
                  {size}
                  <span className="font-mono font-semibold text-ink">{whole.code}</span>{" "}
                  <span className="text-ink-tertiary">
                    whole · {fmt(whole.qtyLeft)}
                    {g.whole.length > 1 ? ` · +${g.whole.length - 1} whole` : ""}
                  </span>
                  {unmapped(whole)}
                </>
              }
              where={whole.location}
            />
          );
        }
        if (g.part) {
          return (
            <SourceRow
              key={g.size ?? "-"}
              what={
                <>
                  {size}
                  <span className="font-mono font-semibold text-ink">{g.part.code}</span>{" "}
                  <span className="text-ink-tertiary">
                    {g.part.open === false ? "open this box" : "open box"} · {fmt(g.part.qtyLeft)} in it
                  </span>
                  {unmapped(g.part)}
                </>
              }
              where={g.part.location}
            />
          );
        }
        return <SourceRow key={g.size ?? "-"} what={<>{size}{amber("No stock box")}</>} where="ask the inbound desk" />;
      })}
    />
  );
}
