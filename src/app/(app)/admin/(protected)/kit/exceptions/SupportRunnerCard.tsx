"use client";

import { useState } from "react";
import Link from "next/link";
import { Banner, Button, Card, Icon, Modal, StatusPill, TextField, buttonClass, type StatusTone } from "@/components/ds";
import type { CorpRunnerStatus } from "@/lib/corporate-shared";
import { kitText, orderText, stamp, who, type SupportRunner } from "@/lib/support-shared";
import { HandoverPhotoButton } from "../ReceiverControls";
import { postExpo } from "../expo-client";
import ChangeKit from "./ChangeKit";

/** The corporate pill (0048, choice R): where the runner's company order is. */
function corpText(kitGroup: string | null, c: CorpRunnerStatus | null): string {
  const head = `Corporate: ${c?.company ?? kitGroup ?? "no company"}`;
  if (!c) return head;
  switch (c.state) {
    case "no_order":
      return `${head} · no order yet`;
    case "not_in_order":
      return `${head} · not in order ${c.orderCode}`;
    case "packing":
      return `${head} · order ${c.orderCode} · packing`;
    case "ready":
      return `${head} · order ${c.orderCode} · ready${c.zones.length ? ` in ${c.zones.join(", ")}` : ""}`;
    case "partly":
      return `${head} · order ${c.orderCode} · ${c.boxesOut} of ${c.boxesTotal} ${c.boxesTotal === 1 ? "box" : "boxes"} handed over`;
    case "handed":
      return `${head} · order ${c.orderCode}`;
  }
}

type Panel = "kit" | "close" | "cancel" | null;

/**
 * One runner on the support desk (0051, plan Task 7 Step 3): the desk remark and how it was closed, the kit the runner
 * collects, an open expo order. Change kit, Close remark (a note, inline confirm), Cancel order (a reason, inline
 * confirm), Mark collected. isAdmin false (a super user): the mobile is masked by the server and there is no
 * Registrations link.
 */
export default function SupportRunnerCard({
  eventId,
  runner: r,
  isAdmin,
  onDone,
}: {
  eventId: string;
  runner: SupportRunner;
  isAdmin: boolean;
  /** After a change: the banner to show; the caller reloads the runner and its list. */
  onDone: (ok: boolean, message: string) => void;
}) {
  const [panel, setPanelState] = useState<Panel>(null);
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [collectOpen, setCollectOpen] = useState(false);
  const [collectReason, setCollectReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setPanel(p: Panel) {
    setError(null);
    setPanelState(p);
  }

  const paid = r.paymentStatus === "paid";
  const corporate = r.channel === "corporate";
  const corp = r.corporate;
  const part = corp?.state === "handed" ? corp.lastHandover : null;
  const collected = r.bagStatus === "collected" || !!corp?.collected || r.collected;
  const order = !corporate ? r.openOrder : null;
  const remark = r.deskRemark;

  const canKit = paid && !corporate && !collected;
  const canClose = !!remark?.open;
  const canCancel = !!order;
  const canCollect = paid && !corporate && !collected;

  async function run(body: Record<string, unknown>, after?: () => void) {
    setBusy(true);
    setError(null);
    const res = await postExpo({ eventId, ...body });
    setBusy(false);
    if (!res.ok) {
      setError(res.message ?? "Failed: try again");
      return;
    }
    after?.();
    setPanelState(null);
    onDone(true, res.message ?? `Done: ${r.name}`);
  }

  const bagTone: StatusTone = collected || r.bagStatus === "ready" ? "active" : "warning";

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-baseline gap-2 text-18 font-semibold text-ink">
            {r.name}
            <span className="font-mono text-14 font-normal text-ink-muted">{r.bib ?? ""}</span>
          </h2>
          <p className="mt-1 text-14 text-ink-tertiary">
            {r.category}
            {r.child ? "" : ` · T-shirt ${r.tshirt ?? "-"}`} · {r.phone ?? "no phone"}
            {r.idLast4 ? ` · ID last 4: ${r.idLast4}` : ""}
          </p>
        </div>
        <p className="font-mono text-14 text-ink-muted">{r.registrationCode ?? "no pass yet"}</p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <StatusPill tone={paid ? "active" : "expired"}>{paid ? "Paid" : r.paymentStatus}</StatusPill>
        <StatusPill tone={corporate ? "warning" : "pending"}>{corporate ? corpText(r.kitGroup, corp) : "Expo"}</StatusPill>
        {part && (
          <StatusPill tone="active">
            Handed over to {part.receiverName}
            {part.verifiedBy === "otp" ? " · OTP" : part.verifiedBy === "override" ? " · admin override" : " · not checked"}
            {` · ${part.at}`}
          </StatusPill>
        )}
        {isAdmin && part?.hasPhoto && <HandoverPhotoButton handoverId={part.id} />}
        {r.bagCode && (
          <StatusPill tone={bagTone}>
            Bag {r.bagCode}: {r.bagStatus?.replace("_", " ")}
          </StatusPill>
        )}
        {order && <StatusPill tone="info">{orderText(order)}</StatusPill>}
      </div>

      <div className="mt-4 space-y-2">
        {remark &&
          (remark.open ? (
            <div className="rounded-6 border border-[#FEDF89] bg-tint-orange px-3 py-2 text-14 text-on-tint-orange">
              <span className="font-semibold">Desk remark: </span>
              {remark.text}
              <span className="mt-0.5 block text-12">
                Set by {who(remark.setBy)}
                {remark.setAt ? ` · ${stamp(remark.setAt)}` : ""}
              </span>
            </div>
          ) : (
            <div className="rounded-6 border border-line-secondary px-3 py-2 text-14 text-ink-secondary">
              <span className="font-semibold">Desk remark: </span>
              {remark.text}
              <span className="mt-0.5 block text-12 text-ink-tertiary">
                Closed by {who(remark.doneBy)} · {stamp(remark.doneAt, true)}
                {remark.note ? ` · ${remark.note}` : ""}
              </span>
            </div>
          ))}
        {r.specialRemark && (
          <p className="text-14 text-ink-tertiary">
            <span className="font-semibold">Special remark: </span>
            {r.specialRemark.text} · Special task: {r.specialRemark.done ? "done" : "open"}
          </p>
        )}
        {paid && !corporate && (
          <p className="text-14 text-ink">
            <span className="font-semibold">Collects: </span>
            {kitText(r.kit)}
            {r.savedKit && <span className="text-ink-tertiary"> (set by the support desk)</span>}
          </p>
        )}
        {!paid && (
          <Banner tone="danger">
            <span className="text-14">Not paid. Collect payment and mark it paid in Registrations.</span>
            {isAdmin && (
              <div className="mt-2">
                <Link
                  href={{ pathname: "/admin/registrations", query: { q: r.name, field: "name" } }}
                  className={buttonClass({ variant: "outline", size: "sm" })}
                >
                  Open in Registrations
                </Link>
              </div>
            )}
          </Banner>
        )}
        {paid && corporate && (
          <p className="text-14 text-ink-tertiary">
            Corporate runner: the kit goes in the company&apos;s order boxes to the company rep on day 0, not through this desk.
          </p>
        )}
        {collected && (
          <p className="flex items-center gap-1.5 text-14 font-medium text-on-tint-green">
            <Icon name="checkCircle" size={16} />
            Kit already collected.
          </p>
        )}
      </div>

      {(canKit || canClose || canCancel || canCollect) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-secondary pt-4">
          {canKit && (
            <Button disabled={busy} onClick={() => setPanel(panel === "kit" ? null : "kit")}>
              <Icon name="shirt" size={16} />
              Change kit
            </Button>
          )}
          {canClose && (
            <Button disabled={busy} onClick={() => setPanel(panel === "close" ? null : "close")}>
              <Icon name="check" size={16} />
              Close remark
            </Button>
          )}
          {canCancel && (
            <Button disabled={busy} onClick={() => setPanel(panel === "cancel" ? null : "cancel")}>
              <Icon name="close" size={16} />
              Cancel order
            </Button>
          )}
          {canCollect && (
            <Button disabled={busy} onClick={() => setCollectOpen(true)}>
              <Icon name="handover" size={16} />
              Mark collected
            </Button>
          )}
        </div>
      )}

      {panel && error && (
        <div className="mt-3">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}

      {panel === "kit" && (
        <div className="mt-3">
          <ChangeKit
            eventId={eventId}
            runner={r}
            onClose={() => setPanel(null)}
            onDone={(ok, message) => {
              setPanelState(null);
              onDone(ok, message);
            }}
          />
        </div>
      )}

      {panel === "close" && (
        <div className="mt-3 rounded-8 border border-line-secondary p-3">
          <TextField
            id={`close-note-${r.registrationId}`}
            label="Note"
            value={note}
            maxLength={200}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional, e.g. told the runner, no change needed"
          />
          <p className="mt-3 text-14 text-ink">Close {r.name}&apos;s desk remark? The desk can then make their order.</p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="dark"
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  { action: "support-remark-close", registrationId: r.registrationId, note: note.trim() || null },
                  () => setNote("")
                )
              }
            >
              Yes, close it
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setPanel(null)}>
              Keep it open
            </Button>
          </div>
        </div>
      )}

      {panel === "cancel" && order && (
        <div className="mt-3 rounded-8 border border-line-secondary p-3">
          <TextField
            id={`cancel-reason-${r.registrationId}`}
            label="Reason"
            required
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. kit changed at the support desk"
          />
          <p className="mt-3 text-14 text-ink">Cancel {order.code}? Picked items go back to the floor.</p>
          <div className="mt-2 flex gap-2">
            <Button
              variant="dark"
              size="sm"
              disabled={busy || reason.trim().length < 3}
              onClick={() => void run({ action: "support-cancel-order", orderId: order.id, reason: reason.trim() }, () => setReason(""))}
            >
              Yes, cancel
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setPanel(null)}>
              Keep it
            </Button>
          </div>
        </div>
      )}

      {canCollect && (
        <Modal
          open={collectOpen}
          title="Hand over at the desk"
          subtitle="No scan"
          icon="handover"
          onClose={() => setCollectOpen(false)}
          footer={
            <>
              <Button size="sm" onClick={() => setCollectOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="dark"
                disabled={busy || collectReason.trim().length < 3}
                onClick={() =>
                  void run({ action: "support-collect", registrationId: r.registrationId, reason: collectReason.trim() }, () => {
                    setCollectOpen(false);
                    setCollectReason("");
                  })
                }
              >
                Mark collected
              </Button>
            </>
          }
        >
          <div className="space-y-3 pt-4">
            {error && <Banner tone="danger">{error}</Banner>}
            <p className="text-14 text-ink-tertiary">Mark {r.name}&apos;s kit as collected without a scan.</p>
            <TextField
              id={`collect-reason-${r.registrationId}`}
              label="Reason"
              required
              value={collectReason}
              onChange={(e) => setCollectReason(e.target.value)}
              placeholder="Reason, e.g. pass lost, ID checked"
            />
          </div>
        </Modal>
      )}
    </Card>
  );
}
