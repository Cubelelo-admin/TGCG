import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { loadCompanies, loadCorpOverview, loadCorporateHeader, loadHandovers } from "@/lib/corporate-page";
import { loadCorpOrders } from "@/lib/corporate";
import { Card, EmptyState, Icon, PageHeader, buttonClass } from "@/components/ds";
import {
  TABS,
  corporateHref,
  first,
  parseCheck,
  parseOrderStatus,
  parsePage,
  parseQ,
  parseShow,
  parseTab,
  type TabKey,
} from "./tabs";
import OverviewTab from "./OverviewTab";
import CompaniesTab from "./CompaniesTab";
import OrdersTab from "./OrdersTab";
import HandoversTab from "./HandoversTab";

type Param = string | string[] | undefined;
type Params = {
  tab?: Param;
  show?: Param;
  status?: Param;
  check?: Param;
  q?: Param;
  page?: Param;
  company?: Param;
  order?: Param;
  part?: Param;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Corporate (docs/corporate-page-design.md; the corporate flow, out of Kit): Overview, Companies, Orders, Handovers,
 * the tab and each tab's params in the URL, each tab loading only its own data. Admins only. No runner names or
 * mobiles anywhere; receivers by name and last 4 digits.
 */
export default async function CorporatePage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const tab = parseTab(params.tab);
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }
  const badges = await loadCorporateHeader(event.id);

  return (
    <>
      <PageHeader
        title="Corporate"
        subtitle={
          <>
            {event.name}. Each company gets one order, packed into boxes by the pickers and handed to its rep on day 0.
            Runners without a company collect at the{" "}
            <Link href="/admin/expo" className="text-link underline decoration-dashed underline-offset-4">
              Expo
            </Link>
            .
          </>
        }
        actions={[
          <Link key="desk" href="/admin/kit/handover" className={buttonClass({ variant: "dark" })}>
            <Icon name="handover" size={16} />
            Open handover desk
          </Link>,
          <Link key="board" href="/admin/kit/floor?board=corporate" className={buttonClass({ variant: "outline" })}>
            <Icon name="eye" size={16} />
            Corporate board
          </Link>,
        ]}
      />
      <TabBar active={tab} counts={{ companies: badges.companies, orders: badges.orders, handovers: badges.parts }} />
      <div className="mt-5">
        <TabBody tab={tab} params={params} eventId={event.id} />
      </div>
    </>
  );
}

/** Dock underline tabs, as links (as on Expo): each tab but Overview with its count in grey. */
function TabBar({ active, counts }: { active: TabKey; counts: Partial<Record<TabKey, number>> }) {
  return (
    <div role="tablist" aria-label="Corporate" className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line-secondary">
      {TABS.map((t) => {
        const on = t.key === active;
        const n = counts[t.key];
        return (
          <Link
            key={t.key}
            role="tab"
            aria-selected={on}
            href={corporateHref(t.key)}
            className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 pt-2 text-14 ${
              on ? "border-ink-disabled font-medium text-ink" : "border-transparent text-ink-tertiary hover:text-ink"
            }`}
          >
            {t.label}
            {n !== undefined && (
              <span className="rounded-full bg-surface-tertiary px-[7px] py-px text-[11px] font-semibold tabular-nums text-ink-secondary">
                {n.toLocaleString("en-IN")}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

async function TabBody({ tab, params, eventId }: { tab: TabKey; params: Params; eventId: string }) {
  switch (tab) {
    case "companies": {
      const filters = {
        show: parseShow(params.show),
        q: parseQ(params.q),
        page: parsePage(params.page),
        company: first(params.company)?.trim() || null,
      };
      return <CompaniesTab eventId={eventId} data={await loadCompanies(eventId, filters)} filters={filters} />;
    }
    case "orders": {
      const filters = {
        status: parseOrderStatus(params.status),
        q: parseQ(params.q),
        order: first(params.order)?.trim().toUpperCase() || null,
      };
      return <OrdersTab eventId={eventId} initial={await loadCorpOrders(eventId)} filters={filters} />;
    }
    case "handovers": {
      const part = first(params.part);
      const filters = { check: parseCheck(params.check), q: parseQ(params.q), part: part && UUID.test(part) ? part : null };
      return <HandoversTab data={await loadHandovers(eventId, filters)} filters={filters} />;
    }
    default:
      return <OverviewTab o={await loadCorpOverview(eventId)} />;
  }
}
