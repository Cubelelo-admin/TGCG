"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner, Button, Card, StatusPill } from "@/components/ds";
import type { TicketCategory } from "@/lib/types";

/*
 * "Race categories" card, on the admin Dashboard and in Configuration → Race categories (0052; was "Registration
 * form"). Switch each race category on or off for the public registration form. Off = "Not available / उपलब्ध
 * नहीं" there. Bulk import, Other registrations and edits still take it. Every switch asks first (inline, no
 * browser dialog) and records who did it and when. Hidden categories are never on the form: the child one keeps
 * a switch (its Add Child Runner button), any other (Other) has none, and the API refuses one.
 */

type Row = Pick<
  TicketCategory,
  | "id"
  | "name"
  | "group"
  | "price_inr"
  | "sold_count"
  | "hidden_from_picker"
  | "bib_fixed_label"
  | "public_open"
  | "public_open_changed_by"
  | "public_open_changed_at"
>;

type Kind = "competitive" | "non_competitive" | "child" | "fixed";

function kindOf(c: Row): Kind {
  if (c.hidden_from_picker) return c.bib_fixed_label === "SUPERHERO" ? "child" : "fixed";
  return c.group === "competitive" ? "competitive" : "non_competitive";
}

const BANDS: { title: string; kinds: Kind[] }[] = [
  { title: "Competitive", kinds: ["competitive"] },
  { title: "Non-competitive", kinds: ["non_competitive"] },
  { title: "Not in the form’s list", kinds: ["child", "fixed"] },
];

const SUB: Partial<Record<Kind, string>> = {
  child: "Shown as the Add Child Runner button",
  fixed: "Other Registrations only",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

const inr = (n: number) => Number(n).toLocaleString("en-IN");
const TH = "bg-surface-secondary px-3 py-2 text-12 font-medium text-ink-tertiary";

export default function RaceCategoriesCard({
  categories,
  configHref,
  readOnly = false,
}: {
  categories: Row[];
  configHref?: string;
  /** View on Configuration (0058): the states and the log, no Action column. */
  readOnly?: boolean;
}) {
  const cols = readOnly ? 5 : 6;
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "info" | "danger"; text: string } | null>(null);

  const switchable = categories.filter((c) => kindOf(c) !== "fixed");
  const closedCount = switchable.filter((c) => c.public_open === false).length;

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
      title="Race categories"
      actions={
        <>
          <p className="text-14 text-ink-tertiary">
            {closedCount === 0
              ? `All ${switchable.length} open on the public form`
              : `${closedCount} not available · public form only`}
          </p>
          {configHref && (
            <Link href={configHref} className="text-14 text-link hover:underline">
              Also in Configuration
            </Link>
          )}
        </>
      }
    >
      <p className="-mt-2 mb-3 text-12 text-ink-tertiary">
        Not available = &ldquo;Not available / उपलब्ध नहीं&rdquo; on the registration form. Bulk import, Other
        registrations and edits still take it.
      </p>
      {banner && (
        <div className="mb-3">
          <Banner tone={banner.tone}>{banner.text}</Banner>
        </div>
      )}
      {/* relative: the header's sr-only label is absolute; without it, it escapes the scroll box and widens the page. */}
      <div className="relative -mx-5 overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-14">
          <thead>
            <tr className="text-left">
              <th className={`${TH} pl-5`}>Category</th>
              <th className={`${TH} text-right`}>Price</th>
              <th className={`${TH} text-right`}>Sold</th>
              <th className={TH}>Public form</th>
              <th className={`${TH} ${readOnly ? "pr-5" : ""}`}>Last change</th>
              {!readOnly && (
                <th className={`${TH} pr-5`}>
                  <span className="sr-only">Action</span>
                </th>
              )}
            </tr>
          </thead>
          {BANDS.map((band) => {
            const rows = categories.filter((c) => band.kinds.includes(kindOf(c)));
            if (rows.length === 0) return null;
            return (
              <tbody key={band.title}>
                <tr>
                  <td colSpan={cols} className="border-t border-line-secondary bg-surface-secondary px-5 py-1.5 text-12 font-medium text-ink-tertiary">
                    {band.title}
                  </td>
                </tr>
                {rows.map((c) => {
                  const kind = kindOf(c);
                  const fixed = kind === "fixed";
                  const open = c.public_open !== false;
                  const asking = confirming === c.id;
                  return (
                    <Fragment key={c.id}>
                      <tr className="border-t border-line-secondary align-middle">
                        <td className="py-2.5 pl-5 pr-3">
                          <span className="font-medium text-ink">{c.name}</span>
                          {SUB[kind] && <span className="block text-12 text-ink-tertiary">{SUB[kind]}</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 text-right tabular-nums">₹{inr(c.price_inr)}</td>
                        <td className="whitespace-nowrap px-3 text-right tabular-nums">{inr(c.sold_count ?? 0)}</td>
                        <td className="px-3">
                          <StatusPill tone={fixed ? "pending" : open ? "active" : "expired"}>
                            {fixed ? "Not on the form" : open ? "Open" : "Not available"}
                          </StatusPill>
                        </td>
                        <td className={`px-3 text-12 text-ink-tertiary ${readOnly ? "pr-5" : ""}`}>
                          {!fixed && c.public_open_changed_by && c.public_open_changed_at
                            ? `${open ? "Opened" : "Made not available"} by ${c.public_open_changed_by.split("@")[0]} · ${when(c.public_open_changed_at)}`
                            : "—"}
                        </td>
                        {!readOnly && (
                          <td className="whitespace-nowrap py-2 pl-3 pr-5 text-right">
                            {!fixed && !asking && (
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
                          </td>
                        )}
                      </tr>
                      {asking && !readOnly && (
                        <tr>
                          <td colSpan={cols} className="px-5 pb-2.5">
                            <div className="flex flex-wrap items-center gap-2 rounded-8 bg-tint-orange px-3 py-2">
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
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
    </Card>
  );
}
