"use client";

import { useRef, useState } from "react";
import { Button, Card, Icon, StatusPill } from "@/components/ds";
import { ITEM_NAME, fmt, type InboundAnswer, type InboundRowIn } from "@/lib/inventory-shared";
import { packingListTemplate, readPackingList } from "@/lib/packing-list";
import { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { postInventory } from "../inventory-client";

type Jobs = { id: string; ref: string }[];
type Sent = { ok: boolean; message?: string; jobs: Jobs };

/** "3 Retail, 1 Corporate"; "all Retail" / "Retail" on one side only (kit_retail_split's words). */
export function splitText(retail: number, corporate: number): string {
  if (corporate === 0) return retail === 1 ? "Retail" : "all Retail";
  if (retail === 0) return corporate === 1 ? "Corporate" : "all Corporate";
  return `${retail} Retail, ${corporate} Corporate`;
}

/** The Retail or Corporate pill: the volunteers shelve by it (and by the label). */
export function SidePill({ retail }: { retail: boolean }) {
  return <StatusPill tone={retail ? "info" : "pending"}>{retail ? "Retail" : "Corporate"}</StatusPill>;
}

/** From lg up: the step on the left, its list (Made just now, Done here, Open kit builds) on the right. */
export const WIDE_GRID = "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,380px)] lg:items-start";

/**
 * Every box just made, with its side, so each goes to the right shelf. wide (the Inventory page): always shown, as
 * "Made just now", one row per box with Reprint.
 */
export function MadeList({
  codes,
  wide = false,
  busy = false,
  onReprint,
}: {
  codes: { code: string; retail: boolean }[];
  wide?: boolean;
  busy?: boolean;
  onReprint?: (code: string) => void;
}) {
  if (!wide) {
    if (codes.length === 0) return null;
    return (
      <Card title={`Made: ${codes.length} ${codes.length === 1 ? "box" : "boxes"}`}>
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center gap-2">
              <span className="font-mono text-14 font-semibold text-ink">{c.code}</span>
              <SidePill retail={c.retail} />
            </li>
          ))}
        </ul>
      </Card>
    );
  }
  return (
    <Card title="Made just now">
      <p className="-mt-2 mb-3 text-14 text-ink-tertiary">Stick each label on its box, then put it away (Put away).</p>
      {codes.length === 0 ? (
        <p className="text-14 text-ink-muted">Boxes you make show here with their labels.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {codes.map((c) => (
            <li key={c.code} className="flex items-center gap-3 py-2">
              <span className="font-mono text-14 font-semibold text-ink">{c.code}</span>
              <SidePill retail={c.retail} />
              {onReprint && (
                <Button size="sm" className="ml-auto" disabled={busy} onClick={() => onReprint(c.code)}>
                  <Icon name="print" size={14} />
                  Reprint
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Where a label that didn't go out is printed again (spec section 5). */
export const REPRINT_WHERE = "Reprint it from Put away (phone) or Correct (Inventory page).";

/** The banner after a real make: the split, and where the labels went. */
export function madeAlert(res: { message?: string; print?: Sent }, station: string): Alert {
  const sent = res.print;
  if (sent && !sent.ok) {
    // The boxes are made; only the labels didn't go.
    return { tone: "warn", title: res.message ?? "Boxes made", text: `Labels not sent: ${sent.message ?? "try again"}. ${REPRINT_WHERE}` };
  }
  return { tone: "done", title: res.message ?? "Boxes made", text: `Printing on ${station}` };
}

/**
 * Create from the supplier's packing list (0050, choice G): choose a CSV or Excel file, see the dry run (each row's
 * boxes and how many go to Retail), then make them all. kit_inbound_list decides the split; a new file replaces the
 * preview.
 */
export default function PackingList({
  eventId,
  station,
  onMade,
  onCodes,
}: {
  eventId: string;
  station: string | null;
  onMade: (jobs: Jobs) => void;
  /** The boxes just made, for the Create step's made list. */
  onCodes: (codes: { code: string; retail: boolean }[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<InboundRowIn[] | null>(null);
  const [preview, setPreview] = useState<InboundAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const total = preview?.rows?.reduce((n, r) => n + r.boxes, 0) ?? 0;

  async function choose(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    setRows(null);
    setPreview(null);
    onCodes([]);
    setBanner(null);
    setBusy(true);
    const read = await readPackingList(file);
    if (read.error) {
      setBusy(false);
      setBanner({ tone: "error", title: read.error });
      return;
    }
    const res = await postInventory<InboundAnswer>({ action: "inbound-list", eventId, rows: read.rows, dry: true });
    setBusy(false);
    if (!res.ok) {
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    setRows(read.rows);
    setPreview(res);
  }

  async function make() {
    if (!rows || !station) return;
    setBusy(true);
    const res = await postInventory<InboundAnswer & { print?: Sent }>({ action: "inbound-list", eventId, rows, dry: false, station });
    setBusy(false);
    if (!res.ok) {
      setBanner(alertFrom(false, res.message ?? "Try again"));
      return;
    }
    onMade(res.print?.ok ? res.print.jobs : []);
    setBanner(madeAlert(res, station));
    onCodes(res.codes ?? []);
    setRows(null);
    setPreview(null);
    setFileName(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function template() {
    const url = URL.createObjectURL(new Blob([packingListTemplate()], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "packing-list-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.xlsx,.xls"
          className="hidden"
          onChange={(e) => void choose(e.target.files?.[0])}
        />
        <Button variant="dark" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Icon name="upload" size={16} />
          Choose file
        </Button>
        <Button disabled={busy} onClick={template}>
          <Icon name="download" size={16} />
          Download template
        </Button>
        {fileName && <span className="text-14 text-ink-secondary">{fileName}</span>}
      </div>
      <p className="-mt-2 text-12 text-ink-muted">
        CSV or Excel. Header row: item, size, qty (per box), boxes, ref (the supplier&apos;s box number, optional). A carton
        of mixed sizes is one row per size.
      </p>
      {busy && !preview && <p className="text-14 text-ink-muted">Reading…</p>}
      {preview?.rows && (
        <div>
          <ul className="divide-y divide-line-secondary rounded-6 border border-line">
            {preview.rows.map((r) => (
              <li key={r.row} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-14">
                <span className="w-16 shrink-0 text-ink-tertiary">Row {r.row}</span>
                <span className="min-w-0 flex-1 text-ink">
                  {fmt(r.qty)} × {ITEM_NAME[r.item] ?? r.item}
                  {r.size ? ` ${r.size}` : ""} · {r.boxes} {r.boxes === 1 ? "box" : "boxes"}
                  {r.ref ? <span className="text-ink-tertiary"> · supplier box {r.ref}</span> : null}
                </span>
                <span className="text-ink-secondary">{splitText(r.retail, r.boxes - r.retail)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-14 font-semibold text-ink">{preview.message}</p>
          <Button variant="dark" onClick={make} disabled={busy || !station} className="mt-3 h-12! self-stretch text-16!">
            <Icon name="box" size={18} />
            {!station ? "Pick a print station first" : busy ? "Making…" : `Make ${total} ${total === 1 ? "box" : "boxes"}`}
          </Button>
        </div>
      )}
      <ResultBanner banner={banner} />
    </div>
  );
}
