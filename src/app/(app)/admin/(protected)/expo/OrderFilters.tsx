"use client";

import Link from "next/link";
import Form from "next/form";
import { useRouter } from "next/navigation";
import { SearchInput, Select } from "@/components/ds";
import type { ExpoOrdersPage } from "@/lib/expo-page";
import { STATUSES, expoHref, type StatusKey } from "./tabs";

export interface OrderFilterValues {
  status: StatusKey;
  q: string;
  desk: string | null;
  page: number;
}

/**
 * Orders' filters (spec 4.2, choice H): the status switch as links with their counts (after the search and the desk),
 * the search as a GET form (order code, BIB or pass code), the desk picker. Every change starts again at page 1 and
 * closes the open order.
 */
export default function OrderFilters({
  filters,
  counts,
  desks,
}: {
  filters: OrderFilterValues;
  counts: ExpoOrdersPage["counts"];
  desks: string[];
}) {
  const router = useRouter();
  const { status, q, desk } = filters;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {/* The look of Dock's SegmentedControl (md), as links: the status lives in the URL. */}
      <nav aria-label="Order status" className="inline-flex flex-wrap items-center gap-0.5 rounded-6 border border-line bg-white p-0.5">
        {STATUSES.map((s) => {
          const on = s.key === status;
          return (
            <Link
              key={s.key}
              href={expoHref("orders", { status: s.key, q, desk })}
              aria-current={on ? "true" : undefined}
              className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-4 px-3 text-14 font-medium ${
                on ? "bg-line-secondary text-ink" : "text-ink-muted hover:bg-surface-secondary hover:text-ink"
              }`}
            >
              {s.label}
              <span className="tabular-nums text-ink-tertiary">{counts[s.key].toLocaleString("en-IN")}</span>
            </Link>
          );
        })}
      </nav>

      <Form action="/admin/expo" className="min-w-[220px] flex-[1_1_260px]" role="search">
        <input type="hidden" name="tab" value="orders" />
        {status !== "all" && <input type="hidden" name="status" value={status} />}
        {desk && <input type="hidden" name="desk" value={desk} />}
        {/* Keyed on the search, so a link that changes it (or clears it) shows the new one. */}
        <SearchInput key={q} name="q" defaultValue={q} placeholder="Order code, BIB or pass code" aria-label="Search orders" />
      </Form>

      <Select
        ariaLabel="Desk"
        width={160}
        value={desk ?? ""}
        options={[{ value: "", label: "All desks" }, ...desks.map((d) => ({ value: d, label: `Desk ${d}` }))]}
        onChange={(v) => router.push(expoHref("orders", { status, q, desk: v || null }))}
      />
    </div>
  );
}
