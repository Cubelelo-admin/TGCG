"use client";

import Link from "next/link";
import { Card, StatusPill } from "@/components/ds";
import { SHORT_SOURCE, type CorpShort } from "@/lib/corporate-shared";
import type { HandoverDetail } from "@/lib/corporate-page";
import { corporateHref } from "./tabs";
import { CloseLink, IST, Section, plural } from "./ui";
import { shortWhat } from "./OrderPanel";
import { HandoverPhotoInline } from "./HandoverPhoto";
import { SummaryLink } from "./ui";

function ShortState({ s }: { s: CorpShort }) {
  if (s.status === "open") return <StatusPill tone="warning">Open</StatusPill>;
  if (s.status === "closed") return <StatusPill tone="pending">Closed: {s.closedReason ?? ""}</StatusPill>;
  return <StatusPill tone={s.taskStatus === "done" ? "active" : "info"}>{s.taskStatus === "done" ? "Topped up" : "Top-up packing"}</StatusPill>;
}

/**
 * One part handed over (spec 4.4.3; choices E–J): the photo, the receiver (last 4 digits), how it was checked, who
 * handed it over, the order after it, the boxes in it, and the order's shorts (choice H).
 */
export default function HandoverPanel({ h, closeHref }: { h: HandoverDetail; closeHref: string }) {
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-18 font-semibold text-ink">
              {h.company} · {h.part}
            </h2>
            <p className="text-14 text-ink-tertiary">
              {h.code} · {h.at} · {plural(h.boxes, "box", "boxes")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {h.check === "otp" ? (
              <StatusPill tone="active">OTP</StatusPill>
            ) : h.check === "override" ? (
              <StatusPill tone="warning">Admin override</StatusPill>
            ) : (
              <StatusPill tone="pending">Not checked</StatusPill>
            )}
            <CloseLink href={closeHref} />
          </div>
        </div>

        {h.hasPhoto ? (
          <HandoverPhotoInline handoverId={h.id} />
        ) : (
          <div className="flex h-[200px] items-center justify-center rounded-8 bg-surface-tertiary text-14 text-ink-tertiary">
            No photo for this handover
          </div>
        )}

        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-14">
          <dt className="text-ink-tertiary">Receiver</dt>
          <dd className="text-ink">
            {h.receiver}
            {h.mobileLast4 ? ` · mobile ending ${h.mobileLast4}` : ""}
          </dd>
          <dt className="text-ink-tertiary">Check</dt>
          <dd className="text-ink">{h.checkText}</dd>
          <dt className="text-ink-tertiary">Handed by</dt>
          <dd className="text-ink">{h.handedBy}</dd>
          <dt className="text-ink-tertiary">Order after</dt>
          <dd className="text-ink">{h.after}</dd>
          {h.whatsapp && (
            <>
              <dt className="text-ink-tertiary">WhatsApp to runners</dt>
              <dd className="text-ink">{h.whatsapp}</dd>
            </>
          )}
        </dl>

        <SummaryLink url={h.summaryUrl} />

        <Section title="Boxes in this part">
          {h.list.length === 0 ? (
            <p className="text-14 text-ink-tertiary">No box is recorded for this part.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {h.list.map((b) => (
                <li key={b.code} className="grid grid-cols-[80px_minmax(0,1fr)_48px] gap-x-3 text-14">
                  <span className="font-medium text-ink">{b.code}</span>
                  <span className="text-ink">{b.what}</span>
                  <span className="text-right text-12 text-ink-tertiary">{b.zone ?? ""}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Shorts on this order">
          {h.shorts.length === 0 ? (
            <p className="text-14 text-ink-tertiary">No short reported.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {h.shorts.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2 text-14">
                  <span className={s.status === "open" ? "font-semibold text-on-tint-orange" : "text-ink-secondary"}>Short: {shortWhat(s)}</span>
                  <span className="text-ink-tertiary">
                    · {SHORT_SOURCE[s.source]} · {IST.format(new Date(s.reportedAt))}
                  </span>
                  <ShortState s={s} />
                </li>
              ))}
            </ul>
          )}
          <Link href={corporateHref("orders", { order: h.code })} className="text-14 text-link underline decoration-dashed underline-offset-4">
            Open in Orders
          </Link>
        </Section>
      </div>
    </Card>
  );
}
