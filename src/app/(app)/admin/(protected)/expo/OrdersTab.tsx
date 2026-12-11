import Link from "next/link";
import { Card, EmptyState, StatusPill, buttonClass } from "@/components/ds";
import type { ExpoOrderDetail, ExpoOrderRow, ExpoOrdersPage } from "@/lib/expo-page";
import { PlainTable, TD } from "../inventory/ui";
import { STATUS_PILL, expoHref } from "./tabs";
import OrderFilters, { type OrderFilterValues } from "./OrderFilters";
import OrderPanel from "./OrderPanel";

/** "61790, 61791, 61792" and "+2" past three. */
function bibText(bibs: string[]): string {
  const shown = bibs.slice(0, 3).join(", ");
  return bibs.length > 3 ? `${shown} +${bibs.length - 3}` : shown;
}

/**
 * Orders (spec 4.2, choice H): every expo order of the event, filtered on the server (status, search, desk), 50 a page,
 * newest first; the open order on the right. Order codes, desks, BIBs and categories: no runner names or mobiles.
 */
export default function OrdersTab({
  eventId,
  page,
  open,
  filters,
  readOnly = false,
  floorLink = true,
}: {
  eventId: string;
  page: ExpoOrdersPage;
  open: ExpoOrderDetail | null;
  filters: OrderFilterValues;
  /** View on Expo (0058): the order panel without Cancel order. */
  readOnly?: boolean;
  /** The level opens the Floor board. */
  floorLink?: boolean;
}) {
  const base = { status: filters.status, q: filters.q, desk: filters.desk };
  const here = { ...base, page: page.page };
  const pageHref = (p: number) => expoHref("orders", { ...base, page: p, order: open?.id });
  const first = page.total === 0 ? 0 : (page.page - 1) * 50 + 1;
  const last = Math.min(page.page * 50, page.total);

  return (
    <div className="flex flex-col gap-4">
      <OrderFilters filters={filters} counts={page.counts} desks={page.desks} />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Card className={open ? "lg:col-span-8" : "lg:col-span-12"}>
          {page.rows.length === 0 ? (
            <EmptyState title="No orders match." />
          ) : (
            <>
              <PlainTable head={["Order", "Desk", "Runners", "Kit", "Status", "Made", "Pass to handover"]} right={[5, 6]} min={760}>
                {page.rows.map((r) => (
                  <Row key={r.id} r={r} selected={r.id === open?.id} href={expoHref("orders", { ...here, order: r.id })} />
                ))}
              </PlainTable>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line-secondary pt-3">
                <span className="text-12 text-ink-tertiary">
                  {first.toLocaleString("en-IN")}–{last.toLocaleString("en-IN")} of {page.total.toLocaleString("en-IN")} · newest
                  first · page {page.page} of {page.pages}
                </span>
                <div className="flex gap-1.5">
                  <PageLink href={page.page > 1 ? pageHref(page.page - 1) : null}>Previous</PageLink>
                  <PageLink href={page.page < page.pages ? pageHref(page.page + 1) : null}>Next</PageLink>
                </div>
              </div>
            </>
          )}
        </Card>

        {open && (
          <div className="lg:sticky lg:top-[69px] lg:col-span-4">
            <OrderPanel
              key={open.id}
              eventId={eventId}
              order={open}
              closeHref={expoHref("orders", here)}
              readOnly={readOnly}
              floorLink={floorLink}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ r, selected, href }: { r: ExpoOrderRow; selected: boolean; href: string }) {
  const pill = STATUS_PILL[r.status];
  return (
    <tr className={selected ? "bg-surface-secondary" : undefined}>
      <td className={TD}>
        <Link
          href={href}
          scroll={false}
          aria-current={selected ? "true" : undefined}
          className="font-semibold text-link underline decoration-dashed underline-offset-4 hover:text-ink"
        >
          {r.code}
        </Link>
      </td>
      <td className={`${TD} whitespace-nowrap`}>{r.hole ? `${r.station} · ${r.hole}` : r.station}</td>
      <td className={TD}>
        <span className="block">
          {r.runners} {r.runners === 1 ? "runner" : "runners"}
        </span>
        {r.bibs.length > 0 && <span className="text-12 text-ink-tertiary">BIB {bibText(r.bibs)}</span>}
      </td>
      <td className={TD}>{r.kit}</td>
      <td className={TD}>
        <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
      </td>
      <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{r.madeAt}</td>
      <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{r.toHandover}</td>
    </tr>
  );
}

function PageLink({ href, children }: { href: string | null; children: string }) {
  if (!href) {
    return (
      <span aria-disabled="true" className={buttonClass({ size: "sm", className: "pointer-events-none opacity-50" })}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} className={buttonClass({ size: "sm" })}>
      {children}
    </Link>
  );
}
