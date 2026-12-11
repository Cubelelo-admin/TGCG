import { requirePage } from "@/lib/admin-auth";
import { canEdit, canOpen } from "@/lib/access";
import Link from "next/link";
import type { ReactNode } from "react";
import { getAdminEvent } from "@/lib/admin-event";
import { getDashboardStats } from "@/lib/admin-data";
import { getRaceCategories } from "@/lib/catalog";
import RaceCategoriesCard from "./RaceCategoriesCard";
import { Card, EmptyState, Icon, KpiCard, KpiRow, PageHeader } from "@/components/ds";
import { CategoryPanel, PocPanel, StatusPanel } from "./dashboard-panels";
import { ViewTitle } from "./view-only";

export default async function AdminDashboardPage() {
  // A level with No access to the Dashboard lands on its first page (spec 4.4.2).
  const { session, readOnly, contact } = await requirePage("dashboard", { landing: true });
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <div>
        <PageHeader title={<ViewTitle title="Dashboard" readOnly={readOnly} />} />
        <Card>
          <EmptyState title="No active event found." />
        </Card>
      </div>
    );
  }

  // Active categories plus the hidden ones (child and Other) for the Race categories card.
  const [stats, categories] = await Promise.all([getDashboardStats(event.id), getRaceCategories(event.id)]);
  const { totals } = stats;
  // POC names are runner contact details (choice I): the POC panel goes when they're off.
  const hasPoc = contact && stats.pocTotals.length > 0;
  const directCard = (
    <KpiCard
      tone="orange"
      label={
        <span className="flex w-full items-center justify-between gap-2">
          Collected directly (not Razorpay)
          <Icon name="chevronRight" size={16} className="shrink-0 text-ink-muted group-hover:text-ink" />
        </span>
      }
      value={`₹${totals.direct.amount.toLocaleString("en-IN")}`}
      caption={`${totals.direct.count.toLocaleString("en-IN")} paid · see breakup`}
    />
  );

  return (
    <div>
      <PageHeader
        title={<ViewTitle title={event.name} readOnly={readOnly} />}
        subtitle="Registrations, collections and kit sizes for this event"
      />

      <KpiRow>
        <KpiSlot>
          <KpiCard
            tone="green"
            label="Paid Registrations"
            value={totals.paidCount.toLocaleString("en-IN")}
            caption={`${totals.razorpay.count.toLocaleString("en-IN")} Razorpay · ${totals.direct.count.toLocaleString("en-IN")} direct`}
          />
        </KpiSlot>
        <KpiSlot>
          <KpiCard
            tone="green"
            label="Total Revenue"
            value={`₹${totals.revenue.toLocaleString("en-IN")}`}
            caption="Razorpay + collected directly"
          />
        </KpiSlot>
        <KpiSlot>
          <KpiCard
            tone="green"
            label="Via Razorpay"
            value={`₹${totals.razorpay.amount.toLocaleString("en-IN")}`}
            caption={`${totals.razorpay.count.toLocaleString("en-IN")} paid`}
          />
        </KpiSlot>
        {/* Collections follows Registrations: a link only when the level can open it. */}
        {canOpen(session, "registrations") ? (
          <Link
            href="/admin/collections"
            title="See the breakup of money collected directly"
            className="group flex min-w-[220px] flex-1 rounded-16 transition-shadow hover:shadow-dock-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {directCard}
          </Link>
        ) : (
          <KpiSlot>
            <KpiCard
              tone="orange"
              label="Collected directly (not Razorpay)"
              value={`₹${totals.direct.amount.toLocaleString("en-IN")}`}
              caption={`${totals.direct.count.toLocaleString("en-IN")} paid`}
            />
          </KpiSlot>
        )}
      </KpiRow>

      <div className="flex flex-col gap-4">
        {/* One height for all three charts. xl: three across; lg: two across with POC on its own row; below: stacked.
            With no POC rows the other two share the row. */}
        <div className={`grid grid-cols-1 gap-4 lg:grid-cols-2 ${hasPoc ? "xl:grid-cols-3" : ""}`}>
          <CategoryPanel rows={stats.categories} />
          <StatusPanel counts={stats.statusCounts} otherPaid={stats.otherPaidCount} />
          {hasPoc && <PocPanel rows={stats.pocTotals} className="lg:col-span-2 xl:col-span-1" />}
        </div>
        <TshirtSummary counts={stats.tshirtCounts} />
        {/* The switches are Configuration's (open question 3): at View there, or No access, the card only reads. */}
        <RaceCategoriesCard
          categories={categories}
          readOnly={!canEdit(session, "configuration")}
          configHref={canOpen(session, "configuration") ? "/admin/assets?tab=race-categories" : undefined}
        />
      </div>
    </div>
  );
}

/** Lets a KpiCard wrap onto its own line on narrow screens instead of squeezing. */
function KpiSlot({ children }: { children: ReactNode }) {
  return <div className="flex min-w-[220px] flex-1">{children}</div>;
}

function TshirtSummary({ counts }: { counts: { size: string; count: number }[] }) {
  const total = counts.reduce((sum, c) => sum + c.count, 0);
  return (
    <Card
      title="T-Shirt Sizes"
      actions={
        <p className="text-14 text-ink-tertiary">
          {total.toLocaleString("en-IN")} T-shirts · paid registrations only (Child Runner excluded)
        </p>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {counts.map((c) => (
          <div key={c.size} className="rounded-12 border border-line-secondary bg-surface-secondary px-4 py-3">
            <p className="text-12 font-medium uppercase tracking-wide text-ink-tertiary">{c.size}</p>
            <p className="mt-1 text-24 font-semibold tabular-nums text-ink">{c.count.toLocaleString("en-IN")}</p>
            <p className="text-12 text-ink-muted">{total > 0 ? `${Math.round((c.count / total) * 100)}%` : "—"}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
