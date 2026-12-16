"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Button, Card, EmptyState, Icon, StatusPill, TextField } from "@/components/ds";
import type { PrintJobInfo } from "@/lib/inventory";
import { PRINT_KIND_NAME, STATION_NAME, type LabelData } from "@/lib/inventory-shared";
import WideLabel, { LABEL_PAGE_CSS } from "../../labels/WideLabel";
import { clock, postInventory, usePrintName } from "../inventory-client";
import { usePoll } from "../expo-client";

/** At most this many labels back to back in one poll; the next poll carries on. */
const BURST = 20;

const CHROME_TARGET =
  '"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir=C:\\tgcg-print --app=https://www.tgcg.run/v';

/**
 * Chrome's print() waits while its print dialog is open; with --kiosk-printing it returns at once. A label whose
 * print() took longer than this probably went through the dialog (15 Dec). A busy printer can hold one silent label
 * that long too (16 Dec: 60 in a row), so the station says so only after DIALOG_RUN slow labels in a row.
 */
const DIALOG_MS = 4000;
const DIALOG_RUN = 2;

/**
 * TGCG-Print.bat (15 Dec): starts Chrome for silent printing, wherever Chrome is installed, on this site's /v. Its
 * own profile folder makes the flag work even with another Chrome open. Windows line ends.
 */
function launcherBat(origin: string): string {
  return [
    "@echo off",
    "rem TGCG print station: Chrome prints every label straight to the default printer, with no dialog.",
    'set "CH=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not exist "%CH%" set "CH=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not exist "%CH%" set "CH=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
    `start "" "%CH%" --kiosk-printing --user-data-dir="%SystemDrive%\\tgcg-print" --app=${origin}/v`,
    "",
  ].join("\r\n");
}

function downloadLauncher() {
  const url = URL.createObjectURL(new Blob([launcherBat(window.location.origin)], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "TGCG-Print.bat";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type TakeReply = {
  job?: { id: string; kind: string; ref: string } | null;
  label?: LabelData;
  today?: number;
  recent?: PrintJobInfo[];
  /** The server's build: a new deploy when it isn't this page's. */
  build?: string;
};

/**
 * Prints one label on the default printer: draws the landscape label (16 Dec) into a hidden iframe whose page is
 * 4 × 6 inches, turned to fit it,
 * waits for its QR, then calls the iframe's print(). Chrome started with --kiosk-printing prints with no dialog;
 * without it the print dialog opens (Save as PDF works for a check). Returns how long print() took, in ms.
 */
async function printLabel(frame: HTMLIFrameElement, label: LabelData): Promise<number> {
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  if (!doc || !win) throw new Error("No print frame");
  doc.open();
  doc.write(`<!doctype html><html><head><title>${label.code}</title><style>${LABEL_PAGE_CSS}</style></head><body><div id="label"></div></body></html>`);
  doc.close();
  const root = createRoot(doc.getElementById("label")!);
  try {
    flushSync(() => root.render(<WideLabel label={label} />));
    const img = doc.querySelector("img");
    if (img && !img.complete) {
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
        setTimeout(done, 5000);
      });
    }
    win.focus();
    const start = performance.now();
    win.print();
    return performance.now() - start;
  } finally {
    root.unmount();
  }
}

/**
 * The print station laptop (role print, or an admin). Named once (P1), it takes the oldest waiting label every
 * 2 seconds, prints it and marks it printed, one at a time (kit_print_take / kit_print_done, 0046). A job left
 * printing for 60 s goes back to waiting (choice G), so a reload mid-print prints it again instead of losing it.
 */
export default function PrintStation({ eventId }: { eventId: string }) {
  const [name, setName] = usePrintName();
  const [renaming, setRenaming] = useState(false);
  const valid = name !== null && STATION_NAME.test(name);

  if (!valid || renaming) {
    return (
      <NameForm
        current={valid ? name : null}
        onSave={(n) => {
          setName(n);
          setRenaming(false);
        }}
        onCancel={valid ? () => setRenaming(false) : undefined}
      />
    );
  }
  return <Station key={name} eventId={eventId} name={name} onRename={() => setRenaming(true)} />;
}

function NameForm({ current, onSave, onCancel }: { current: string | null; onSave: (name: string) => void; onCancel?: () => void }) {
  const [draft, setDraft] = useState(current ?? "P1");
  const n = draft.trim().toUpperCase();
  const ok = STATION_NAME.test(n);
  return (
    <Card title="Name this print station">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        Phones pick a print station by this name. Letters and digits, up to 6 (P1, P2…). Two laptops must not share a name.
      </p>
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSave(n);
        }}
      >
        <TextField label="Station name" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={6} className="sm:w-40" autoFocus />
        <Button variant="dark" type="submit" disabled={!ok}>
          Save
        </Button>
        {onCancel && (
          <Button type="button" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </form>
      {!ok && draft.trim() !== "" && <p className="mt-2 text-12 text-[#B42318]">Letters and digits only, up to 6.</p>}
    </Card>
  );
}

function Station({ eventId, name, onRename }: { eventId: string; name: string; onRename: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  // One print at a time: the poll and Test print share it.
  const busy = useRef(false);
  // A Test print pressed and not finished yet (it may be waiting for a poll).
  const testing = useRef(false);
  const [printing, setPrinting] = useState<string | null>(null);
  const [connError, setConnError] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [today, setToday] = useState<number | null>(null);
  const [recent, setRecent] = useState<PrintJobInfo[]>([]);
  // The last label went through Chrome's print dialog: this Chrome wasn't started for silent printing.
  const [dialog, setDialog] = useState(false);
  // Slow labels in a row; a quick one resets it and clears the warning.
  const slow = useRef(0);
  // The server runs a newer deploy than this page (the station never reloads by itself otherwise).
  const stale = useRef(false);
  const seen = (ms: number) => {
    slow.current = ms > DIALOG_MS ? slow.current + 1 : 0;
    setDialog(slow.current >= DIALOG_RUN);
  };

  function keep(res: TakeReply) {
    if (res.build && process.env.BUILD_SHA && res.build !== process.env.BUILD_SHA) stale.current = true;
    if (typeof res.today === "number") setToday(res.today);
    if (res.recent) setRecent(res.recent);
  }

  async function poll() {
    if (busy.current || !frame.current) return;
    // A new deploy is live: reload between labels (never mid-print), so the station prints with the new page.
    // At most once a minute, so a page still served old can't reload over and over.
    if (stale.current && !testing.current) {
      const last = Number(sessionStorage.getItem("tgcg-print-reload") ?? 0);
      if (Date.now() - last > 60_000) {
        sessionStorage.setItem("tgcg-print-reload", String(Date.now()));
        window.location.reload();
        return;
      }
    }
    busy.current = true;
    try {
      for (let i = 0; i < BURST; i++) {
        const res = await postInventory<TakeReply>({ action: "print-take", eventId, station: name });
        if (!res.ok) {
          // A refusal names the problem (a bad name); anything else is the connection.
          const msg = res.message ?? "";
          if (/^Station names/.test(msg)) setProblem(msg);
          else setConnError(true);
          return;
        }
        setConnError(false);
        setProblem(null);
        keep(res);
        if (!res.job || !res.label) return;
        setPrinting(res.job.ref);
        try {
          seen(await printLabel(frame.current, res.label));
        } catch (err) {
          // Not marked printed: after 60 s the job goes back to waiting and prints again.
          console.error("print failed", err);
          setProblem(`Couldn't print ${res.job.ref}: it will be tried again`);
          return;
        } finally {
          setPrinting(null);
        }
        // "This job isn't being printed here" (it was put back after 60 s): carry on.
        keep(await postInventory<TakeReply>({ action: "print-done", eventId, jobId: res.job.id, station: name }));
      }
    } finally {
      busy.current = false;
    }
  }
  usePoll(poll, 2000);

  async function testPrint() {
    if (testing.current) return;
    testing.current = true;
    // A poll in flight holds the frame: wait for it rather than drop the press.
    while (busy.current) await new Promise((r) => setTimeout(r, 100));
    if (!frame.current) {
      testing.current = false;
      return;
    }
    busy.current = true;
    setPrinting("a test label");
    try {
      const QRCode = (await import("qrcode")).default;
      const code = `TEST-${name}`;
      const ms = await printLabel(frame.current, {
        code,
        kind: "location",
        title: "Test print",
        lines: [`Print station ${name}`, new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })],
        qr: await QRCode.toDataURL(code, { margin: 1, width: 600, errorCorrectionLevel: "M" }),
      });
      seen(ms);
    } catch (err) {
      console.error("test print failed", err);
      setProblem("Couldn't print the test label");
    } finally {
      setPrinting(null);
      busy.current = false;
      testing.current = false;
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-14 text-ink-tertiary">Print station</p>
            <p className="font-mono text-32 font-semibold leading-tight text-ink">{name}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={testPrint} disabled={printing !== null}>
              <Icon name="print" size={16} />
              Test print
            </Button>
            <Button onClick={onRename} disabled={printing !== null}>
              <Icon name="pencil" size={16} />
              Change name
            </Button>
          </div>
        </div>

        <div
          role="status"
          className={`mt-5 flex items-center gap-4 rounded-12 px-5 py-6 ${
            connError || problem ? "bg-tint-red text-on-tint-red" : printing ? "bg-tint-blue text-on-tint-blue" : "bg-tint-green text-on-tint-green"
          }`}
        >
          <Icon name={connError || problem ? "warning" : printing ? "print" : "checkCircle"} size={36} className="shrink-0" />
          <div className="min-w-0">
            <p className="text-24 font-semibold leading-tight">
              {connError ? "Can't reach the server: retrying…" : printing ? `Printing ${printing}` : "Ready: waiting for labels"}
            </p>
            {problem && !connError && <p className="mt-1 text-14">{problem}</p>}
          </div>
        </div>
        <p className="mt-3 text-14 text-ink-tertiary">
          Keep this tab in front: a tab in the background stops checking for labels.
          {today !== null && (
            <>
              {" "}
              <span className="font-semibold text-ink">{today}</span> printed today.
            </>
          )}
        </p>
      </Card>

      {dialog && (
        <div role="alert" className="rounded-12 bg-tint-orange p-5 text-on-tint-orange">
          <div className="flex items-start gap-3">
            <Icon name="warning" size={28} className="shrink-0" />
            <div className="min-w-0">
              <p className="text-20 font-semibold leading-tight">Chrome is asking before every label</p>
              <p className="mt-1 text-14">
                This window wasn&apos;t started for silent printing, so each label waits for someone to press Print. Close every
                window of this Chrome, then start it again with the TGCG Print launcher: labels then print by themselves.
              </p>
              <Button variant="dark" className="mt-3" onClick={downloadLauncher}>
                <Icon name="download" size={16} />
                Download TGCG Print launcher
              </Button>
            </div>
          </div>
        </div>
      )}

      <Card title="Last printed">
        {recent.length === 0 ? (
          <EmptyState title="Nothing printed yet." />
        ) : (
          <ul className="divide-y divide-line-secondary">
            {recent.map((j) => (
              <li key={j.id} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 font-mono text-16 font-semibold text-ink">{j.ref}</span>
                <StatusPill tone="pending">{PRINT_KIND_NAME[j.kind] ?? j.kind}</StatusPill>
                <span className="w-14 shrink-0 text-right text-14 tabular-nums text-ink-tertiary">{j.printedAt ? clock(j.printedAt) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SetupHelp />

      {/* The label is drawn here and printed from here. Off screen, at its real size. */}
      <iframe
        ref={frame}
        title="Label to print"
        aria-hidden="true"
        tabIndex={-1}
        style={{ position: "fixed", left: "-10000px", top: 0, width: "4in", height: "6in", border: 0 }}
      />
    </div>
  );
}

function SetupHelp() {
  return (
    <details className="rounded-8 bg-white p-5 shadow-card">
      <summary className="cursor-pointer text-16 font-semibold text-ink">Set up this laptop (once)</summary>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-14 text-ink-secondary">
        <li>Make the 4 × 6 label printer the Windows default printer, with 4 × 6 inch paper (portrait: labels print turned, landscape).</li>
        <li>
          <Button size="sm" variant="dark" onClick={downloadLauncher}>
            <Icon name="download" size={16} />
            Download TGCG Print launcher
          </Button>
          <span className="mt-1 block">
            Save TGCG-Print.bat on the desktop and double-click it to start the station. If Chrome asks, keep the file. It
            opens Chrome for silent printing wherever Chrome is installed.
          </span>
        </li>
        <li>
          Or make a desktop shortcut whose target is:
          <code className="mt-1 block break-all rounded-4 bg-surface-tertiary px-2 py-1.5 font-mono text-12 text-ink">{CHROME_TARGET}</code>
          Its own <span className="font-mono">--user-data-dir</span> makes the flag work even when another Chrome window is open.
        </li>
        <li>
          Using the installed TGCG Crew app instead (as the returns bench does)? Right-click its desktop shortcut, Properties,
          and add <span className="font-semibold"> --kiosk-printing</span> at the end of Target, after the{" "}
          <span className="font-semibold">--app-id=…</span> part. Start the app only from that shortcut.
        </li>
        <li>
          Close every Chrome window started any other way: the first Chrome started decides whether the flag is on. Then start
          it from the launcher (or the shortcut) and sign in once with the print volunteer&apos;s user ID and PIN.
        </li>
        <li>
          To check: in that window press Ctrl+N and open <span className="font-semibold">chrome://version</span>; its Command Line
          must show{" "}
          <span className="font-semibold">--kiosk-printing</span>.
        </li>
        <li>
          Press <span className="font-semibold">Test print</span>: it must print with no dialog. A dialog means Chrome wasn&apos;t started from the
          launcher or the shortcut; the station then warns on every label.
        </li>
      </ol>
    </details>
  );
}
