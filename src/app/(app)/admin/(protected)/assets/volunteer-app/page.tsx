import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { Banner, Icon } from "@/components/ds";
import { volunteerAppLabel, volunteerAppQrSvg, volunteerAppUrl } from "@/lib/volunteer-app-qr";
import PrintButton from "../../labels/PrintButton";

/**
 * A printable sheet for the volunteer desk: the volunteer app's QR code and how to install it.
 * The admin shell is hidden in print (AdminShell.tsx), so only the sheet prints. Follows Configuration (0058): it only
 * reads, so View is enough.
 */
export default async function VolunteerAppSheetPage() {
  await requirePage("configuration");
  const url = volunteerAppUrl();
  const label = volunteerAppLabel(url);
  const svg = await volunteerAppQrSvg(url).catch((err) => {
    console.error("volunteer app QR failed", err);
    return null;
  });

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

      <article className="mx-auto flex max-w-[560px] flex-col items-center text-center text-ink">
        <p className="text-14 font-medium uppercase tracking-wide text-ink-tertiary">LetsRun TGCG volunteers</p>
        <h1 className="mt-2 text-32 font-semibold">Get the volunteer app</h1>
        {svg ? (
          <div
            role="img"
            aria-label={`QR code for ${label}`}
            className="mt-8 w-[320px] [&_svg]:h-auto [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <div className="mt-8 w-full">
            <Banner tone="danger">The QR code couldn&apos;t be made. Open {label} instead.</Banner>
          </div>
        )}
        <p className="mt-4 text-24 font-semibold">{label}</p>

        <ol className="mt-8 w-full list-decimal space-y-3 pl-6 text-left text-16">
          <li>Scan the code with your phone camera and open the link.</li>
          <li>
            Install it: on Android tap <span className="font-medium">Install</span>; on iPhone tap{" "}
            <span className="font-medium">Share › Add to Home Screen</span>.
          </li>
          <li>Sign in with the user ID and PIN the organiser gives you, then choose your own PIN.</li>
          <li>Allow alerts when the app asks, so you hear about new tasks.</li>
        </ol>
      </article>
    </div>
  );
}
