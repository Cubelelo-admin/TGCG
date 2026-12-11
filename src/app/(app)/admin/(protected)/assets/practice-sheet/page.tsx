import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { Banner, Icon } from "@/components/ds";
import { qrSvg } from "@/lib/volunteer-app-qr";
import { PRACTICE_CODES } from "../../../../v/practice/practice-codes";
import PrintButton from "../../labels/PrintButton";

/**
 * The practice sheet (docs/v-practice-run-design.md section 3.3): one A4 page of the practice run's codes, as real QR
 * codes. A real desk or picker screen refuses every one of them on the phone. Follows Configuration: it only reads, so
 * View is enough. The admin shell is hidden in print (AdminShell.tsx), so only the sheet prints.
 */
export default async function PracticeSheetPage() {
  await requirePage("configuration");
  const { event } = await getAdminEvent();
  const codes = await Promise.all(
    PRACTICE_CODES.map(async (c) => ({
      ...c,
      svg: await qrSvg(c.code).catch((err) => {
        console.error("practice sheet QR failed", c.code, err);
        return null;
      }),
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

      <article className="mx-auto max-w-[720px] text-ink">
        <p className="text-12 font-bold uppercase tracking-wide text-[#B54708]">Practice only</p>
        <h1 className="mt-1 text-32 font-semibold">TGCG Crew practice sheet</h1>
        <p className="mt-1 text-14 text-ink-secondary">
          Open Practice run in the volunteer app and scan these with the camera. They do nothing at a real desk.
        </p>
        <p className="mt-1 text-14 text-ink-tertiary">{[event?.name, "Desk + Picker"].filter(Boolean).join(" · ")}</p>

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
            <li>Desk: pass → pigeonhole B4 → bag box → pass again.</li>
            <li>Picker: T-shirt M twice → B4, then the BIB bin → BIB 10234 → B4.</li>
            <li>Lay one sheet per table at the briefing, or show it on a laptop.</li>
          </ul>
        </section>
        <p className="mt-4 text-12 text-ink-tertiary">
          Every code starts with PRACTICE-. Scanned on a real screen, the phone says: &quot;That&apos;s a practice code:
          open Practice run from the menu.&quot;
        </p>
      </article>
    </div>
  );
}
