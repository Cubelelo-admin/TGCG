import Link from "next/link";
import { Card, EmptyState, KpiCard, StatusPill } from "@/components/ds";
import { CORP_ITEM_NAME, fmt } from "@/lib/corporate-shared";
import type { CorpOverview, OverviewCompany } from "@/lib/corporate-page";
import { PlainTable, TD } from "../inventory/ui";
import { ORDER_PILL, corporateHref } from "./tabs";
import { Bar, ShortsBanner, orderStatusText, plural } from "./ui";

const n = fmt;
const SHOWN = 8;
const RED = "text-[#B42318]";

/**
 * Overview (spec 4.1): the figures, packing by item, what is still open before day 0, and each corporate company,
 * least ready first. Server-rendered, links only. Companies, codes and counts: no runner names or mobiles.
 */
export default function OverviewTab({ o, boardLink = true }: { o: CorpOverview; /** Floor board open to this user (0058). */ boardLink?: boolean }) {
  const noOrder = o.companies - o.withOrder;
  return (
    <div className="flex flex-col gap-4">
      <ShortsBanner shorts={o.shorts} href={corporateHref("orders")} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          tone="bordered"
          label="Corporate runners (paid)"
          value={n(o.runners)}
          caption={`${plural(o.companies, "company", "companies")} · ${n(o.heroes)} SUPERHERO runners included`}
        />
        <KpiCard
          tone="bordered"
          label="Orders made"
          value={`${n(o.withOrder)} of ${n(o.companies)}`}
          caption={`${plural(noOrder, "company", "companies")} ${noOrder === 1 ? "has" : "have"} no order yet`}
        />
        <KpiCard
          tone="orange"
          label="Ready for handover"
          value={n(o.ready)}
          caption={`${n(o.packing)} still packing · ${o.packedPct}% of items packed`}
        />
        <KpiCard
          tone="green"
          label="Handed over"
          value={plural(o.handedCompanies, "company", "companies")}
          caption={`${n(o.boxesHanded)} of ${plural(o.boxesTotal, "box", "boxes")} · ${n(o.runnersCollected)} runners collected`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card
          title="Packing by item"
          className="lg:col-span-8"
          actions={<span className="text-12 text-ink-tertiary">Updated {o.updatedAt}</span>}
        >
          <p className="-mt-3 mb-3 text-12 text-ink-tertiary">
            Every order not yet handed over. Grey = packed, green = dropped in the company&apos;s zone.
          </p>
          {o.items.length === 0 ? (
            <EmptyState title="Nothing to pack: no order is open." />
          ) : (
            <ul className="flex flex-col">
              {o.items.map((i) => (
                <li
                  key={i.item}
                  className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-x-4 gap-y-1 border-t border-line-secondary py-2 first:border-0 sm:grid-cols-[130px_minmax(0,1fr)_auto]"
                >
                  <span className="text-14 font-medium text-ink">{CORP_ITEM_NAME[i.item]}</span>
                  <Bar due={i.due} packed={i.packed} dropped={i.dropped} />
                  <span className="col-span-2 whitespace-nowrap text-right text-12 tabular-nums text-ink-tertiary sm:col-span-1">
                    <span className="text-14 text-ink">{n(i.packed)}</span> of {n(i.due)} packed · {n(i.dropped)} dropped
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-12 text-ink-tertiary">
            Who is packing what, live: the{" "}
            {boardLink ? (
              <Link href="/admin/kit/floor?board=corporate" className="text-link underline decoration-dashed underline-offset-4">
                Corporate board
              </Link>
            ) : (
              "Corporate board"
            )}
            .
          </p>
        </Card>

        <Card
          title="Ready for day 0"
          className="lg:col-span-4"
          actions={
            o.checks.length > 0 ? (
              <span className="rounded-full bg-tint-orange px-[7px] py-px text-[11px] font-semibold text-on-tint-orange">
                {o.checks.length} open
              </span>
            ) : undefined
          }
        >
          {o.checks.length > 0 ? (
            <>
              <p className="-mt-3 mb-2 text-12 text-ink-tertiary">Only what is still open. Each line opens where it is fixed.</p>
              <ul className="flex flex-col">
                {o.checks.map((c) => (
                  <li key={c.key} className="border-t border-line-secondary">
                    <Link href={c.href} className="group flex items-start gap-2.5 py-2.5 text-ink">
                      <span
                        aria-hidden="true"
                        className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-tint-orange text-12 font-semibold text-on-tint-orange"
                      >
                        !
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-14 font-medium group-hover:underline group-hover:underline-offset-2">{c.title}</span>
                        <span className="block text-12 text-on-tint-orange">{c.text}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-12 text-link">{c.go}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-tint-green text-20 font-semibold text-on-tint-green">
                ✓
              </span>
              <p className="text-16 font-semibold text-ink">All set up</p>
              <p className="text-12 text-ink-tertiary">
                Every company has an order and receivers, no runner blocks an order, no short is open and every task has a picker.
              </p>
            </div>
          )}
        </Card>
      </div>

      <Card
        title="By company"
        actions={
          <span className="text-12 text-ink-tertiary">
            Least ready first · {Math.min(SHOWN, o.byCompany.length)} of {o.byCompany.length} shown ·{" "}
            <Link href={corporateHref("companies", { show: "corporate" })} className="text-link underline decoration-dashed underline-offset-4">
              All on Companies
            </Link>
          </span>
        }
      >
        {o.byCompany.length === 0 ? (
          <EmptyState title="No corporate company yet." />
        ) : (
          <PlainTable head={["Company", "Runners", "Order", "Packed", "Boxes handed over", "Not in order", "Receivers"]} right={[1, 4, 5]} min={900}>
            {o.byCompany.slice(0, SHOWN).map((c) => (
              <CompanyRow key={c.name} c={c} />
            ))}
          </PlainTable>
        )}
        <p className="mt-3 border-t border-line-secondary pt-3 text-12 text-ink-tertiary">
          Not in order = paid after the order was made: they collect at the Expo. No runner names on this tab.
        </p>
      </Card>
    </div>
  );
}

function CompanyRow({ c }: { c: OverviewCompany }) {
  return (
    <tr>
      <th scope="row" className={`${TD} text-left font-medium`}>
        <Link href={corporateHref("companies", { company: c.name })} className="hover:underline hover:underline-offset-2">
          {c.name}
        </Link>
      </th>
      <td className={`${TD} text-right tabular-nums`}>{n(c.runners)}</td>
      <td className={TD}>
        {c.order ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">{c.order.code}</span>
            <StatusPill tone={ORDER_PILL[c.order.status]}>{orderStatusText(c.order)}</StatusPill>
            {c.order.packFirst !== null && <StatusPill tone="info">Pack first · {c.order.packFirst}</StatusPill>}
          </span>
        ) : (
          <StatusPill tone={c.blocked ? "expired" : "pending"}>No order</StatusPill>
        )}
      </td>
      <td className={`${TD} w-[20%]`}>
        {c.blocked ? (
          <span className={`text-12 ${RED}`}>{c.blocked}</span>
        ) : c.packed === null ? (
          <span className="text-ink-tertiary">—</span>
        ) : (
          <div className="flex items-center gap-2">
            <span className="h-2 flex-1 overflow-hidden rounded-4 bg-surface-tertiary">
              <span
                className={`block h-full ${c.order?.status === "picking" ? "bg-[#98A2B3]" : "bg-[#079455]"}`}
                style={{ width: `${c.order?.status === "picking" ? c.packed : 100}%` }}
              />
            </span>
            <span className="w-9 text-right text-12 tabular-nums text-ink-tertiary">{c.order?.status === "picking" ? c.packed : 100}%</span>
          </div>
        )}
      </td>
      <td className={`${TD} text-right tabular-nums`}>{c.boxes ? `${n(c.boxes.handedOver)} of ${n(c.boxes.total)}` : "—"}</td>
      <td className={`${TD} text-right tabular-nums`}>{c.late === null ? "—" : n(c.late)}</td>
      <td className={TD}>{c.receivers === 0 ? <span className={RED}>None</span> : n(c.receivers)}</td>
    </tr>
  );
}
