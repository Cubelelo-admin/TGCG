"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { StatusPill, Tabs } from "@/components/ds";
import { ViewTitle } from "../../view-only";

/*
 * The frame both floor boards share (0053, choices Q, R): header with the Expo / Corporate switch, six figures,
 * sub-page tabs with count badges (red name and badge when a page holds a red item), the page. On a screen of
 * 1440 × 900 or more it fills the window: the page scrolls inside, never the board.
 */

export interface BoardTab {
  key: string;
  label: string;
  /** Count badge; 0 or none hides it. */
  badge?: number;
  /** The page holds a red item: its name and badge turn red. */
  red?: boolean;
}

export default function BoardShell({
  board,
  subtitle,
  actions,
  figures,
  tabs,
  tab,
  onTab,
  connError,
  readOnly = false,
  children,
}: {
  board: "expo" | "corporate";
  subtitle: string;
  actions?: ReactNode;
  figures: ReactNode;
  tabs: BoardTab[];
  tab: string;
  onTab: (key: string) => void;
  connError: boolean;
  /** View on the Floor board (0058): the grey "View only" pill by the title. */
  readOnly?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <div className="flex flex-col gap-3 xl:h-[calc(100dvh-53px-2rem)] xl:min-h-[600px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-20 font-semibold text-ink">
            <ViewTitle title="Floor board" readOnly={readOnly} />
          </h1>
          <p className="text-14 text-ink-tertiary">
            {subtitle}
            {connError && (
              <>
                {" "}
                <StatusPill tone="expired">Connection lost: retrying</StatusPill>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            variant="segmented"
            activeKey={board}
            tabs={[
              { key: "expo", label: "Expo" },
              { key: "corporate", label: "Corporate" },
            ]}
            onChange={(k) => {
              if (k !== board) router.replace(k === "corporate" ? "/admin/kit/floor?board=corporate" : "/admin/kit/floor");
            }}
          />
          {actions}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{figures}</div>

      <nav
        aria-label="Board sections"
        className="flex gap-1 overflow-x-auto rounded-12 border border-line-secondary bg-white p-1"
      >
        {tabs.map((t) => {
          const current = t.key === tab;
          return (
            <button
              key={t.key}
              type="button"
              aria-current={current ? "page" : undefined}
              onClick={() => onTab(t.key)}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-8 px-3.5 text-14 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff9800] ${
                current ? "bg-surface-tertiary font-semibold text-ink" : "text-ink-secondary hover:bg-surface-secondary"
              }`}
            >
              <span className={t.red ? "font-semibold text-on-tint-red" : ""}>{t.label}</span>
              {!!t.badge && (
                <span
                  className={`inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-[7px] text-12 font-semibold ${
                    t.red ? "bg-tint-red text-on-tint-red" : "bg-tint-orange text-on-tint-orange"
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <main className="flex flex-col gap-3 rounded-12 border border-line-secondary bg-white px-5 py-4 xl:min-h-0 xl:flex-1 xl:overflow-auto">
        {children}
      </main>
    </div>
  );
}

/** "updated 2 s ago" for the header. */
export function updatedAgo(at: number | null, now: number) {
  if (at === null) return "loading…";
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? `updated ${s} s ago` : `updated ${Math.floor(s / 60)} min ago`;
}

/** "Thu 18 Dec" in India. */
export function boardDate(now: number) {
  return new Date(now).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
