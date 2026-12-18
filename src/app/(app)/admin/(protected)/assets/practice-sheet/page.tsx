import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Banner, Icon } from "@/components/ds";
import { shippedSheetPages, type SheetPage } from "@/lib/practice-shared";
import { qrSvg } from "@/lib/volunteer-app-qr";
import { codesFor } from "../../../../v/practice/practice-codes";
import PrintButton from "../../labels/PrintButton";

const LAY = "Lay one sheet per table at the briefing, or show it on a laptop.";
const SCAN = "Open Practice run in the volunteer app and scan these. They do nothing at a real desk.";

/** Each page's words (Part 2 spec 3.3; choice K). desk is Part 1's page, unchanged. */
const PAGE: Record<SheetPage, { title: string; lead: string; tag: string; how: string[] }> = {
  desk: {
    title: "TGCG Crew practice sheet",
    lead: "Open Practice run in the volunteer app and scan these with the camera. They do nothing at a real desk.",
    tag: "Desk + Picker",
    how: [
      "Desk: pass → pigeonhole B-4 → kit QR DESK-KIT → pass again.",
      "Picker: T-shirt M twice → B-4, then the BIB file FC-3 → BIB 10234 → B-4.",
      LAY,
    ],
  },
  handover: {
    title: "Practice sheet · Handover",
    lead: SCAN,
    tag: "Handover",
    how: ["Handover: both boxes, then the receiver's WhatsApp code shows on screen. The photo never leaves the phone.", LAY],
  },
  restock: {
    title: "Practice sheet · Restock",
    lead: SCAN,
    tag: "Restock",
    how: ["Restock: box → type 20 → Refill. Then the BIB file's label.", LAY],
  },
  inbound: {
    title: "Practice sheet · Inbound",
    lead: SCAN,
    tag: "Inbound",
    how: ["Inbound: Fill a file: FA-1 → BIB 42001 → BIB 42100 → BIB-1. Then the new box → TSHIRT-M.", LAY],
  },
  kits: {
    title: "Practice sheet · Kits",
    lead: SCAN,
    tag: "Kits",
    how: ["Kits: the Retail bottle box WB-3 for the kit build, then kit box KIT-1 → KIT.", LAY],
  },
};

/**
 * The practice sheet (docs/v-practice-run-design.md 3.3; Part 2 spec 3.3): one A4 page per role whose practice has
 * shipped, each with its codes as real QR codes. ?role=desk|handover|restock|inbound|kits draws that page alone; none (or
 * an unknown one) draws every shipped page, one per sheet of paper. A real screen refuses every code on the phone.
 * Follows Configuration: it only reads, so View is enough. The admin shell is hidden in print (AdminShell.tsx).
 */
export default async function PracticeSheetPage({ searchParams }: { searchParams: Promise<{ role?: string | string[] }> }) {
  await requirePage("configuration");
  const [{ event }, { role }] = await Promise.all([getAdminEvent(), searchParams]);
  const shipped = shippedSheetPages();
  const one = shipped.filter((p) => p.page === role);
  const pages = one.length > 0 ? one : shipped;
  const drawn = await Promise.all(
    pages.map(async (p) => ({
      page: p.page,
      codes: await Promise.all(
        codesFor(p.page).map(async (c) => ({
          ...c,
          svg: await qrSvg(c.code).catch((err) => {
            console.error("practice sheet QR failed", c.code, err);
            return null;
          }),
        }))
      ),
    }))
  );

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={{ pathname: "/admin/assets", query: { tab: "volunteers" } }}
          className="inline-flex items-center gap-1 text-14 text-ink-tertiary hover:text-ink"
        >
          <Icon name="chevronLeft" size={16} />
          Volunteers
        </Link>
        <PrintButton />
      </div>

      {drawn.map(({ page, codes }) => {
        const t = PAGE[page];
        return (
          <article key={page} className="mx-auto mb-12 max-w-[720px] break-after-page text-ink last:mb-0 last:break-after-auto">
            <p className="text-12 font-bold uppercase tracking-wide text-[#B54708]">Practice only</p>
            <h1 className="mt-1 text-32 font-semibold">{t.title}</h1>
            <p className="mt-1 text-14 text-ink-secondary">{t.lead}</p>
            <p className="mt-1 text-14 text-ink-tertiary">{[event?.name, t.tag].filter(Boolean).join(" · ")}</p>

            <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 print:grid-cols-3">
              {codes.map((c) => (
                <li key={c.code} className="flex break-inside-avoid flex-col items-center rounded-12 border border-line p-3 text-center">
                  {c.svg ? (
                    <div
                      role="img"
                      aria-label={`QR code ${c.code}`}
                      className="w-[150px] max-w-full [&_svg]:h-auto [&_svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: c.svg }}
                    />
                  ) : (
                    <Banner tone="danger">The QR code couldn&apos;t be made.</Banner>
                  )}
                  <p className="mt-2 text-12 font-semibold uppercase tracking-wide text-ink-tertiary">{c.kind}</p>
                  <p className="text-16 font-semibold">{c.name}</p>
                  <p className="mt-1 text-12 text-ink-secondary">{c.use}</p>
                  <p className="mt-1 break-all text-12 text-ink-tertiary">{c.code}</p>
                </li>
              ))}
            </ul>

            <section className="mt-6 break-inside-avoid rounded-12 bg-surface-tertiary p-4 text-14">
              <p className="font-semibold">How to use it</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {t.how.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
            <p className="mt-4 text-12 text-ink-tertiary">
              Every code starts with PRACTICE-. Scanned on a real screen, the phone says: &quot;That&apos;s a practice code:
              open Practice run from the menu.&quot;
            </p>
          </article>
        );
      })}
    </div>
  );
}
