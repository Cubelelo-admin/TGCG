import { requireAdmin } from "@/lib/admin-auth";
import Link from "next/link";
import { getAdminEvent } from "@/lib/admin-event";
import { getKitOverview } from "@/lib/kit";
import { loadCorpHandoverInfo } from "@/lib/corporate-handover";
import { loadCorpOrderCodes } from "@/lib/corporate";
import { Card, EmptyState, Icon, KpiCard, KpiRow, PageHeader, buttonClass, type IconName } from "@/components/ds";
import { PocTable } from "./KitControls";
import CorporateOrders from "./CorporateOrders";

const STATIONS: { href: string; label: string; icon: IconName }[] = [
  { href: "/admin/kit/floor", label: "Floor board", icon: "eye" },
  { href: "/admin/kit/stock", label: "Stock & desks", icon: "package" },
  { href: "/admin/kit/special", label: "Special tasks", icon: "sparkle" },
  { href: "/admin/kit/handover", label: "Corporate handover", icon: "handover" },
  { href: "/admin/kit/counter", label: "Expo counter", icon: "userCheck" },
  { href: "/admin/kit/exceptions", label: "Support desk", icon: "warning" },
];

// Order box labels and manifests print from the picker's screen (0047); the rest are on the Labels page.
const LABEL_LINKS: { href: string; label: string }[] = [
  { href: "/admin/kit/labels", label: "Labels" },
  { href: "/admin/kit/labels?type=crates", label: "Print pigeonhole labels" },
  { href: "/admin/kit/labels?type=stacks", label: "Print desk kit stack labels" },
];

export default async function KitPage() {
  await requireAdmin();
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No event found." />;

  const [{ pocs, channels }, handover, orders] = await Promise.all([
    getKitOverview(event.id),
    loadCorpHandoverInfo(event.id),
    loadCorpOrderCodes(event.id),
  ]);
  const paid = (channel: string) =>
    Number(channels.find((c) => c.kit_channel === channel)?.paid_count ?? 0).toLocaleString("en-IN");

  return (
    <div>
      <PageHeader
        title="Kit distribution"
        subtitle={
          <>
            {event.name}. Each corporate company gets one order, packed into boxes by the pickers and handed to its rep on
            day 0; everyone else collects at the expo.
          </>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        {STATIONS.map((s) => (
          <Link key={s.href} href={s.href} className={buttonClass({ variant: "outline" })}>
            <Icon name={s.icon} size={16} />
            {s.label}
          </Link>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
        {LABEL_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={buttonClass({ variant: "outline" })}>
            <Icon name="print" size={16} />
            {l.label}
          </Link>
        ))}
      </div>

      <div className="mb-6">
        <KpiRow>
          <div className="flex min-w-[220px] flex-1">
            <KpiCard tone="bordered" label="Expo runners (paid)" value={paid("expo")} />
          </div>
          <div className="flex min-w-[220px] flex-1">
            <KpiCard tone="bordered" label="Corporate runners (paid)" value={paid("corporate")} />
          </div>
        </KpiRow>
      </div>

      {/* The floor board's Pack first order and Make top-up land here (0053). */}
      <div id="corporate-orders" className="scroll-mt-4">
        <CorporateOrders eventId={event.id} />
      </div>

      <Card title="Groups (by POC)">
        <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
          Runners with no POC are individual expo runners. Make a POC corporate, then Create order to pack its runners&apos;
          kits for day 0. Once a company has an order, its runners are locked and its channel can&apos;t change.
        </p>
        <PocTable eventId={event.id} pocs={pocs} handover={handover} orders={orders} />
      </Card>
    </div>
  );
}
