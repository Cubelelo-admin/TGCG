import { Card, EmptyState, StatusPill } from "@/components/ds";
import { fmt } from "@/lib/corporate-shared";
import type { HandoverRow, HandoversPage } from "@/lib/corporate-page";
import { PlainTable, TD } from "../inventory/ui";
import { CHECKS, corporateHref, type CheckKey } from "./tabs";
import { OpenLink, SearchForm, SegmentLinks, plural } from "./ui";
import HandoverPanel from "./HandoverPanel";

type Filters = { check: CheckKey; q: string; part: string | null };

export function CheckPill({ check }: { check: HandoverRow["check"] }) {
  if (check === "otp") return <StatusPill tone="active">OTP</StatusPill>;
  if (check === "override") return <StatusPill tone="warning">Admin override</StatusPill>;
  return <StatusPill tone="pending">Not checked</StatusPill>;
}

/**
 * Handovers (spec 4.4): every part handed over at the handover desk (0048 and later), newest first; the part open on
 * the right with its photo, check, who handed it over and its boxes. Receivers by name only in the list.
 */
export default function HandoversTab({ data, filters }: { data: HandoversPage; filters: Filters }) {
  const { check, q } = filters;
  const t = data.totals;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <SegmentLinks
          label="Check"
          items={CHECKS.map((c) => ({
            key: c.key,
            label: c.label,
            count: data.counts[c.key],
            href: corporateHref("handovers", { check: c.key, q, part: filters.part }),
            on: c.key === check,
          }))}
        />
        <SearchForm q={q} placeholder="Company, order code or receiver" keep={{ tab: "handovers", check: check === "all" ? null : check }} />
      </div>
      <div className="-mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-12 text-ink-tertiary">
        <p className="min-w-0 flex-1">
          Every part handed over at the handover desk, newest first: {plural(t.parts, "part")} to {plural(t.companies, "company", "companies")},{" "}
          {plural(t.boxes, "box", "boxes")}. A part is every box of the order that was in its zone at the time. The last part marks the
          order&apos;s runners collected.
        </p>
        <span>Updated {data.updatedAt}</span>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Card className={data.open ? "lg:col-span-7" : "lg:col-span-12"}>
          {data.rows.length === 0 ? (
            <EmptyState title={t.parts ? "No handovers match." : "Nothing handed over yet."} />
          ) : (
            <PlainTable head={["When", "Company", "Part", "Boxes", "Receiver", "Check"]} right={[3]} min={660}>
              {data.rows.map((r) => {
                const selected = r.id === data.open?.id;
                return (
                  <tr key={r.id} className={selected ? "bg-surface-secondary" : undefined}>
                    <td className={`${TD} whitespace-nowrap`}>
                      <OpenLink href={corporateHref("handovers", { check, q, part: r.id })} selected={selected}>
                        {r.at}
                      </OpenLink>
                    </td>
                    <td className={TD}>
                      <span className="block">{r.company}</span>
                      <span className="text-12 text-ink-tertiary">{r.code}</span>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>{r.part}</td>
                    <td className={`${TD} text-right tabular-nums`}>{fmt(r.boxes)}</td>
                    <td className={TD}>{r.receiver}</td>
                    <td className={TD}>
                      <CheckPill check={r.check} />
                    </td>
                  </tr>
                );
              })}
            </PlainTable>
          )}
          <p className="mt-3 border-t border-line-secondary pt-3 text-12 text-ink-tertiary">
            {data.waiting.length > 0 ? `Waiting in a zone, not yet collected: ${data.waiting.join(", ")}.` : "No order is waiting in a zone."}
          </p>
        </Card>

        {data.open && (
          <div className="lg:sticky lg:top-[69px] lg:col-span-5">
            <HandoverPanel key={data.open.id} h={data.open} closeHref={corporateHref("handovers", { check, q })} />
          </div>
        )}
      </div>
    </div>
  );
}
