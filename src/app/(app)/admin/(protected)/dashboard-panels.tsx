"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  BarChart,
  CHART_COLORS,
  CHART_OTHER,
  DonutChart,
  InfoHint,
  ViewToggle,
  type BarDatum,
  type ChartTableView,
} from "@/components/ds";
import type { PaymentStatus } from "@/lib/admin-data";
import {
  CategoryTable,
  PocTable,
  StatusTable,
  capitalize,
  formatInrSigned,
  pct,
  pocRegistrationsHref,
  registrationsStatusHref,
  type CategoryRow,
  type PocRow,
  type StatusRow,
} from "./dashboard-tables";

const inr = (n: number) => n.toLocaleString("en-IN");

/** Dashboard chart card: a fixed 440 px so the three charts line up; the body scrolls inside the card. */
function ChartCard({
  label,
  title,
  subtitle,
  actions,
  className = "",
  children,
}: {
  label: string;
  title: ReactNode;
  subtitle: string;
  actions: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className={`flex h-[440px] min-w-0 flex-col rounded-8 bg-white p-5 shadow-card ${className}`}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-18 font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 text-12 text-ink-tertiary">{subtitle}</p>
        </div>
        <div className="shrink-0">{actions}</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

/**
 * By Category card with a Pie | Table toggle (opens on Pie): each category's share of tickets, largest first.
 * The donut leaves out categories with no sales and shows at most 8 slices (top 7 + Others); the table lists all.
 */
export function CategoryPanel({ rows, className = "" }: { rows: CategoryRow[]; className?: string }) {
  const [view, setView] = useState<ChartTableView>("pie");
  const sorted = [...rows].sort((a, b) => (b.sold_count ?? 0) - (a.sold_count ?? 0));
  const total = sorted.reduce((sum, c) => sum + (c.sold_count ?? 0), 0);
  const withSales = sorted.filter((c) => (c.sold_count ?? 0) > 0);
  const data: BarDatum[] = withSales.map((c) => ({ label: c.name, value: c.sold_count ?? 0 }));
  return (
    <ChartCard
      label="By category"
      title="By Category"
      subtitle={`${inr(total)} tickets · ${withSales.length} ${withSales.length === 1 ? "category" : "categories"}`}
      className={className}
      actions={<ViewToggle value={view} onChange={setView} ariaLabel="By category view" views={["pie", "table"]} />}
    >
      {view === "pie" ? (
        <DonutChart
          data={data}
          maxSlots={8}
          diameter={140}
          totalLabel="tickets"
          ariaLabel="Share of tickets by category"
          emptyLabel="No tickets sold yet"
        />
      ) : (
        <CategoryTable rows={sorted} total={total} />
      )}
    </ChartCard>
  );
}

const STATUS_COLORS: Record<PaymentStatus, string> = {
  paid: "#079455",
  pending: CHART_COLORS.orange,
  failed: "#D92D20",
  refunded: CHART_OTHER,
  cancelled: CHART_OTHER,
};

/**
 * By Status card with a Chart | Table toggle (opens on Chart): every registration of the event by payment status,
 * each linking to the registrations list with that status. `otherPaid` = paid Other Registrations (₹0), which the
 * Paid Registrations KPI leaves out, so the Paid bar says so.
 */
export function StatusPanel({
  counts,
  otherPaid,
  className = "",
}: {
  counts: StatusRow[];
  otherPaid: number;
  className?: string;
}) {
  const [view, setView] = useState<ChartTableView>("chart");
  const total = counts.reduce((sum, s) => sum + s.count, 0);
  const count = (status: PaymentStatus) => counts.find((s) => s.status === status)?.count ?? 0;
  const pending = count("pending");
  const failed = count("failed");
  const data: BarDatum[] = counts.map((s) => {
    const share = pct(s.count, total);
    return {
      label: capitalize(s.status),
      value: s.count,
      caption:
        s.status === "paid" && otherPaid > 0
          ? `${share} · incl. ${inr(otherPaid)} Other registrations (₹0)`
          : share,
      color: STATUS_COLORS[s.status],
      href: registrationsStatusHref(s.status),
    };
  });
  return (
    <ChartCard
      label="By status"
      title="By Status"
      subtitle={`${inr(total)} registrations, paid or not`}
      className={className}
      actions={<ViewToggle value={view} onChange={setView} ariaLabel="By status view" />}
    >
      {view === "chart" ? (
        <div className="flex flex-col gap-4">
          <BarChart data={data} ariaLabel="Registrations by payment status" emptyLabel="No registrations yet" />
          {pending + failed > 0 && (
            <div className="rounded-8 bg-tint-orange px-3 py-2.5">
              <p className="text-14 font-medium text-ink">{inr(pending + failed)} started but haven&rsquo;t paid</p>
              <p className="mt-0.5 text-12 text-ink-secondary">
                {inr(pending)} pending, {inr(failed)} failed. Open them to follow up, or mark one paid when the money
                came another way.
              </p>
              <Link
                href={registrationsStatusHref("pending")}
                className="mt-1.5 inline-block text-12 text-link hover:underline"
              >
                Open pending registrations
              </Link>
            </div>
          )}
        </div>
      ) : (
        <StatusTable rows={counts} total={total} />
      )}
    </ChartCard>
  );
}

/**
 * By Group POC card with a Chart | Table toggle (defaults to Chart).
 * The chart shows the top 10 POCs by amount (all 11 when there are exactly 11) and one grey "Others" bar for the
 * rest, scaled with the others; it switches to the table, which lists every POC. Each POC bar links to that POC's
 * registrations, like the table. Bars are orange because this money is part of the orange "Collected directly"
 * total. A POC's net can be negative (category-change refunds): the bar is then empty, so the row says so.
 */
export function PocPanel({ rows, className = "" }: { rows: PocRow[]; className?: string }) {
  const [view, setView] = useState<ChartTableView>("chart");
  const sorted = [...rows].sort((a, b) => b.amount - a.amount);
  const top = sorted.length <= 11 ? sorted : sorted.slice(0, 10);
  const rest = sorted.slice(top.length);
  const totalAmount = sorted.reduce((sum, p) => sum + p.amount, 0);
  const data: BarDatum[] = top.map((p) => {
    const regs = `${inr(p.count)} ${p.count === 1 ? "registration" : "registrations"}`;
    return {
      label: p.pocName,
      value: p.amount,
      display: formatInrSigned(p.amount),
      caption: p.amount < 0 ? `${regs} · net refund` : regs,
      href: pocRegistrationsHref(p.pocName),
    };
  });
  if (rest.length > 0) {
    const restAmount = rest.reduce((sum, p) => sum + p.amount, 0);
    data.push({
      label: "Others",
      value: restAmount,
      display: formatInrSigned(restAmount),
      caption: `${rest.length} more POCs · see the table`,
      color: CHART_OTHER,
      onClick: () => setView("table"),
    });
  }
  return (
    <ChartCard
      label="By group POC"
      title={
        <span className="flex items-center gap-1">
          By Group POC
          <InfoHint text="Bulk-imported registrations and category-change differences, grouped by the POC responsible for collecting the money." />
        </span>
      }
      subtitle={`${formatInrSigned(totalAmount)} · ${sorted.length} ${sorted.length === 1 ? "POC" : "POCs"}`}
      className={className}
      actions={<ViewToggle value={view} onChange={setView} ariaLabel="By group POC view" />}
    >
      {view === "chart" ? (
        <BarChart data={data} color={CHART_COLORS.orange} ariaLabel="Amount per group POC" emptyLabel="No POC totals" />
      ) : (
        <>
          <PocTable rows={sorted} />
          <p className="mt-2 text-12 text-ink-tertiary">
            All {sorted.length} {sorted.length === 1 ? "POC" : "POCs"}, largest first.
          </p>
        </>
      )}
    </ChartCard>
  );
}
