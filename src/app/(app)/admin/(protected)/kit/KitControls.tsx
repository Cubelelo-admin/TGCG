"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, DataTable, EmptyState, Icon, StatusPill, type ColumnDef } from "@/components/ds";
import { postKit } from "./ScanInput";
import { HandoverPhotoButton, OverrideCodeButton, ReceiversButton } from "./ReceiverControls";
import { CreateOrderButton } from "./CorporateOrders";
import type { CorpHandoverInfo } from "@/lib/corporate-shared";

export function ChannelToggle({
  eventId,
  pocName,
  corporate,
  total,
  locked = false,
}: {
  eventId: string;
  pocName: string;
  corporate: number;
  total: number;
  /** The company has a corporate order (0047): its runners stay corporate. */
  locked?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const isCorporate = corporate > 0;

  async function toggle() {
    setBusy(true);
    setMsg(null);
    const res = await postKit({
      action: "set-channel",
      eventId,
      pocName,
      channel: isCorporate ? "expo" : "corporate",
    });
    setBusy(false);
    if (!res.ok) setMsg(res.message ?? "Failed");
    else if (res.message) setMsg(res.message);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <StatusPill tone={isCorporate ? "info" : "pending"}>
        {isCorporate ? `Corporate (${corporate}/${total})` : "Expo"}
      </StatusPill>
      {locked ? (
        <span className="text-12 text-ink-tertiary">Has an order</span>
      ) : (
        <Button size="sm" onClick={toggle} disabled={busy}>
          <Icon name="swap" size={14} />
          {isCorporate ? "Move to expo" : "Make corporate (day 0)"}
        </Button>
      )}
      {msg && (
        <span className="rounded-4 bg-tint-orange px-1.5 py-1 text-12 font-medium text-on-tint-orange">{msg}</span>
      )}
    </div>
  );
}

type PocRow = { poc_name: string; paid_count: number; corporate_count: number; boxed_count: number };

const ORDER_STATUS: Record<string, string> = { picking: "Packing", ready: "Ready", fulfilled: "Handed over", cancelled: "Cancelled" };

/** POC summary table: paid counts, the channel toggle and, for a corporate company, Create order or its order (0047). */
export function PocTable({
  eventId,
  pocs,
  handover = {},
  orders = {},
}: {
  eventId: string;
  pocs: PocRow[];
  /** 0048: receivers, the order's boxes and its handover parts per company (kit_group = POC name). */
  handover?: Record<string, CorpHandoverInfo>;
  /** 0047: each company's corporate order. */
  orders?: Record<string, { code: string; status: string }>;
}) {
  const columns: ColumnDef<PocRow>[] = [
    {
      key: "poc",
      header: "POC / group",
      render: (p) => <span className="font-medium">{p.poc_name}</span>,
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      width: 90,
      render: (p) => <span className="tabular-nums">{Number(p.paid_count)}</span>,
    },
    {
      key: "channel",
      header: "Channel",
      render: (p) => {
        const order = orders[p.poc_name];
        const corporate = Number(p.corporate_count) > 0;
        return (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <ChannelToggle
              eventId={eventId}
              pocName={p.poc_name}
              corporate={Number(p.corporate_count)}
              total={Number(p.paid_count)}
              locked={!!order}
            />
            {order ? (
              <StatusPill tone={order.status === "ready" ? "active" : order.status === "picking" ? "warning" : "pending"}>
                Order <span className="font-mono">{order.code}</span> · {ORDER_STATUS[order.status] ?? order.status}
              </StatusPill>
            ) : (
              corporate && <CreateOrderButton eventId={eventId} company={p.poc_name} />
            )}
            {corporate && <CorporateHandoverControls eventId={eventId} group={p.poc_name} info={handover[p.poc_name]} />}
          </div>
        );
      },
    },
  ];

  return (
    <DataTable
      columns={columns}
      rows={pocs}
      rowKey={(p) => p.poc_name}
      minWidth={640}
      empty={<EmptyState title="No POC groups for this event" />}
    />
  );
}

/**
 * 0042: who may collect, the override code while the order isn't fully handed over, and the photo of each part.
 * 0048: the company's order goes out in parts (one pill and photo per part), with how many boxes are out so far.
 */
function CorporateHandoverControls({ eventId, group, info }: { eventId: string; group: string; info?: CorpHandoverInfo }) {
  const handovers = info?.handovers ?? [];
  const open = info?.openBoxes ?? 0;
  const total = info?.totalBoxes ?? 0;
  // kit_corp_override_code's rule (choice P): an order with a box still to go out, or one not yet fulfilled.
  const canOverride = !!info?.hasOrder && (!info.fulfilled || open > 0);
  return (
    <>
      <ReceiversButton eventId={eventId} group={group} receivers={info?.receivers ?? []} />
      {canOverride && <OverrideCodeButton eventId={eventId} group={group} />}
      {handovers.map((h) => (
        <Fragment key={h.id}>
          <StatusPill tone="active">
            Handed to {h.receiverName}
            {h.verifiedBy === "otp" ? " · OTP" : h.verifiedBy === "override" ? " · admin override" : " · not checked"}
            {` · ${h.boxCount} box${h.boxCount === 1 ? "" : "es"}`}
          </StatusPill>
          {h.hasPhoto && <HandoverPhotoButton handoverId={h.id} />}
        </Fragment>
      ))}
      {handovers.length > 0 && open > 0 && (
        <StatusPill tone="warning">
          {total - open} of {total} boxes handed over
        </StatusPill>
      )}
    </>
  );
}
