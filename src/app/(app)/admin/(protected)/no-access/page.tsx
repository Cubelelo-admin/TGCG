import { Fragment } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass, Card, Icon } from "@/components/ds";
import { requireDashboard } from "@/lib/admin-auth";
import { levelName, openPages, pageMode, PAGES, parsePageKey } from "@/lib/access";

/**
 * A page the level can't open (an old link, a bookmark; spec 4.4.3, choice V). Inside the shell, so the sidebar
 * stays. Loads nothing of the page. If the level can open it now (a stale link), it goes there.
 */
export default async function NoAccessPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const session = await requireDashboard();
  const raw = (await searchParams).page;
  const page = parsePageKey(Array.isArray(raw) ? raw[0] : raw);
  if (page && pageMode(session, page) !== "none") redirect(PAGES[page].href);
  const pages = openPages(session);
  if (pages.length === 0) redirect("/admin/denied");
  const first = pages[0];
  return (
    <Card>
      <div className="mx-auto flex max-w-[460px] flex-col items-center gap-2.5 py-8 text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-tint-red text-on-tint-red">
          <Icon name="lock" size={20} />
        </span>
        <h1 className="text-20 font-semibold text-ink">No access to {page ? PAGES[page].label : "this page"}</h1>
        <p className="text-14 text-ink-tertiary">
          Your level, <span className="font-medium text-ink">{levelName(session)}</span>, can&apos;t open this page. An admin
          can change that in Configuration → Access.
        </p>
        <Link href={PAGES[first].href} className={buttonClass({ variant: "dark" })}>
          Go to {PAGES[first].label}
        </Link>
        <div className="mt-1.5 w-full border-t border-line-secondary pt-3">
          <p className="text-12 text-ink-tertiary">Pages you can open</p>
          <p className="mt-1.5 text-14 leading-[1.8]">
            {pages.map((p, i) => (
              <Fragment key={p}>
                {i > 0 && <span className="text-ink-tertiary"> · </span>}
                <Link href={PAGES[p].href} className="text-link hover:underline">
                  {PAGES[p].label}
                </Link>
              </Fragment>
            ))}
          </p>
        </div>
      </div>
    </Card>
  );
}
