"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Icon, StatusPill, TextField, buttonClass } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import type { ExpoOrderDetail } from "@/lib/expo-page";
import { ResultBanner, type Banner } from "../kit/ScanInput";
import { postExpo } from "../kit/expo-client";
import { STATUS_PILL } from "./tabs";

/**
 * One order (spec 4.2): where it is, its runners by BIB (no names: Registrations has them), its timeline. An open order
 * can be cancelled here, as on the support desk (support-cancel-order): a reason, then an inline confirm. The parent
 * keys it on the order, so picking another order starts afresh.
 */
export default function OrderPanel({
  eventId,
  order,
  closeHref,
  readOnly = false,
  floorLink = true,
}: {
  eventId: string;
  order: ExpoOrderDetail;
  closeHref: string;
  /** View on Expo (0058): no Cancel order. */
  readOnly?: boolean;
  /** The level opens the Floor board. */
  floorLink?: boolean;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const open = order.status === "picking" || order.status === "ready";
  const pill = STATUS_PILL[order.status];

  async function cancel() {
    const r = reason.trim();
    if (r.length < 3) {
      setReasonError("A reason is required (at least 3 characters)");
      return;
    }
    setBusy(true);
    const res = await postExpo({ action: "support-cancel-order", eventId, orderId: order.id, reason: r });
    setBusy(false);
    setBanner({ ok: res.ok, text: res.message ?? (res.ok ? `${order.code} cancelled` : "Server error: try again") });
    if (res.ok) {
      setAsking(false);
      setReason("");
      router.refresh();
    }
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-18 font-semibold text-ink">{order.code}</h2>
          <p className="mt-0.5 text-14 text-ink-tertiary">
            Desk {order.station}
            {order.hole ? ` · pigeonhole ${order.hole}` : ""} · made {order.madeAt}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
          <Link href={closeHref} scroll={false} aria-label="Close" title="Close" className="text-ink-muted hover:text-ink">
            <Icon name="close" size={18} />
          </Link>
        </div>
      </div>

      <ResultBanner banner={banner} onDismiss={() => setBanner(null)} />

      <section>
        <h3 className="mb-1.5 text-12 font-medium text-ink-tertiary">Runners</h3>
        <ul>
          {order.runnersList.map((r, i) => (
            <li key={`${r.bib ?? "none"}-${i}`} className="flex justify-between gap-2 border-t border-surface-tertiary py-1.5">
              <span className="text-14 font-medium text-ink">
                {r.bib === "SUPERHERO" ? "SUPERHERO BIB" : r.bib ? `BIB ${r.bib}` : "No BIB yet"}
              </span>
              <span className="text-right text-12 text-ink-tertiary">{r.category ?? ""}</span>
            </li>
          ))}
        </ul>
        <p className="mt-1.5 text-12 text-ink-tertiary">Names and mobiles: open the runner in Registrations.</p>
      </section>

      <section>
        <h3 className="mb-1.5 text-12 font-medium text-ink-tertiary">Timeline</h3>
        <ol className="flex flex-col gap-2">
          {order.timeline.map((t, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="w-11 shrink-0 pt-px text-12 tabular-nums text-ink-tertiary">{t.at}</span>
              <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-ink-muted" />
              <span className="min-w-0 flex-1 text-14 text-ink">{t.text}</span>
            </li>
          ))}
        </ol>
      </section>

      {open && !asking && (floorLink || !readOnly) && (
        <div className="flex flex-wrap gap-2 border-t border-line-secondary pt-3">
          {floorLink && (
            <Link href="/admin/kit/floor" className={buttonClass({ size: "sm" })}>
              Open on floor board
            </Link>
          )}
          {!readOnly && (
            <Button
              size="sm"
              onClick={() => {
                setAsking(true);
                setBanner(null);
              }}
            >
              Cancel order
            </Button>
          )}
        </div>
      )}

      {open && asking && !readOnly && (
        <div className="flex flex-col gap-2 border-t border-line-secondary pt-3">
          <TextField
            label="Reason"
            required
            maxLength={200}
            value={reason}
            placeholder="e.g. Size change: sent to the support desk"
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError(null);
            }}
          />
          {reasonError && <p className="text-12 text-[#D92D20]">{reasonError}</p>}
          <InlineConfirm
            confirmLabel={`Yes, cancel ${order.code}`}
            cancelLabel="Keep it"
            busy={busy}
            onConfirm={() => void cancel()}
            onCancel={() => {
              setAsking(false);
              setReasonError(null);
            }}
          >
            Cancel {order.code}? It {order.hole ? `frees pigeonhole ${order.hole} and ` : ""}stops the picking; items already
            in it go back to their boxes.
          </InlineConfirm>
        </div>
      )}
    </Card>
  );
}
