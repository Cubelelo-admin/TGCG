import Link from "next/link";
import { redirect } from "next/navigation";
import { requireDashboard, requirePage } from "@/lib/admin-auth";
import { canEdit, canOpen, type PageKey } from "@/lib/access";
import { getAdminEvent } from "@/lib/admin-event";
import { loadExpoHeader, loadExpoOrder, loadExpoOrders, loadExpoOverview } from "@/lib/expo-page";
import { Card, EmptyState, Icon, PageHeader, buttonClass, type IconName } from "@/components/ds";
import { TABS, expoHref, parsePage, parseStatus, parseTab, parseView, type TabKey } from "./tabs";
import OverviewTab from "./OverviewTab";
import OrdersTab from "./OrdersTab";
import SupportTab from "./SupportTab";
import { ViewTitle } from "../view-only";

type Param = string | string[] | undefined;
const first = (v: Param) => (Array.isArray(v) ? v[0] : v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Each header button with what the level needs to see it (0058): the desk writes (Edit on Expo), the board and the
// TV screen read.
const ACTIONS: { href: string; label: string; icon: IconName; dark?: boolean; page: PageKey; edit?: boolean }[] = [
  { href: "/admin/kit/desk", label: "Open desk", icon: "qr", dark: true, page: "expo", edit: true },
  { href: "/admin/kit/floor", label: "Floor board", icon: "eye", page: "floor" },
  { href: "/admin/kit/tv", label: "TV screen", icon: "chart", page: "expo" },
];

/**
 * Expo (docs/expo-page-design.md; the retail expo flow, out of Kit): Overview, Orders and Support, the tab and each
 * tab's params in the URL, each tab loading only its own data. Overview and Orders carry no runner names or mobiles
 * (BIBs and categories); the support desk shows names, as it always has. Access (0058): Overview and Orders are the
 * Expo page, Support is the Support desk page; a level with the Support desk only lands on Support.
 */
export default async function ExpoPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: Param; view?: Param; status?: Param; q?: Param; desk?: Param; page?: Param; order?: Param }>;
}) {
  const params = await searchParams;
  const tab = parseTab(params.tab);
  const dashboard = await requireDashboard();
  if (tab !== "support" && !canOpen(dashboard, "expo") && canOpen(dashboard, "support")) redirect(expoHref("support"));
  const { session, readOnly } = await requirePage(tab === "support" ? "support" : "expo");
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <Card>
        <EmptyState title="No active event found." />
      </Card>
    );
  }

  // Choice K: every Overview figure is today's, so the header carries today's date in India, not the race date.
  const today = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
  const badges = await loadExpoHeader(event.id);

  return (
    <>
      <PageHeader
        title={<ViewTitle title="Expo" readOnly={readOnly} />}
        subtitle={
          <>
            {event.name} · {today}. Runners without a company collect here: the desk scans the pass, pickers fill a
            pigeonhole, the desk hands the kit over.
          </>
        }
        actions={ACTIONS.filter((a) => (a.edit ? canEdit(session, a.page) : canOpen(session, a.page))).map((a) => (
          <Link key={a.href} href={a.href} className={buttonClass({ variant: a.dark ? "dark" : "outline" })}>
            <Icon name={a.icon} size={16} />
            {a.label}
          </Link>
        ))}
      />
      <TabBar
        active={tab}
        orders={badges.orders}
        support={badges.support}
        expo={canOpen(session, "expo")}
        supportDesk={canOpen(session, "support")}
      />
      <div className="mt-5">
        <TabBody
          tab={tab}
          params={params}
          eventId={event.id}
          me={session.email}
          readOnly={readOnly}
          floorLink={canOpen(session, "floor")}
          registrationsLink={canOpen(session, "registrations")}
        />
      </div>
    </>
  );
}

/**
 * Dock underline tabs, as links (as on Inventory): Orders' count in grey, Support's open items in orange. Overview and
 * Orders only when the level opens Expo, Support only when it opens the Support desk.
 */
function TabBar({
  active,
  orders,
  support,
  expo,
  supportDesk,
}: {
  active: TabKey;
  orders: number;
  support: number;
  expo: boolean;
  supportDesk: boolean;
}) {
  const badge: Partial<Record<TabKey, { n: number; tone: string }>> = {
    orders: { n: orders, tone: "bg-surface-tertiary text-ink-secondary" },
    support: { n: support, tone: "bg-tint-orange text-on-tint-orange" },
  };
  return (
    <div role="tablist" aria-label="Expo" className="flex gap-6 overflow-x-auto overflow-y-hidden border-b border-line-secondary">
      {TABS.filter((t) => (t.key === "support" ? supportDesk : expo)).map((t) => {
        const on = t.key === active;
        const b = badge[t.key];
        const showBadge = b && (t.key === "orders" || b.n > 0);
        return (
          <Link
            key={t.key}
            role="tab"
            aria-selected={on}
            href={expoHref(t.key)}
            className={`-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 pb-2.5 pt-2 text-14 ${
              on ? "border-ink-disabled font-medium text-ink" : "border-transparent text-ink-tertiary hover:text-ink"
            }`}
          >
            {t.label}
            {showBadge && (
              <span className={`rounded-full px-[7px] py-px text-[11px] font-semibold tabular-nums ${b.tone}`}>
                {b.n.toLocaleString("en-IN")}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

async function TabBody({
  tab,
  params,
  eventId,
  me,
  readOnly,
  floorLink,
  registrationsLink,
}: {
  tab: TabKey;
  params: { view?: Param; status?: Param; q?: Param; desk?: Param; page?: Param; order?: Param };
  eventId: string;
  me: string;
  readOnly: boolean;
  floorLink: boolean;
  registrationsLink: boolean;
}) {
  switch (tab) {
    case "orders": {
      const filters = {
        status: parseStatus(params.status),
        q: (first(params.q) ?? "").trim().slice(0, 60),
        desk: first(params.desk)?.trim() || null,
        page: parsePage(params.page),
      };
      const orderId = first(params.order);
      const [page, open] = await Promise.all([
        loadExpoOrders(eventId, filters),
        orderId && UUID.test(orderId) ? loadExpoOrder(eventId, orderId) : Promise.resolve(null),
      ]);
      return <OrdersTab eventId={eventId} page={page} open={open} filters={filters} readOnly={readOnly} floorLink={floorLink} />;
    }
    case "support":
      return (
        <SupportTab
          eventId={eventId}
          view={parseView(params.view)}
          me={me}
          readOnly={readOnly}
          registrationsLink={registrationsLink}
        />
      );
    default:
      return <OverviewTab o={await loadExpoOverview(eventId)} />;
  }
}
