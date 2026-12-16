import { requirePage } from "@/lib/admin-auth";
import QRCode from "qrcode";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { loadCrateLabels, loadStock } from "@/lib/expo";
import {
  bibBoxLabel,
  folderLabel,
  inventoryReady,
  loadBibBoxes,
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
import WideLabel, { LABEL_LIST_CSS, LABEL_PAGE_CSS, type DrawnLabel } from "./WideLabel";
import { ViewTitle } from "../view-only";

/** a4: a sticker sheet. qr / code: 4 × 6 labels, landscape (16 Dec): the QR with its words, or the code alone. */
type Format = "a4" | "qr" | "code";

const FORMAT_NAME: Record<Format, string> = { a4: "A4 sheet", qr: "4 × 6, QR + code", code: "4 × 6, code only" };
const ALL: Format[] = ["a4", "qr", "code"];

/**
 * The label kinds (0046, plan Task 9). Part 1 removes the per-runner expo bag labels (choice C). Group boxes went in
 * Part 2 (0047): order boxes and manifests print at the print station. BIB files moved to BIB folders. 0051: T-shirt
 * size bins (pickers scan the shirt's QR) and cartons (refills come from stock boxes) go; desk kit stacks (BAG-A) print
 * one per desk. 0063: short codes (T-XS-1, FA-1, TSHIRT, ZA-1, A-1, A-0), BIB files, BIB boxes (BIB-1 on, a run from /
 * to) and the T-shirt boxes on the expo floor (T-XS …). 0065: BIB files print blank by series (from / to letters,
 * default A–F, files per series from Inventory → Storage); the desk SUPERHERO stacks (KID-A) go. 16 Dec: 4 × 6 labels are
 * landscape, with or without the QR (stock boxes: with it only); BIB files print as spine strips (a PDF) instead.
 */
const KINDS: { type: string; title: string; note: string; formats: Format[]; until?: string }[] = [
  {
    type: "samples",
    title: "Test print",
    note: "One label of each kind with made-up codes (SAMPLE-…): print it on the label printer to check the sizes. Scanning one answers Unknown.",
    formats: ALL,
  },
  { type: "locations", title: "Locations", note: "Where boxes are kept (TSHIRT-M, BIB, KIT…).", formats: ALL },
  { type: "zones", title: "Zones", note: "Where finished order boxes wait (ZA-1, ZB-1…).", formats: ALL },
  {
    type: "folders",
    title: "BIB files",
    note: "Blank files by series, FA-1 up to the event's last series (change them in the address: from=A&to=E). The spine sheet is a PDF for the print shop: 12 × 18 in, 6 strips a sheet, a colour per series. Fill a file on Inbound decides what each holds.",
    formats: ["a4"],
  },
  { type: "bibboxes", title: "BIB boxes", note: "BIB-1 to BIB-20 (change the range in the address: from=…&to=…). BIB files go in them.", formats: ALL },
  {
    type: "floorboxes",
    title: "Expo T-shirt boxes",
    note: "One per size on the expo floor (T-XS … T-XXXL): pickers take shirts from them.",
    formats: ALL,
  },
  {
    type: "stockboxes",
    title: "Stock boxes",
    note: "The ones not put away yet (T-XS-1, BG-1…). New boxes print at the print station.",
    formats: ["a4", "qr"],
  },
  { type: "crates", title: "Pigeonholes", note: "Per desk, as set up on Inventory → Desks (A-1, A-2…).", formats: ALL },
  { type: "stacks", title: "Desk kit stacks", note: "One per desk (A-0): scanned per kit at handover and at restock.", formats: ALL },
];

/** QR size per format: 600 px is sharp at about 3 inches on a 4 × 6 label; 220 px is enough for an A4 sticker. */
const qrFor = (format: Format) => (text: string) =>
  QRCode.toDataURL(text, { margin: 1, width: format === "a4" ? 220 : 600, errorCorrectionLevel: "M" });

/** The spine sheet's address (BIB files), with the page's series range when it has one. */
const spineHref = (from?: string, to?: string) => {
  const q = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString();
  return `/api/admin/labels/spines${q ? `?${q}` : ""}`;
};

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

  // "a6" (the portrait labels before 16 Dec) is the landscape QR label now; a format the kind doesn't have: its first.
  const asked = formatParam === "a6" ? "qr" : (formatParam as Format);
  const format: Format = kind.formats.includes(asked) ? asked : kind.formats[0];
  const wide = format !== "a4";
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
    // 0069: a box's label names the files kept in it (FA-1 to FA-12).
    const files = new Map((await loadBibBoxes(event.id)).map((x) => [x.code, x.files]));
    for (let i = a; i <= b; i++) labels.push(await bibBoxLabel(`BIB-${i}`, qr, files.get(`BIB-${i}`) ?? []));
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
  const others = kind.formats.filter((f) => f !== format);
  const switchHref = (f: Format) =>
    `/admin/labels?${new URLSearchParams({ type: kind.type, format: f, ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString()}`;
  const linkClass = "text-link underline decoration-dashed underline-offset-4";

  return (
    <div>
      {wide && <style>{`${LABEL_PAGE_CSS} ${LABEL_LIST_CSS}`}</style>}
      {/* On-screen chrome only: the shell and this header are hidden in print; the labels below are what prints. */}
      <div className="print:hidden">
        <PageHeader
          title={<ViewTitle title={`${kind.title} labels`} readOnly={readOnly} />}
          subtitle={
            <>
              {labels.length === 1 ? "1 label" : `${labels.length} labels`}.{" "}
              {wide
                ? "4 × 6 inch, landscape, one label per page: pick the label printer and 4 × 6 paper (portrait) in the print dialog; each label prints turned. "
                : "Print on A4 sticker sheets (turn headers and footers off in the print dialog). "}
              {kind.note}{" "}
              {others.map((f) => (
                <span key={f}>
                  <Link href={switchHref(f)} className={linkClass}>
                    {FORMAT_NAME[f]} instead
                  </Link>
                  {" · "}
                </span>
              ))}
              {kind.type === "folders" && (
                <>
                  <a download href={spineHref(from, to)} className={linkClass}>
                    Spine sheet (PDF)
                  </a>
                  {" · "}
                </>
              )}
              <Link href="/admin/labels" className={linkClass}>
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

      {wide ? (
        <div className="label-list mt-6 flex flex-wrap gap-4 print:mt-0 print:block">
          {labels.map((l) => (
            <div key={l.code} className="label-item w-fit border border-[#999] print:border-0">
              <WideLabel label={l} style={format === "code" ? "code" : "qr"} />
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

/** No type: the label kinds, each as an A4 sheet or 4 × 6 labels (BIB files: the spine sheet). */
function KindList({ readOnly }: { readOnly: boolean }) {
  return (
    <div>
      <PageHeader
        title={<ViewTitle title="Labels" readOnly={readOnly} />}
        subtitle={
          <>
            A4 sheets print many stickers at once; 4 × 6 labels print one per page on the label printer, landscape, with the QR or the code
            alone. New stock boxes, and labels sent from the Inventory page, print at the print station.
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
              <div className="flex flex-wrap gap-2">
                {k.formats.map((f) => (
                  <Link key={f} href={`/admin/labels?type=${k.type}&format=${f}`} className={buttonClass({ variant: "outline", size: "sm" })}>
                    <Icon name={f === "a4" ? "print" : "label"} size={14} />
                    {FORMAT_NAME[f]}
                  </Link>
                ))}
                {k.type === "folders" && (
                  <a download href={spineHref()} className={buttonClass({ variant: "outline", size: "sm" })}>
                    <Icon name="download" size={14} />
                    Spine sheet (PDF)
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
