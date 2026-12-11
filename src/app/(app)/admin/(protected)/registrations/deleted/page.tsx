import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { createServiceClient } from "@/lib/supabase/server";
import { MANUAL_PAYMENT_MODE_LABELS, PAYMENT_METHOD_LABELS, type ManualPaymentMode } from "@/lib/manual-payment";
import { buttonClass, Card, EmptyState, Icon, KpiCard, KpiRow, PageHeader, StatusPill } from "@/components/ds";
import { ViewTitle } from "../../view-only";

type DeletedRow = {
  id: string;
  registration_code: string | null;
  /** Left out of the select when the level's contact details are off (0058). */
  full_name?: string;
  phone?: string | null;
  category_name: string | null;
  bib_number: string | null;
  bib_released: boolean;
  payment_status: string;
  payment_method: string | null;
  manual_payment_mode: string | null;
  amount_inr: number;
  adjustments_inr: number;
  poc_name?: string | null;
  booking_code: string | null;
  reason: string;
  deleted_by: string;
  deleted_at: string;
};

const TH = "bg-surface-tertiary px-3 py-2.5 text-left text-12 font-normal text-ink-tertiary shadow-[inset_0_-1px_0_#E5E7EB]";
const TD = "bg-white px-3 py-2.5 align-top text-ink";
const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * Registrations deleted from the admin (0036): the archive, newest first. Read only. Follows Registrations (0058); with
 * contact details off the runner's name, phone and POC are not even read.
 */
export default async function DeletedRegistrationsPage() {
  const { readOnly, contact } = await requirePage("registrations");
  const { event } = await getAdminEvent();
  if (!event) {
    return (
      <div>
        <PageHeader title={<ViewTitle title="Deleted registrations" readOnly={readOnly} />} />
        <Card>
          <EmptyState title="No active event found." />
        </Card>
      </div>
    );
  }

  const supabase = createServiceClient();
  // A plain string, so the client doesn't parse two select literals into one huge union type.
  const columns: string = contact
    ? "id, registration_code, full_name, phone, category_name, bib_number, bib_released, payment_status, payment_method, manual_payment_mode, amount_inr, adjustments_inr, poc_name, booking_code, reason, deleted_by, deleted_at"
    : "id, registration_code, category_name, bib_number, bib_released, payment_status, payment_method, manual_payment_mode, amount_inr, adjustments_inr, booking_code, reason, deleted_by, deleted_at";
  const { data, error } = await supabase
    .from("registrations_deleted")
    .select(columns)
    .eq("event_id", event.id)
    .order("deleted_at", { ascending: false })
    .limit(500);
  const rows = (data ?? []) as unknown as DeletedRow[];
  const paid = rows.filter((r) => r.payment_status === "paid");
  const removed = paid.reduce((s, r) => s + Number(r.amount_inr) + Number(r.adjustments_inr), 0);

  return (
    <div>
      <PageHeader
        title={<ViewTitle title={`Deleted registrations (${rows.length})`} readOnly={readOnly} />}
        subtitle={`Removed from ${event.name}. Their amounts no longer count in any total, and their BIBs went back into the pool.`}
        actions={
          <Link href="/admin/registrations" className={buttonClass()}>
            <Icon name="arrowLeft" size={16} />
            Registrations
          </Link>
        }
      />

      {error ? (
        <Card>
          <EmptyState title="Couldn't load deleted registrations. Has migration 0036 been applied?" />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState title="Nothing deleted yet." />
        </Card>
      ) : (
        <>
          <KpiRow>
            <KpiCard label="Deleted" value={String(rows.length)} />
            <KpiCard label="Paid amount removed" value={inr(removed)} />
            <KpiCard label="BIBs freed" value={String(rows.filter((r) => r.bib_released).length)} />
          </KpiRow>

          <div className="relative mt-4 max-h-[75vh] overflow-auto rounded-8 border border-line">
            <table className="w-full border-collapse text-12" style={{ minWidth: 1000 }}>
              <thead className="sticky top-0 z-[2]">
                <tr>
                  <th className={TH}>Deleted</th>
                  <th className={TH}>Registration</th>
                  <th className={TH}>Category</th>
                  <th className={TH}>BIB</th>
                  <th className={TH}>Amount</th>
                  <th className={TH}>Paid through</th>
                  <th className={TH}>Reason</th>
                  <th className={TH}>By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={`${TD} whitespace-nowrap text-ink-secondary`}>
                      {new Date(r.deleted_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className={TD}>
                      {contact ? (
                        <>
                          <span className="block text-14 font-medium">{r.full_name}</span>
                          <span className="block text-ink-tertiary">
                            {[r.registration_code, r.booking_code, r.phone].filter(Boolean).join(" · ")}
                          </span>
                        </>
                      ) : (
                        <span className="block text-14">{[r.registration_code, r.booking_code].filter(Boolean).join(" · ") || "—"}</span>
                      )}
                    </td>
                    <td className={TD}>{r.category_name ?? "—"}</td>
                    <td className={TD}>
                      {r.bib_number ? (
                        <span className="flex flex-col items-start gap-1">
                          <span className="font-mono text-14">{r.bib_number}</span>
                          {r.bib_released && <StatusPill tone="active">Freed</StatusPill>}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {r.payment_status === "paid" ? inr(Number(r.amount_inr)) : <StatusPill tone="pending">{r.payment_status}</StatusPill>}
                      {Number(r.adjustments_inr) !== 0 && (
                        <span className="block text-ink-tertiary">
                          {Number(r.adjustments_inr) > 0 ? "+" : "−"}
                          {inr(Math.abs(Number(r.adjustments_inr)))} adjusted
                        </span>
                      )}
                    </td>
                    <td className={TD}>
                      {r.payment_status === "paid" ? (
                        <>
                          {PAYMENT_METHOD_LABELS[r.payment_method ?? ""] ?? r.payment_method ?? "—"}
                          {r.manual_payment_mode && (
                            <span className="block text-ink-tertiary">
                              {MANUAL_PAYMENT_MODE_LABELS[r.manual_payment_mode as ManualPaymentMode] ?? r.manual_payment_mode}
                            </span>
                          )}
                          {contact && r.poc_name && <span className="block text-ink-tertiary">POC {r.poc_name}</span>}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${TD} max-w-[280px] break-words`}>{r.reason}</td>
                    <td className={`${TD} text-ink-secondary`}>{r.deleted_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
