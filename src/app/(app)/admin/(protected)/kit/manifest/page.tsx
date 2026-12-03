import { requireAdmin } from "@/lib/admin-auth";
import { Fragment } from "react";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { loadManifest, wearsBib, type ManifestGroup, type ManifestRunner } from "@/lib/kit";
import { Banner, Card, EmptyState, PageHeader } from "@/components/ds";
import PrintButton from "../labels/PrintButton";

/*
 * Corporate box manifests (0041). Admin only: handover volunteers never see runner details.
 * Per company it prints the company list (goes in box 1, with a sign-off block) and one sheet per box
 * (goes inside that box when it is sealed). Every sheet starts on a new A4 page.
 */

const sheet =
  "break-inside-avoid rounded-8 border border-[#999] bg-[#fff] p-6 text-[#000] print:rounded-none print:border-0 print:p-0 print:break-after-page print:last:break-after-auto";
const th = "border-b border-[#000] px-2 py-1.5 text-left text-12 font-semibold";
const td = "border-b border-[#ccc] px-2 py-1.5 text-12";

const bibText = (r: ManifestRunner) => (wearsBib(r.bib) ? r.bib : r.bib === "SUPERHERO" ? "Child" : "-");

function CompanyList({ g, eventName }: { g: ManifestGroup; eventName: string }) {
  const runners = g.boxes.flatMap((b) => b.runners).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className={sheet}>
      <p className="text-12 text-[#525252]">{eventName} · company list</p>
      <h2 className="mt-1 text-24 font-semibold">{g.group}</h2>
      <p className="mt-1 text-14">
        {runners.length} runner{runners.length === 1 ? "" : "s"} in {g.boxes.length} box{g.boxes.length === 1 ? "" : "es"}.
        Find your name, then your box number.
      </p>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>Name</th>
            <th className={th}>BIB</th>
            <th className={th}>Category</th>
            <th className={th}>T-shirt</th>
            <th className={`${th} text-right`}>Box</th>
          </tr>
        </thead>
        <tbody>
          {runners.map((r, i) => (
            <tr key={i} className="break-inside-avoid">
              <td className={td}>{r.name}</td>
              <td className={`${td} font-mono`}>{bibText(r)}</td>
              <td className={td}>{r.category ?? "-"}</td>
              <td className={td}>{r.tshirt ?? "-"}</td>
              <td className={`${td} text-right font-semibold`}>{r.boxNo ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-8 grid grid-cols-2 gap-x-8 gap-y-6 break-inside-avoid text-14">
        {["Received by", "Mobile", "Signature", "Date"].map((f) => (
          <p key={f} className="border-b border-[#000] pb-1">
            {f}
          </p>
        ))}
      </div>
    </section>
  );
}

function BoxSheet({ g, box, eventName }: { g: ManifestGroup; box: ManifestGroup["boxes"][number]; eventName: string }) {
  const bibs = box.runners.filter((r) => wearsBib(r.bib)).length;
  return (
    <section className={sheet}>
      <p className="text-12 text-[#525252]">{eventName} · box sheet</p>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-24 font-semibold">{g.group}</h2>
        <p className="text-20 font-semibold">
          Box {box.boxNo} of {g.boxes.length}
        </p>
      </div>
      <p className="mt-1 font-mono text-14">{box.code}</p>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr>
            <th className={`${th} w-10`}>#</th>
            <th className={th}>BIB</th>
            <th className={th}>Name</th>
            <th className={th}>Category</th>
            <th className={th}>T-shirt</th>
          </tr>
        </thead>
        <tbody>
          {box.runners.map((r, i) => (
            <tr key={i} className="break-inside-avoid">
              <td className={td}>{i + 1}</td>
              <td className={`${td} font-mono`}>{bibText(r)}</td>
              <td className={td}>{r.name}</td>
              <td className={td}>{r.category ?? "-"}</td>
              <td className={td}>{r.tshirt ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-12">
        {box.runners.length} runner{box.runners.length === 1 ? "" : "s"} · {bibs} BIB{bibs === 1 ? "" : "s"}
      </p>
    </section>
  );
}

export default async function KitManifestPage({ searchParams }: { searchParams: Promise<{ group?: string }> }) {
  await requireAdmin();
  const { group } = await searchParams;
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No event found." />;

  const groups = await loadManifest(event.id, group);
  const sheets = groups.reduce((n, g) => n + 1 + g.boxes.length, 0);

  return (
    <div>
      {/* On-screen chrome only: the shell and this header are hidden in print, the sheets below are what prints. */}
      <div className="print:hidden">
        <PageHeader
          title={group ? `Box manifest: ${group}` : "Box manifests"}
          subtitle={
            <>
              {sheets} A4 page{sheets === 1 ? "" : "s"}: per company, the company list (put it in box 1) and one sheet per
              box (put it inside that box). Reprint after a size swap.{" "}
              <Link href="/admin/kit" className="text-link underline decoration-dashed underline-offset-4">
                Back to kit
              </Link>
            </>
          }
          actions={sheets > 0 ? <PrintButton /> : undefined}
        />
        {groups.length === 0 && (
          <Card>
            <EmptyState
              title={group ? "No boxes for this group yet: Generate boxes first." : "No corporate group boxes yet."}
            />
          </Card>
        )}
        {groups
          .filter((g) => g.unboxed > 0)
          .map((g) => (
            <div key={g.group} className="mb-3">
              <Banner tone="note">
                <span className="text-14">
                  {g.unboxed} paid corporate runner{g.unboxed === 1 ? "" : "s"} of {g.group}{" "}
                  {g.unboxed === 1 ? "is" : "are"} in no box yet and not on this manifest: run Generate boxes again.
                </span>
              </Banner>
            </div>
          ))}
      </div>

      <div className="mt-6 space-y-6 print:mt-0 print:space-y-0">
        {/* Flat list of sheets (no wrapper per group), so only the very last sheet skips its page break. */}
        {groups.map((g) => (
          <Fragment key={g.group}>
            <CompanyList g={g} eventName={event.name} />
            {g.boxes.map((b) => (
              <BoxSheet key={b.code} g={g} box={b} eventName={event.name} />
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
