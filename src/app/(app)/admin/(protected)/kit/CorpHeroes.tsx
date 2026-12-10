"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Icon, SearchInput, StatusPill } from "@/components/ds";
import { postExpo } from "./expo-client";

/** A corporate order's SUPERHERO BIBs: due (what the support desk set) and packed. */
export interface HeroOrder {
  id: string;
  code: string;
  company: string;
  status: string;
  heroes: { due: number; packed: number };
}

/**
 * The SUPERHERO BIBs on one corporate order (0051, choice L): a number and Save. Adding makes a task like a top-up;
 * the number never goes below what is packed (kit_corp_heroes says so). Used on the Kit page: in its Corporate
 * SUPERHERO BIBs card (CorpHeroesCard) and in its corporate orders.
 */
export function HeroesControl({
  eventId,
  order,
  onSaved,
}: {
  eventId: string;
  order: HeroOrder;
  onSaved: (ok: boolean, message: string) => void;
}) {
  const [qty, setQty] = useState(String(order.heroes.due));
  const [busy, setBusy] = useState(false);
  const n = Number(qty);
  const valid = qty.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 1000;

  async function save() {
    if (!valid) return;
    setBusy(true);
    const res = await postExpo({ action: "corp-heroes", eventId, orderId: order.id, qty: n });
    setBusy(false);
    onSaved(res.ok, res.message ?? (res.ok ? "Saved" : "Could not save: try again"));
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <span className="text-14 text-ink-secondary">
        SUPERHERO BIBs: <span className="font-semibold tabular-nums text-ink">{order.heroes.due}</span> ({order.heroes.packed} packed)
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={order.heroes.packed}
        max={1000}
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        aria-label={`SUPERHERO BIBs for ${order.code}`}
        className="h-9 w-20 rounded-6 border border-line bg-white px-2 text-14 tabular-nums text-ink"
      />
      <Button type="submit" size="sm" variant="dark" disabled={busy || !valid || n === order.heroes.due}>
        {busy ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

/** The support desk's second search: a company or an order code, then the SUPERHERO BIBs on each open order. */
export default function CorpHeroes({ eventId, onBanner }: { eventId: string; onBanner: (ok: boolean, message: string) => void }) {
  const [term, setTerm] = useState("");
  const [orders, setOrders] = useState<HeroOrder[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(t = term) {
    if (t.trim().length < 2) return;
    setBusy(true);
    const res = await postExpo<{ orders?: HeroOrder[] }>({ action: "corp-hero-orders", eventId, term: t.trim() });
    setBusy(false);
    if (!res.ok) return onBanner(false, res.message ?? "Search failed");
    setOrders(res.orders ?? []);
  }

  return (
    <Card title="Corporate SUPERHERO BIBs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
        className="flex flex-wrap gap-2"
      >
        <SearchInput
          type="text"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Company or order code"
          aria-label="Search corporate orders"
          className="min-w-[220px] flex-1"
        />
        <Button variant="dark" disabled={busy || term.trim().length < 2}>
          <Icon name="search" size={16} />
          Search
        </Button>
      </form>
      {orders?.length === 0 && (
        <div className="mt-3">
          <EmptyState title="No open corporate order found." />
        </div>
      )}
      {orders && orders.length > 0 && (
        <ul className="mt-3 divide-y divide-line-secondary">
          {orders.map((o) => (
            <li key={`${o.id}:${o.heroes.due}:${o.heroes.packed}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-14 font-semibold text-ink">{o.code}</span>
                <span className="text-14 text-ink">{o.company}</span>
                <StatusPill tone={o.status === "ready" ? "active" : "pending"}>{o.status === "ready" ? "Ready" : "Packing"}</StatusPill>
              </span>
              <HeroesControl
                eventId={eventId}
                order={o}
                onSaved={(ok, message) => {
                  onBanner(ok, message);
                  if (ok) void search();
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
