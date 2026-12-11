import { Card, EmptyState, StatusPill } from "@/components/ds";
import { fmt } from "@/lib/corporate-shared";
import { COMPANIES_PAGE, type CompaniesPage, type CompanyRow } from "@/lib/corporate-page";
import { PlainTable, TD } from "../inventory/ui";
import { ORDER_PILL, SHOWS, corporateHref, type ShowKey } from "./tabs";
import { OpenLink, PageLink, SearchForm, SegmentLinks, orderStatusText } from "./ui";
import CompanyPanel from "./CompanyPanel";

type Filters = { show: ShowKey; q: string; page: number; company: string | null };

/**
 * Companies (spec 4.2): the old Kit page's Groups (by POC) table as master-detail. Least ready first, 50 a page; the
 * company open on the right with its channel, order or Create order preview, receivers, override code and parts.
 */
export default function CompaniesTab({
  eventId,
  data,
  filters,
  readOnly = false,
}: {
  eventId: string;
  data: CompaniesPage;
  filters: Filters;
  /** View on Corporate (0058): the panel without its writes. */
  readOnly?: boolean;
}) {
  const base = { show: filters.show, q: filters.q };
  const from = data.total === 0 ? 0 : (data.page - 1) * COMPANIES_PAGE + 1;
  const to = Math.min(data.page * COMPANIES_PAGE, data.total);
  const pageHref = (p: number) => corporateHref("companies", { ...base, page: p, company: filters.company });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <SegmentLinks
          label="Show"
          items={SHOWS.map((s) => ({
            key: s.key,
            label: s.label,
            count: data.counts[s.key],
            href: corporateHref("companies", { show: s.key, q: filters.q, company: filters.company }),
            on: s.key === filters.show,
          }))}
        />
        <SearchForm
          q={filters.q}
          placeholder="Company (POC name)"
          keep={{ tab: "companies", show: filters.show === "all" ? null : filters.show }}
        />
      </div>
      <div className="-mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-12 text-ink-tertiary">
        <p className="min-w-0 flex-1">
          A company is a POC group. Make it corporate, then Create order to pack its runners&apos; kits for day 0. Once it has
          an order, its runners are locked and its channel can&apos;t change. Runners with no POC collect at the Expo.
        </p>
        <span>Updated {data.updatedAt}</span>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Card className={data.open ? "lg:col-span-7" : "lg:col-span-12"}>
          {data.rows.length === 0 ? (
            <EmptyState title="No companies match." />
          ) : (
            <>
              <PlainTable head={["Company", "Paid", "Channel", "Order", "Receivers"]} right={[1]} min={640}>
                {data.rows.map((r) => (
                  <Row
                    key={r.name}
                    r={r}
                    selected={r.name === data.open?.name}
                    href={corporateHref("companies", { ...base, page: data.page, company: r.name })}
                  />
                ))}
              </PlainTable>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line-secondary pt-3">
                <span className="text-12 text-ink-tertiary">
                  {fmt(from)}–{fmt(to)} of {fmt(data.total)} · least ready first · page {data.page} of {data.pages}
                </span>
                <div className="flex gap-1.5">
                  <PageLink href={data.page > 1 ? pageHref(data.page - 1) : null}>Previous</PageLink>
                  <PageLink href={data.page < data.pages ? pageHref(data.page + 1) : null}>Next</PageLink>
                </div>
              </div>
            </>
          )}
        </Card>

        {data.open && (
          <div className="lg:sticky lg:top-[69px] lg:col-span-5">
            <CompanyPanel
              key={data.open.name}
              eventId={eventId}
              c={data.open}
              readOnly={readOnly}
              closeHref={corporateHref("companies", { ...base, page: data.page })}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ r, selected, href }: { r: CompanyRow; selected: boolean; href: string }) {
  const corporate = r.corporate > 0;
  return (
    <tr className={selected ? "bg-surface-secondary" : undefined}>
      <td className={TD}>
        <OpenLink href={href} selected={selected}>
          {r.name}
        </OpenLink>
      </td>
      <td className={`${TD} text-right tabular-nums`}>{fmt(r.paid)}</td>
      <td className={TD}>
        <StatusPill tone={corporate ? "info" : "pending"}>{corporate ? "Corporate" : "Expo"}</StatusPill>
      </td>
      <td className={TD}>
        {!corporate ? (
          <span className="text-ink-tertiary">—</span>
        ) : r.order ? (
          <StatusPill tone={ORDER_PILL[r.order.status]}>
            {r.order.code} · {orderStatusText(r.order)}
          </StatusPill>
        ) : (
          <StatusPill tone="expired">No order</StatusPill>
        )}
      </td>
      <td className={TD}>
        {!corporate ? (
          <span className="text-ink-tertiary">—</span>
        ) : r.receivers.length === 0 ? (
          <span className="text-[#B42318]">None</span>
        ) : (
          `${r.receivers.length} of 3`
        )}
      </td>
    </tr>
  );
}
