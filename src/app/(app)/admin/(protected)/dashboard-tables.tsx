"use client";

import Link from "next/link";
import { DataTable, type ColumnDef } from "@/components/ds";
import type { PaymentStatus } from "@/lib/admin-data";

export type PocRow = { pocName: string; count: number; amount: number };
export type CategoryRow = { id: string | number; name: string; sold_count: number | null };
export type StatusRow = { status: PaymentStatus; count: number };

/** Registrations list filtered to one POC (shared by the POC table and the POC bar chart). */
export function pocRegistrationsHref(pocName: string): string {
  return `/admin/registrations?${new URLSearchParams({ q: pocName, field: "poc" }).toString()}`;
}

/** Registrations list filtered to one payment status (the By status bars and table). */
export function registrationsStatusHref(status: PaymentStatus): string {
  return `/admin/registrations?${new URLSearchParams({ status }).toString()}`;
}

/** ₹ amount with the sign first, so a net refund reads "-₹500" rather than "₹-500". */
export function formatInrSigned(n: number): string {
  return n < 0 ? `-₹${(-n).toLocaleString("en-IN")}` : `₹${n.toLocaleString("en-IN")}`;
}

/** Share of a whole: "0%", "<1%" or a rounded percentage. */
export function pct(value: number, total: number): string {
  if (total <= 0 || value <= 0) return "0%";
  const p = (value / total) * 100;
  return p < 1 ? "<1%" : `${Math.round(p)}%`;
}

export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const linkClass = "text-14 text-link underline decoration-dashed decoration-1 underline-offset-4 hover:text-[#175CD3]";

const pocColumns: ColumnDef<PocRow>[] = [
  {
    key: "poc",
    header: "POC",
    render: (p) => (
      <Link href={pocRegistrationsHref(p.pocName)} className={linkClass}>
        {p.pocName}
      </Link>
    ),
  },
  {
    key: "count",
    header: "Registrations",
    align: "right",
    render: (p) => <span className="tabular-nums">{p.count.toLocaleString("en-IN")}</span>,
  },
  {
    key: "amount",
    header: "Amount",
    align: "right",
    render: (p) => <span className="tabular-nums">{formatInrSigned(p.amount)}</span>,
  },
];

/** Paid bulk-import / category-change totals per group POC; each name links to the filtered registrations list. */
export function PocTable({ rows }: { rows: PocRow[] }) {
  return <DataTable columns={pocColumns} rows={rows} rowKey={(p) => p.pocName} minWidth={0} />;
}

/** Every category with its tickets sold and share of the whole, in the order given. */
export function CategoryTable({ rows, total }: { rows: CategoryRow[]; total: number }) {
  const columns: ColumnDef<CategoryRow>[] = [
    { key: "name", header: "Category", render: (c) => c.name },
    {
      key: "sold",
      header: "Sold",
      align: "right",
      render: (c) => <span className="tabular-nums">{(c.sold_count ?? 0).toLocaleString("en-IN")}</span>,
    },
    {
      key: "share",
      header: "Share",
      align: "right",
      render: (c) => <span className="tabular-nums text-ink-tertiary">{pct(c.sold_count ?? 0, total)}</span>,
    },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(c) => String(c.id)} minWidth={0} />;
}

/** Registrations per payment status; each status links to the filtered registrations list. */
export function StatusTable({ rows, total }: { rows: StatusRow[]; total: number }) {
  const columns: ColumnDef<StatusRow>[] = [
    {
      key: "status",
      header: "Status",
      render: (s) => (
        <Link href={registrationsStatusHref(s.status)} className={linkClass}>
          {capitalize(s.status)}
        </Link>
      ),
    },
    {
      key: "count",
      header: "Registrations",
      align: "right",
      render: (s) => <span className="tabular-nums">{s.count.toLocaleString("en-IN")}</span>,
    },
    {
      key: "share",
      header: "Share",
      align: "right",
      render: (s) => <span className="tabular-nums text-ink-tertiary">{pct(s.count, total)}</span>,
    },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(s) => s.status} minWidth={0} />;
}
