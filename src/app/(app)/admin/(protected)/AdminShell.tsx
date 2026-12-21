"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon, InstallPrompt, Popover, Sidebar, StatusPill, type IconName, type NavItemDef } from "@/components/ds";
import type { PageKey } from "@/lib/access";
import EventSwitcher from "./EventSwitcher";
import SignOutButton from "./SignOutButton";
import AdminAlertsCard from "./AdminAlertsCard";

type AdminEventOption = { slug: string; name: string; is_active: boolean };

/** page: the access page key that shows the item, when it isn't the item's own key (Feedback follows Registrations). */
type NavEntry = { key: string; label: string; href: string; icon: IconName; sub?: boolean; page?: PageKey };

// One item per page, no sub-items (Feedback is the one page of another, Registrations, with an item of its own). The Desk and Handover desk stations have no item: volunteers use them in the
// volunteer app (/v), and admins open them from the Expo and Corporate headers. Support desk stands alone.
// Pickers work in /v too. Configuration goes below the divider. Keys are the access page keys (src/lib/access.ts):
// staff see only the items their level opens (0058).
const NAV: NavEntry[] = [
  { key: "dashboard", label: "Dashboard", href: "/admin", icon: "dashboard" },
  { key: "registrations", label: "Registrations", href: "/admin/registrations", icon: "registrations" },
  // Race feedback (0087): a page of Registrations, with its own item so it's easy to find after the race.
  { key: "feedback", label: "Feedback", href: "/admin/registrations/feedback", icon: "message", page: "registrations" },
  { key: "inventory", label: "Inventory", href: "/admin/inventory", icon: "package" },
  { key: "corporate", label: "Corporate", href: "/admin/corporate", icon: "kit" },
  { key: "expo", label: "Expo", href: "/admin/expo", icon: "userCheck" },
  { key: "support", label: "Support desk", href: "/admin/expo?tab=support", icon: "warning" },
  { key: "floor", label: "Floor board", href: "/admin/kit/floor", icon: "eye" },
  { key: "labels", label: "Labels", href: "/admin/labels", icon: "label" },
];
const BOTTOM_NAV: NavEntry[] = [{ key: "configuration", label: "Configuration", href: "/admin/assets", icon: "configuration" }];

/**
 * Pages with no item of their own that belong to one (choice O): the expo TV and the Desk station, opened from
 * Expo's header; the Handover desk, opened from Corporate's.
 */
const ALIAS: Record<string, string> = {
  "/admin/kit/tv": "expo",
  "/admin/kit/desk": "expo",
  "/admin/kit/handover": "corporate",
};

/**
 * The sidebar item for a path: the longest nav href that is the path or a parent of it. An href with a query
 * (Support desk: ?tab=support) matches only on that tab, and then wins over its page's own item.
 */
function activeKeyFor(pathname: string, tab: string | null): string {
  const alias = Object.entries(ALIAS).find(([p]) => pathname === p || pathname.startsWith(`${p}/`));
  if (alias) return alias[1];
  let best: NavEntry | undefined;
  for (const item of [...NAV, ...BOTTOM_NAV]) {
    const [path, query] = item.href.split("?");
    const wantTab = query ? new URLSearchParams(query).get("tab") : null;
    const match = (pathname === path || pathname.startsWith(`${path}/`)) && (!wantTab || wantTab === tab);
    if (match && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.key ?? "";
}

function toNavItems(entries: NavEntry[], collapsed: boolean): NavItemDef[] {
  return entries.map((e) => ({
    key: e.key,
    label: e.label,
    href: e.href,
    // Sub-pages are indented under their item; the 54px rail has no room for indentation.
    icon: e.sub && !collapsed ? (
      <span className="flex pl-4">
        <Icon name={e.icon} size={18} />
      </span>
    ) : (
      <Icon name={e.icon} size={18} />
    ),
  }));
}

/**
 * /logo.png is a 300x202 landscape wordmark: show all of it, never crop. Expanded it is 36px tall
 * (about 53px wide); in the 54px rail it is capped at 36px wide so it fits the collapsed row.
 */
function logoFor(collapsed: boolean) {
  return (
    <Image
      src="/logo.png"
      alt="TGCG"
      width={300}
      height={202}
      className={`shrink-0 rounded-8 ${collapsed ? "h-auto w-9" : "h-9 w-auto"}`}
    />
  );
}

/**
 * The layout (and so this shell: sidebar items, level pill) does not re-render on navigation (Next 16 docs, "Layouts
 * and Pages"). After each in-app click, ask the server for the access fingerprint; if an admin changed this user's
 * level meanwhile (or removed them), refresh once so the shell is drawn for the new level. Pages are checked on their
 * own (requirePage), so this only keeps the shell honest. One small request per click; none on the first render.
 */
function useLevelSync(sig: string, place: string) {
  const router = useRouter();
  const current = useRef(sig);
  useEffect(() => {
    current.current = sig;
  }, [sig]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let stale = false;
    void fetch("/api/admin/access", { cache: "no-store" })
      .then(async (res) => {
        if (stale) return;
        if (res.status === 401) return router.refresh();
        if (!res.ok) return;
        const { sig: now } = (await res.json()) as { sig: string | null };
        if (!stale && now !== current.current) router.refresh();
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [place, router]);
}

/**
 * Dock app frame for /admin: full-height Sidebar (255px, 54px rail when collapsed) and a 53px topbar
 * (event switcher on the left, account menu on the right) over a 16px-padded white content area.
 * Below md the sidebar becomes an overlay opened from the topbar's menu button.
 * Shell chrome is hidden in print so label sheets print on white without it.
 */
export default function AdminShell({
  email,
  level,
  isAdmin,
  pages,
  accessSig,
  events,
  selectedSlug,
  children,
}: {
  email: string;
  /** Staff: their level's name, shown as a grey pill by the email. null for admins. */
  level: string | null;
  /** The install prompt and the admin alerts are for admins only (spec 9.7). */
  isAdmin: boolean;
  /** The pages the level can open (admins: all). */
  pages: PageKey[];
  /** The access fingerprint the shell was drawn with (`accessSig` in lib/access.ts). */
  accessSig: string;
  events: AdminEventOption[];
  selectedSlug: string | null;
  children: ReactNode;
}) {
  const visible = (entries: NavEntry[]) => entries.filter((e) => pages.includes(e.page ?? (e.key as PageKey)));
  const nav = { top: visible(NAV), bottom: visible(BOTTOM_NAV) };
  const brandName = "TGCG Admin";
  const pathname = usePathname();
  // The admin layout reads the session (cookies), so it is dynamic: no Suspense needed around useSearchParams.
  const tab = useSearchParams().get("tab");
  const activeKey = activeKeyFor(pathname, tab);
  const [collapsed, setCollapsed] = useState(false);
  useLevelSync(accessSig, `${pathname}?${tab ?? ""}`);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const initial = (email.trim()[0] ?? "?").toUpperCase();

  return (
    <div className="flex min-h-screen bg-white text-ink print:block print:bg-white">
      {/* Desktop / tablet: in-flow sidebar */}
      <div className="hidden shrink-0 md:block print:hidden">
        <Sidebar
          items={toNavItems(nav.top, collapsed)}
          bottomItems={toNavItems(nav.bottom, collapsed)}
          activeKey={activeKey}
          logo={logoFor(collapsed)}
          brandName={brandName}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((c) => !c)}
        />
      </div>

      {/* Phone: sidebar as an overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden print:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-alpha-64"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative h-full shadow-dock-xl">
            <Sidebar
              items={toNavItems(nav.top, false)}
              bottomItems={toNavItems(nav.bottom, false)}
              activeKey={activeKey}
              onSelect={() => setMobileOpen(false)}
              logo={logoFor(false)}
              brandName={brandName}
              onToggleCollapse={() => setMobileOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-[53px] shrink-0 items-center gap-2 border-b border-line-secondary bg-white px-2 py-2 sm:px-4 print:hidden">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-8 text-dark hover:bg-surface-secondary md:hidden"
          >
            <Icon name="menu" size={20} />
          </button>
          <div className="min-w-0 flex-1">
            <EventSwitcher events={events} selectedSlug={selectedSlug} />
          </div>
          <AccountMenu email={email} level={level} initial={initial} />
        </header>
        <main className="min-w-0 flex-1 p-4 print:p-0">
          {isAdmin && (
            <>
              <InstallPrompt
                appId="admin"
                appName="TGCG Admin"
                description="Open the dashboard as its own app, from your taskbar, dock or home screen."
                iconSrc="/app-icons/admin-192.png"
                className="mb-4 print:hidden"
              />
              <AdminAlertsCard className="mb-4 print:hidden" />
            </>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}

function Avatar({ initial, size }: { initial: string; size: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full border border-line-secondary bg-white text-12 text-ink"
      style={{ width: size, height: size }}
    >
      {initial}
    </span>
  );
}

/**
 * Dock account menu: 24px avatar + name + chevron; opens a 322px panel with the user card and Sign out.
 * Staff see their level as a grey pill beside the email (choice L).
 */
function AccountMenu({ email, level, initial }: { email: string; level: string | null; initial: string }) {
  return (
    <Popover
      align="right"
      className="shrink-0"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          aria-label="Account menu"
          aria-expanded={open}
          onClick={toggle}
          className={`flex h-9 items-center gap-2 rounded-8 px-2 ${open ? "bg-surface-secondary" : "hover:bg-surface-secondary"}`}
        >
          <Avatar initial={initial} size={24} />
          <span className="hidden max-w-[240px] truncate text-14 font-medium text-ink sm:inline">{email}</span>
          {level && (
            <span className="hidden sm:inline-flex">
              <StatusPill tone="pending">{level}</StatusPill>
            </span>
          )}
          <Icon name={open ? "chevronUp" : "chevronDown"} size={14} className="text-ink" />
        </button>
      )}
    >
      {() => (
        <div className="w-[min(322px,calc(100vw-16px))] p-1.5">
          <div className="flex items-center gap-1.5 rounded-4 bg-surface-tertiary px-3 py-1.5">
            <Avatar initial={initial} size={32} />
            <div className="ml-1.5 min-w-0">
              <p className="text-12 text-ink-tertiary">Signed in as</p>
              <p className="truncate text-14 font-medium text-ink">{email}</p>
              {level && (
                <span className="mt-1 inline-flex">
                  <StatusPill tone="pending">{level}</StatusPill>
                </span>
              )}
            </div>
          </div>
          <div className="my-1.5 h-px bg-line-secondary" />
          <SignOutButton variant="menu" />
        </div>
      )}
    </Popover>
  );
}
