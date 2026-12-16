import { requirePage } from "@/lib/admin-auth";
import QRCode from "qrcode";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { loadCrateLabels, loadStock } from "@/lib/expo";
import {
  bibBoxLabel,
  folderLabel,
  inventoryReady,
  loadFileSeries,
  loadFilesPerSeries,
  loadLocations,
  loadWaitingStockBoxes,
  loadZones,
  locationLabel,
  stockBoxLabel,
  zoneLabel,
} from "@/lib/inventory";
import { deskStackFace, floorBoxFace, pigeonholeFace, sampleLabels } from "@/lib/label-face";
import { TEE_SIZES, fileSeries, floorTee, lastSeries } from "@/lib/codes";
import { Card, EmptyState, Icon, PageHeader, buttonClass } from "@/components/ds";
import PrintButton from "./PrintButton";
import A6Label, { A6_LIST_CSS, type DrawnLabel } from "./A6Label";
import { ViewTitle } from "../view-only";

type Format = "a4" | "a6";

/**
 * The label kinds (0046, plan Task 9). Part 1 removes the per-runner expo bag labels (choice C). Group boxes went in
 * Part 2 (0047): order boxes and manifests print at the print station. BIB files moved to BIB folders. 0051: T-shirt
 * size bins (pickers scan the shirt's QR) and cartons (refills come from stock boxes) go; desk kit stacks (BAG-A) print
 * one per desk. 0063: short codes (T-XS-1, FA-1, TSHIRT, ZA-1, A-1, A-0), BIB files, BIB boxes (BIB-1 on, a run from /
 * to) and the T-shirt boxes on the expo floor (T-XS …). 0065: BIB files print blank by series (from / to letters,
 * default A–F, files per series from Inventory → Storage); the desk SUPERHERO stacks (KID-A) go.
 */
const KINDS: { type: string; title: string; note: string; until?: string }[] = [
  {
    type: "samples",
    title: "Test print",
    note: "One label of each kind with made-up codes (SAMPLE-…): print it on the label printer to check the sizes. Scanning one answers Unknown.",
  },
  { type: "locations", title: "Locations", note: "Where boxes are kept (TSHIRT-M, BIB, KIT…)." },
  { type: "zones", title: "Zones", note: "Where finished order boxes wait (ZA-1, ZB-1…)." },
  {
    type: "folders",
    title: "BIB files",
    note: "Blank files by series, FA-1 up to the event's last series (change them in the address: from=A&to=E). Fill a file on Inbound decides what each holds.",
  },
  { type: "bibboxes", title: "BIB boxes", note: "BIB-1 to BIB-20 (change the range in the address: from=…&to=…). BIB files go in them." },
  { type: "floorboxes", title: "Expo T-shirt boxes", note: "One per size on the expo floor (T-XS … T-XXXL): pickers take shirts from them." },
  { type: "stockboxes", title: "Stock boxes", note: "The ones not put away yet (T-XS-1, BG-1…). New boxes print at the print station." },
  { type: "crates", title: "Pigeonholes", note: "Per desk, as set up on Inventory → Desks (A-1, A-2…)." },
  { type: "stacks", title: "Desk kit stacks", note: "One per desk (A-0): scanned per kit at handover and at restock." },
];

/** QR size per format: 600 px is sharp at about 3 inches on A6; 220 px is enough for an A4 sticker. */
const qrFor = (format: Format) => (text: string) =>
  QRCode.toDataURL(text, { margin: 1, width: format === "a6" ? 600 : 220, errorCorrectionLevel: "M" });

export default async function KitLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; from?: string; to?: string; format?: string }>;
}) {
  // Labels only print (no writes): View and Edit behave the same (0058, spec 7); View shows its pill.
  const { readOnly } = await requirePage("labels");
  const { type, from, to, format: formatParam } = await searchParams;
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No event found." />;

  const kind = KINDS.find((k) => k.type === type);
  if (!kind) return <KindList readOnly={readOnly} />;

  const format: Format = formatParam === "a6" ? "a6" : "a4";
  const qr = qrFor(format);
  const labels: DrawnLabel[] = [];
  const inventory = ["locations", "zones", "folders", "stockboxes"].includes(kind.type);
  const ready = inventory ? await inventoryReady() : true;

  if (kind.type === "locations") {
    for (const l of await loadLocations(event.id)) labels.push(await locationLabel(l, qr));
  } else if (kind.type === "zones") {
    for (const z of await loadZones(event.id)) labels.push(await zoneLabel(z, qr));
  } else if (kind.type === "folders") {
    const letter = (v: string | undefined, d: string) => (v && /^[A-Z]$/i.test(v) ? v.toUpperCase() : d);
    // 0069: up to the event's last series (FE for tgcg-2026); F when the series are open (26).
    const series = await loadFileSeries(event.id);
    const a = letter(from, "A");
    const b = letter(to, series < 26 ? lastSeries(series) : "F");
    for (const code of fileSeries(a, b < a ? a : b, await loadFilesPerSeries(event.id))) labels.push(await folderLabel(code, qr));
  } else if (kind.type === "bibboxes") {
    const n = (v: string | undefined, d: number) => (v && /^\d{1,3}$/.test(v) ? Math.min(999, Math.max(1, Number(v))) : d);
    const a = n(from, 1);
    const b = Math.min(n(to, Math.max(a, 20)), a + 199);
    for (let i = a; i <= b; i++) labels.push(await bibBoxLabel(`BIB-${i}`, qr));
  } else if (kind.type === "floorboxes") {
    for (const size of TEE_SIZES) {
      const code = floorTee(size);
      labels.push({ code, title: code, lines: [`T-shirt ${size}`, "Expo floor"], face: floorBoxFace(size), qr: await qr(code) });
    }
  } else if (kind.type === "stockboxes") {
    for (const b of await loadWaitingStockBoxes(event.id)) labels.push(await stockBoxLabel(b, qr));
  } else if (kind.type === "stacks") {
    // One per desk (0037). PACK (corporate, no desk) is not a desk stack.
    for (const b of (await loadStock(event.id)).filter((s) => s.kind === "bag" && s.station)) {
      labels.push({
        code: b.code,
        title: b.code,
        lines: [`Kits for desk ${b.station}`, "Scan once per kit at handover"],
        face: deskStackFace(b.code, b.station ?? ""),
        qr: await qr(b.code),
      });
    }
  } else if (kind.type === "crates") {
    for (const c of await loadCrateLabels(event.id)) {
      labels.push({
        code: c.label,
        title: c.label,
        // Short lines: the A4 label prints at text-14 and truncates anything longer.
        lines: [`Desk ${c.station} pigeonhole`, "Any order"],
        face: pigeonholeFace(c.label, c.station),
        qr: await qr(c.label),
      });
    }
  } else if (kind.type === "samples") {
    for (const s of sampleLabels()) labels.push({ ...s, qr: await qr(s.code) });
  }

  // A4: every kind is scanned on the floor or in the store (bigger stickers, two to a row).
  const large = ["samples", "stacks", "crates", "locations", "zones", "folders", "bibboxes", "floorboxes", "stockboxes"].includes(kind.type);
  const other = format === "a6" ? "a4" : "a6";
  const keep = new URLSearchParams({ type: kind.type, format: other, ...(from ? { from } : {}), ...(to ? { to } : {}) });

  return (
    <div>
      {format === "a6" && <style>{`@page { size: 4in 6in; margin: 0 } ${A6_LIST_CSS}`}</style>}
      {/* On-screen chrome only: the shell and this header are hidden in print; the labels below are what prints. */}
      <div className="print:hidden">
        <PageHeader
          title={<ViewTitle title={`${kind.title} labels`} readOnly={readOnly} />}
          subtitle={
            <>
              {labels.length === 1 ? "1 label" : `${labels.length} labels`}.{" "}
              {format === "a6"
                ? "A6 (4 × 6 inch), one label per page: pick the label printer and 4 × 6 paper in the print dialog. "
                : "Print on A4 sticker sheets (turn headers and footers off in the print dialog). "}
              {kind.note}{" "}
              <Link href={`/admin/labels?${keep.toString()}`} className="text-link underline decoration-dashed underline-offset-4">
                {other === "a6" ? "A6 labels instead" : "A4 sheet instead"}
              </Link>
              {" · "}
              <Link href="/admin/labels" className="text-link underline decoration-dashed underline-offset-4">
                All labels
              </Link>
            </>
          }
          actions={<PrintButton />}
        />
        {!ready ? (
          <Card>
            <EmptyState title="Run migration 0046 first: the inventory tables aren't in the database yet." />
          </Card>
        ) : (
          labels.length === 0 && (
            <Card>
              <EmptyState title="No labels to print yet." />
            </Card>
          )
        )}
      </div>

      {format === "a6" ? (
        <div className="a6-list mt-6 flex flex-wrap gap-4 print:mt-0 print:block">
          {labels.map((l) => (
            <div key={l.code} className="a6-item w-fit border border-[#999] print:border-0">
              <A6Label label={l} />
            </div>
          ))}
        </div>
      ) : (
        <div
          className={`mt-6 grid gap-3 print:mt-0 ${large ? "grid-cols-1 sm:grid-cols-2 print:grid-cols-2" : "grid-cols-2 sm:grid-cols-3 print:grid-cols-3"}`}
        >
          {labels.map((l) => (
            <div
              key={l.code}
              className={`flex break-inside-avoid items-center rounded-4 border border-[#999] bg-[#fff] text-[#000] ${large ? "gap-4 p-3" : "gap-3 p-2"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={l.qr} alt={l.code} width={large ? 150 : 84} height={large ? 150 : 84} className="shrink-0" />
              <div className="min-w-0">
                {/* A code (T-M-1, A-1) fits one big line; a name (a location, a BIB range, 25 × T-shirt M) wraps. */}
                <p
                  className={`font-semibold ${
                    !large ? "truncate text-24 leading-none" : l.title.length > 8 ? "line-clamp-3 break-words text-24 leading-tight" : "truncate text-32 leading-none"
                  }`}
                >
                  {l.title}
                </p>
                {l.lines.map((line, i) => (
                  // Print-only exception: 11px has no Dock step but fits the sticker layout.
                  <p key={i} className={`mt-1 truncate leading-tight ${large ? "text-14" : "text-[11px]"}`}>
                    {line}
                  </p>
                ))}
                <p className={`mt-1 font-mono text-[#525252] ${large ? "text-12" : "text-10"}`}>{l.code}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** No type: the label kinds, each as an A4 sheet or A6 labels. */
function KindList({ readOnly }: { readOnly: boolean }) {
  return (
    <div>
      <PageHeader
        title={<ViewTitle title="Labels" readOnly={readOnly} />}
        subtitle={
          <>
            A4 sheets print many stickers at once; A6 labels print one per page on the 4 × 6 label printer. New stock boxes, and labels sent
            from the Inventory page, print at the print station.
          </>
        }
      />
      <Card>
        <ul className="divide-y divide-line-secondary">
          {KINDS.map((k) => (
            <li key={k.type} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-16 font-semibold text-ink">
                  {k.title}
                  {k.until && <span className="ml-2 text-12 font-normal text-ink-tertiary">{k.until}</span>}
                </p>
                <p className="text-14 text-ink-tertiary">{k.note}</p>
              </div>
              <div className="flex gap-2">
                <Link href={`/admin/labels?type=${k.type}&format=a4`} className={buttonClass({ variant: "outline", size: "sm" })}>
                  <Icon name="print" size={14} />
                  A4 sheet
                </Link>
                <Link href={`/admin/labels?type=${k.type}&format=a6`} className={buttonClass({ variant: "outline", size: "sm" })}>
                  <Icon name="label" size={14} />
                  A6 labels
                </Link>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
