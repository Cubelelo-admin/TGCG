import { requireAdmin } from "@/lib/admin-auth";
import QRCode from "qrcode";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { createServiceClient } from "@/lib/supabase/server";
import { KIT_BIN_CODES } from "@/lib/kit";
import { loadCartonLabels, loadCrateLabels, loadStock } from "@/lib/expo";
import {
  folderLabel,
  inventoryReady,
  loadBibFolders,
  loadLocations,
  loadWaitingStockBoxes,
  loadZones,
  locationLabel,
  stockBoxLabel,
  zoneLabel,
} from "@/lib/inventory";
import { Card, EmptyState, Icon, PageHeader, buttonClass } from "@/components/ds";
import PrintButton from "./PrintButton";
import A6Label, { A6_LIST_CSS, type DrawnLabel } from "./A6Label";

type Format = "a4" | "a6";

/**
 * The label kinds (0046, plan Task 9). Part 1 removes the per-runner expo bag labels (choice C); size and bag boxes
 * and cartons stay until Part 4, group boxes until Part 2. BIB files moved to BIB folders.
 */
const KINDS: { type: string; title: string; note: string; until?: string }[] = [
  { type: "locations", title: "Locations", note: "Where stock is kept (LOC-…)." },
  { type: "zones", title: "Zones", note: "Where finished order boxes wait (Z-…)." },
  { type: "folders", title: "BIB folders", note: "One per folder holding a paid runner's BIB (BF-…). Reprint after registrations close." },
  { type: "stockboxes", title: "Stock boxes", note: "The ones not put away yet (SB-…). New boxes print at the print station." },
  { type: "crates", title: "Pigeonholes", note: "Per desk, as set up in Stock & desks." },
  { type: "bins", title: "Size and bag boxes", note: "T-shirt size boxes (TS-M) and desk bag boxes (BAG-A).", until: "until Part 4" },
  { type: "cartons", title: "Cartons", note: "Unused cartons (CT-…).", until: "until Part 4" },
  { type: "groups", title: "Group boxes", note: "Corporate group boxes.", until: "until Part 2" },
];

/** QR size per format: 600 px is sharp at about 3 inches on A6; 220 px is enough for an A4 sticker. */
const qrFor = (format: Format) => (text: string) =>
  QRCode.toDataURL(text, { margin: 1, width: format === "a6" ? 600 : 220, errorCorrectionLevel: "M" });

export default async function KitLabelsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; group?: string; from?: string; to?: string; format?: string }>;
}) {
  await requireAdmin();
  const { type, group, from, to, format: formatParam } = await searchParams;
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No event found." />;

  const kind = KINDS.find((k) => k.type === type);
  if (!kind) return <KindList />;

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
    for (const f of await loadBibFolders(event.id)) labels.push(await folderLabel(f, qr));
  } else if (kind.type === "stockboxes") {
    for (const b of await loadWaitingStockBoxes(event.id)) labels.push(await stockBoxLabel(b, qr));
  } else if (kind.type === "bins") {
    // T-shirt size boxes. PACK is not a static bin: it prints below from its stock row (0044), only for an event
    // with corporate runners.
    for (const code of KIT_BIN_CODES) {
      if (code === "PACK") continue;
      labels.push({ code, title: code, lines: [`T-shirt size ${code.slice(3)}`, "Size box"], qr: await qr(code) });
    }
    // Bag boxes: one per desk (0037), and PACK for the corporate group boxes (0044, no desk).
    for (const b of (await loadStock(event.id)).filter((s) => s.kind === "bag")) {
      labels.push({
        code: b.code,
        title: b.code,
        lines: b.station
          ? [`Kit bags for desk ${b.station}`, "Scan once per bag at handover"]
          : ["Kit bags for corporate packing", "Scan once per bag into a group box"],
        qr: await qr(b.code),
      });
    }
  } else if (kind.type === "crates") {
    for (const c of await loadCrateLabels(event.id)) {
      labels.push({
        code: c.label,
        title: c.label,
        // Short lines: the A4 label prints at text-14 and truncates anything longer.
        lines: [`Desk ${c.station} pigeonhole`, c.size === "small" ? "Small: one runner" : "Large: group order"],
        qr: await qr(c.label),
      });
    }
  } else if (kind.type === "cartons") {
    // Unused cartons (0037), or one batch's code range.
    for (const c of await loadCartonLabels(event.id, from, to)) {
      labels.push({
        code: c.code,
        title: c.kind === "tshirt" ? `${c.qty} × T-shirt ${c.size}` : `${c.qty} × kit bag`,
        lines: [c.kind === "tshirt" ? `Goes into TS-${c.size}` : "Goes into a bag box", "Scan with the box at restock"],
        qr: await qr(c.code),
      });
    }
  } else if (kind.type === "groups") {
    const supabase = createServiceClient();
    const rows: { code: string; kit_group: string; box_no: number }[] = [];
    // Paged: a big event's boxes exceed PostgREST's 1000-row response cap.
    for (let page = 0; ; page += 1000) {
      let q = supabase
        .from("kit_boxes")
        .select("code, kit_group, box_no")
        .eq("event_id", event.id)
        .eq("kind", "group_box")
        .order("code")
        .range(page, page + 999);
      if (group) q = q.eq("kit_group", group);
      const { data } = await q;
      rows.push(...((data ?? []) as typeof rows));
      if (!data || data.length < 1000) break;
    }
    for (const r of rows) labels.push({ code: r.code, title: r.kit_group, lines: [`Box ${r.box_no}`], qr: await qr(r.code) });
  }

  // A4: bins, crates and cartons are scanned on the expo floor (bigger stickers, two to a row); the rest three to a row.
  const large = ["bins", "crates", "cartons", "locations", "zones", "folders", "stockboxes"].includes(kind.type);
  const other = format === "a6" ? "a4" : "a6";
  const keep = new URLSearchParams({ type: kind.type, format: other, ...(group ? { group } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) });

  return (
    <div>
      {format === "a6" && <style>{`@page { size: 4in 6in; margin: 0 } ${A6_LIST_CSS}`}</style>}
      {/* On-screen chrome only: the shell and this header are hidden in print; the labels below are what prints. */}
      <div className="print:hidden">
        <PageHeader
          title={`${kind.title} labels`}
          subtitle={
            <>
              {labels.length === 1 ? "1 label" : `${labels.length} labels`}.{" "}
              {format === "a6"
                ? "A6 (4 × 6 inch), one label per page: pick the label printer and 4 × 6 paper in the print dialog. "
                : "Print on A4 sticker sheets (turn headers and footers off in the print dialog). "}
              {kind.type === "cartons" && (from || to) ? `Cartons ${from ?? "…"} to ${to ?? "…"}. ` : ""}
              {kind.note}{" "}
              <Link href={`/admin/kit/labels?${keep.toString()}`} className="text-link underline decoration-dashed underline-offset-4">
                {other === "a6" ? "A6 labels instead" : "A4 sheet instead"}
              </Link>
              {" · "}
              <Link href="/admin/kit/labels" className="text-link underline decoration-dashed underline-offset-4">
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
                {/* A code (TS-M, A1-S) fits one big line; a name (a location, a BIB range, 25 × T-shirt M) wraps. */}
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
function KindList() {
  return (
    <div>
      <PageHeader
        title="Labels"
        subtitle={
          <>
            A4 sheets print many stickers at once; A6 labels print one per page on the 4 × 6 label printer. New stock boxes, and labels sent
            from Stock &amp; desks, print at the print station.{" "}
            <Link href="/admin/kit" className="text-link underline decoration-dashed underline-offset-4">
              Back to kit
            </Link>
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
                <Link href={`/admin/kit/labels?type=${k.type}&format=a4`} className={buttonClass({ variant: "outline", size: "sm" })}>
                  <Icon name="print" size={14} />
                  A4 sheet
                </Link>
                <Link href={`/admin/kit/labels?type=${k.type}&format=a6`} className={buttonClass({ variant: "outline", size: "sm" })}>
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
