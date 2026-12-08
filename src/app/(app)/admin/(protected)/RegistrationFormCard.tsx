"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner, Button, Card, StatusPill } from "@/components/ds";
import type { TicketCategory } from "@/lib/types";

/*
 * "Registration form" card on the admin dashboard (0052): switch each race category on or off for the public
 * registration form. Off = "Not available / उपलब्ध नहीं" there. Bulk import, Other registrations and edits still
 * take it. Every switch asks first (inline, no browser dialog) and records who did it and when.
 */

type Row = Pick<
  TicketCategory,
  "id" | "name" | "group" | "price_inr" | "hidden_from_picker" | "public_open" | "public_open_changed_by" | "public_open_changed_at"
>;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export default function RegistrationFormCard({ categories }: { categories: Row[] }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "info" | "danger"; text: string } | null>(null);

  const closedCount = categories.filter((c) => c.public_open === false).length;

  async function save(row: Row, open: boolean) {
    setBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ categoryId: row.id, open }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setBanner({ tone: "danger", text: json.error ?? "Couldn't save: try again" });
        return;
      }
      setBanner({ tone: "info", text: json.message ?? "Saved" });
      setConfirming(null);
      router.refresh();
    } catch {
      setBanner({ tone: "danger", text: "No connection: try again" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Registration form"
      actions={
        <p className="text-14 text-ink-tertiary">
          {closedCount === 0 ? "Every category is open" : `${closedCount} not available`} · public form only
        </p>
      }
    >
      <p className="mb-3 text-14 text-ink-secondary">
        A category made not available shows &ldquo;Not available / उपलब्ध नहीं&rdquo; on the registration form and
        can&rsquo;t be picked there. Bulk import, Other registrations and edits still take it.
      </p>
      {banner && (
        <div className="mb-3">
          <Banner tone={banner.tone}>{banner.text}</Banner>
        </div>
      )}
      <ul className="divide-y divide-line-secondary">
        {categories.map((c) => {
          const open = c.public_open !== false;
          const asking = confirming === c.id;
          return (
            <li key={c.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-14 font-semibold text-ink">
                    {c.name}
                    <StatusPill tone={open ? "active" : "expired"}>{open ? "Open" : "Not available"}</StatusPill>
                  </p>
                  <p className="mt-0.5 text-12 text-ink-tertiary">
                    {c.hidden_from_picker
                      ? "Add Child Runner button"
                      : c.group === "competitive"
                        ? "Competitive"
                        : "Non-competitive"}
                    {" · "}₹{Number(c.price_inr).toLocaleString("en-IN")}
                    {c.public_open_changed_by && c.public_open_changed_at && (
                      <>
                        {" · "}
                        {open ? "Opened" : "Made not available"} by {c.public_open_changed_by.split("@")[0]} ·{" "}
                        {when(c.public_open_changed_at)}
                      </>
                    )}
                  </p>
                </div>
                {!asking && (
                  <Button
                    size="sm"
                    variant={open ? "red" : "green"}
                    disabled={busy}
                    onClick={() => {
                      setBanner(null);
                      setConfirming(c.id);
                    }}
                  >
                    {open ? "Make not available" : "Open again"}
                  </Button>
                )}
              </div>
              {asking && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-8 bg-tint-orange px-3 py-2">
                  <p className="min-w-0 flex-1 text-14 text-ink">
                    {open
                      ? `Make ${c.name} not available on the registration form? Runners can't pick it there; bulk import and Other registrations still can.`
                      : `Open ${c.name} on the registration form again?`}
                  </p>
                  <Button size="sm" variant="dark" disabled={busy} onClick={() => void save(c, !open)}>
                    {open ? "Yes, make not available" : "Yes, open it"}
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => setConfirming(null)}>
                    {open ? "Keep it open" : "Keep it closed"}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
