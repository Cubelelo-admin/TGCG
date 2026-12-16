import { requirePage, VOLUNTEER_ROLES } from "@/lib/admin-auth";
import Link from "next/link";
import { listSiteAssets } from "@/lib/site-assets";
import { getWaGroupSettings } from "@/lib/app-settings";
import { Banner, EmptyState, Icon, PageHeader } from "@/components/ds";
import UploadAssetCard from "./UploadAssetCard";
import WhatsAppGroupsCard from "./WhatsAppGroupsCard";
import BibReminderCard from "./BibReminderCard";
import { reminderStatus } from "@/lib/bib-reminder";
import VolunteersCard, { type Volunteer } from "./VolunteersCard";
import PickerRingCard from "./PickerRingCard";
import { createServiceClient } from "@/lib/supabase/server";
import { getAdminEvent } from "@/lib/admin-event";
import { listStations, loadSirenAfterS } from "@/lib/expo";
import type { IconName } from "@/components/ds";
import { volunteerUserId } from "@/lib/volunteer-account";
import { emailsPendingPinChange } from "@/lib/volunteer-auth-admin";
import { loadPracticeRecords } from "@/lib/practice";
import { volunteerAppLabel, volunteerAppQrSvg, volunteerAppUrl } from "@/lib/volunteer-app-qr";
import { getRaceCategories } from "@/lib/catalog";
import RaceCategoriesCard from "../RaceCategoriesCard";
import { ViewTitle } from "../view-only";
import AccessTab from "./AccessTab";

const TABS = [
  { id: "race-assets", label: "Race Assets" },
  { id: "race-categories", label: "Race categories" },
  { id: "wa-group", label: "WA Group" },
  { id: "volunteers", label: "Volunteers" },
] as const;
/** Configuration → Access (0058): admins only, whatever a level says about Configuration (spec 2.1). */
const ACCESS_TAB = { id: "access", label: "Access" } as const;
const TAB_ICONS: Record<TabId, IconName> = {
  "race-assets": "file",
  "race-categories": "list",
  "wa-group": "whatsapp",
  volunteers: "users",
  access: "lock",
};
type TabId = (typeof TABS)[number]["id"] | typeof ACCESS_TAB.id;

export default async function AdminConfigurationPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; view?: string }>;
}) {
  const { session, readOnly } = await requirePage("configuration");
  const { tab, view } = await searchParams;
  // The Access tab is hidden for everyone but admins: a staff user's ?tab=access reads as Race Assets.
  const tabs: readonly { id: TabId; label: string }[] = session.authorized ? [...TABS, ACCESS_TAB] : TABS;
  const activeTab: TabId = tabs.find((t) => t.id === tab)?.id ?? "race-assets";

  return (
    <div>
      <PageHeader title={<ViewTitle title="Configuration" readOnly={readOnly} />} />

      {/* Dock underline tabs, rendered as links so the active tab lives in the URL. */}
      <div role="tablist" className="flex gap-5 border-b border-line-secondary">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <Link
              key={t.id}
              role="tab"
              aria-selected={active}
              href={{ pathname: "/admin/assets", query: t.id === "race-assets" ? {} : { tab: t.id } }}
              className={`-mb-px flex items-center gap-2 border-b-2 pb-2.5 pt-2 text-14 ${
                active
                  ? "border-ink-disabled font-medium text-ink"
                  : "border-transparent text-ink-tertiary hover:text-ink"
              }`}
            >
              {/* Icons from sm up: on a phone the labels only fit without them. */}
              <Icon name={TAB_ICONS[t.id]} size={16} className="hidden sm:block" />
              {t.label}
            </Link>
          );
        })}
      </div>

      <div className="mt-5">
        {activeTab === "race-assets" ? (
          <RaceAssetsTab readOnly={readOnly} />
        ) : activeTab === "race-categories" ? (
          <RaceCategoriesTab readOnly={readOnly} />
        ) : activeTab === "wa-group" ? (
          <WaGroupTab readOnly={readOnly} isAdmin={session.authorized} />
        ) : activeTab === "access" ? (
          <AccessTab view={view === "levels" ? "levels" : "users"} me={session.email.toLowerCase()} />
        ) : (
          <VolunteersTab isAdmin={session.authorized} readOnly={readOnly} />
        )}
      </div>
    </div>
  );
}

async function RaceAssetsTab({ readOnly }: { readOnly: boolean }) {
  const { assets, error } = await listSiteAssets();

  return (
    <div>
      <p className="max-w-2xl text-14 text-ink-tertiary">
        Upload the PDFs linked from the ticket page. Replacing a file here updates the link
        everywhere it&apos;s used — attendees always land on the latest version.
      </p>

      {error && (
        <div className="mt-5">
          <Banner tone="danger" title="Assets aren't set up in the database yet.">
            <p>
              Run migration <code className="font-mono">0015_site_assets.sql</code> in the Supabase SQL
              editor, then reload this page.
            </p>
            <p className="mt-1 break-all font-mono text-ink-tertiary">{error}</p>
          </Banner>
        </div>
      )}

      {!error && assets.length === 0 && (
        <div className="mt-5 rounded-12 border border-line bg-white">
          <EmptyState title="No assets found." />
        </div>
      )}

      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {assets.map((asset) => (
          <UploadAssetCard key={asset.id} asset={asset} readOnly={readOnly} />
        ))}
      </div>
    </div>
  );
}

/** The same Race categories card as the Dashboard (0052 switches), without the link back here. */
async function RaceCategoriesTab({ readOnly }: { readOnly: boolean }) {
  const { event } = await getAdminEvent();
  if (!event) return <EmptyState title="No active event found." />;
  const categories = await getRaceCategories(event.id);
  return (
    <div>
      <p className="max-w-2xl text-14 text-ink-tertiary">
        Open or close each race category on the public registration form. The same card is on the Dashboard; a
        change in either place shows in both.
      </p>
      <div className="mt-5">
        <RaceCategoriesCard categories={categories} readOnly={readOnly} />
      </div>
    </div>
  );
}

async function WaGroupTab({ readOnly, isAdmin }: { readOnly: boolean; isAdmin: boolean }) {
  const [waGroupSettings, { event }] = await Promise.all([getWaGroupSettings(), getAdminEvent()]);
  // The BIB collection reminder's counts; a failed read shows the card's error line.
  const reminder = event ? await reminderStatus({ id: event.id, slug: event.slug }) : null;
  return (
    <div className="flex flex-col gap-4">
      {event && (
        <BibReminderCard
          eventId={event.id}
          initial={reminder && !("error" in reminder) ? reminder : null}
          canSend={isAdmin && !readOnly}
        />
      )}
      <WhatsAppGroupsCard settings={waGroupSettings} readOnly={readOnly} />
    </div>
  );
}

async function VolunteersTab({ isAdmin, readOnly }: { isAdmin: boolean; readOnly: boolean }) {
  const service = createServiceClient();
  const [{ data, error }, { event }, pendingPin, subs, practice] = await Promise.all([
    service
      .from("admin_allowlist")
      .select("email, role, added_at, desk, picker_items, super_user")
      .order("added_at", { ascending: true }),
    getAdminEvent(),
    // Who hasn't chosen their own PIN yet. Only a hint on the list, so a failure just hides it.
    emailsPendingPinChange(service).catch((err) => {
      console.error("volunteer PIN status load failed", err);
      return new Set<string>();
    }),
    // Phones and browsers with alerts on (0053, choice V). A hint too: before 0053 or on a failure it shows nothing.
    service.from("kit_push_subs").select("email, device"),
    // Finished practice runs (0059). A hint too: null hides the column's answers.
    loadPracticeRecords(),
  ]);
  if (subs.error && subs.error.code !== "42P01") console.error("alerts per volunteer load failed", subs.error);
  const alertsBy = new Map<string, string[]>();
  for (const s of (subs.data ?? []) as { email: string; device: string | null }[]) {
    const key = s.email.toLowerCase();
    alertsBy.set(key, [...(alertsBy.get(key) ?? []), s.device ?? "Browser"]);
  }
  if (error) {
    console.error("volunteers load failed", error);
    return (
      <Banner tone="danger" title="Could not load volunteers">
        Refresh the page; if it keeps failing, check the server logs.
      </Banner>
    );
  }
  // The desks a desk volunteer can be given: this event's pigeonhole stations.
  const stations = event ? await listStations(event.id) : [];
  // 0061: the Picker ring card's value (10 before 0061 or on a failure).
  const sirenAfterS = event ? await loadSirenAfterS(event.id) : null;
  const rows = (data ?? []) as {
    email: string;
    role: string;
    added_at: string;
    desk: string | null;
    picker_items: string[] | null;
    super_user: boolean | null;
  }[];
  const volunteers: Volunteer[] = rows
    .filter((r) => (VOLUNTEER_ROLES as readonly string[]).includes(r.role))
    .map((r) => ({
      email: r.email,
      userId: volunteerUserId(r.email),
      pinPending: pendingPin.has(r.email.toLowerCase()),
      role: r.role as Volunteer["role"],
      addedAt: r.added_at,
      desk: r.desk,
      items: (r.picker_items ?? []) as Volunteer["items"],
      superUser: r.super_user === true,
      alertDevices: subs.error ? null : (alertsBy.get(r.email.toLowerCase()) ?? []),
      practice: practice ? (practice.get(r.email.toLowerCase()) ?? []) : null,
    }));
  // The volunteer app's QR code (scan to open /v). Only a convenience: a failure hides it.
  const appUrl = volunteerAppUrl();
  const qrSvg = await volunteerAppQrSvg(appUrl).catch((err) => {
    console.error("volunteer app QR failed", err);
    return null;
  });
  return (
    <div className="flex flex-col gap-4">
      <VolunteersCard
        volunteers={volunteers}
        stations={stations}
        userCount={rows.filter((r) => r.role === "admin" || r.role === "staff").length}
        isAdmin={isAdmin}
        readOnly={readOnly}
        app={{ url: appUrl, label: volunteerAppLabel(appUrl), qrSvg }}
      />
      {event && sirenAfterS !== null && (
        <PickerRingCard eventId={event.id} sirenAfterS={sirenAfterS} readOnly={readOnly} />
      )}
    </div>
  );
}
