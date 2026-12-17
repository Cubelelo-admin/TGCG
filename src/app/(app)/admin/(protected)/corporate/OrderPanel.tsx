"use client";

import { Fragment, useState } from "react";
import { Button, Card, Icon, StatusPill, TextField } from "@/components/ds";
import {
  CORP_ITEM_LABEL,
  CORP_ITEM_NAME,
  SHORT_SOURCE,
  fmt,
  type CorpOrder,
  type CorpOrderLine,
  type CorpShort,
} from "@/lib/corporate-shared";
import { SIZES } from "@/lib/inventory-shared";
import { postExpo } from "../kit/expo-client";
import ShortForm, { type ShortInput } from "../kit/handover/ShortForm";
import { ORDER_PILL } from "./tabs";
import { Bar, CloseLink, IST, Section, SummaryLink, boxesText, orderStatusText, plural } from "./ui";

export type Answer = { ok: boolean; message?: string };
type Run = (body: Record<string, unknown>) => Promise<Answer>;

/** XS before S before M…; an unknown size last. */
const sizeRank = (s: string | null) => {
  const i = (SIZES as readonly string[]).indexOf(s ?? "");
  return i < 0 ? SIZES.length : i;
};

function lineName(l: CorpOrderLine) {
  return l.size ? `${CORP_ITEM_NAME[l.item]} ${l.size}` : CORP_ITEM_NAME[l.item];
}

/** "5 × T-shirt M", "2 × Bib clips", "1 × SUPERHERO BIB". */
export const shortWhat = (s: CorpShort) => `${fmt(s.qty)} × ${CORP_ITEM_LABEL[s.item]}${s.size ? ` ${s.size}` : ""}`;

/**
 * One corporate order (spec 4.3.3): Pack first, packed of due per item and size with each task's state, the SUPERHERO
 * BIBs (proposal 2) and the shorts with top-up and close. The old Kit page's Corporate orders card, one order at a time.
 */
export default function OrderPanel({
  eventId,
  order: o,
  run,
  reload,
  closeHref,
  readOnly = false,
}: {
  eventId: string;
  order: CorpOrder;
  run: Run;
  reload: () => Promise<void>;
  closeHref: string;
  /** View on Corporate (0058): no Pack first, SUPERHERO BIBs Save, Report short, Make top-up or Close short. */
  readOnly?: boolean;
}) {
  const open = o.status === "picking" || o.status === "ready";
  const [heroMsg, setHeroMsg] = useState<Answer | null>(null);

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-18 font-semibold text-ink">
              {o.code} · {o.company}
            </h2>
            <p className="text-14 text-ink-tertiary">
              {plural(o.runners, "runner")} · {boxesText(o.boxes)}
              {o.status === "picking" && o.zones.length ? ` · zone ${o.zones.join(", ")}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <StatusPill tone={ORDER_PILL[o.status]}>{orderStatusText(o)}</StatusPill>
            <CloseLink href={closeHref} />
          </div>
        </div>

        {open && !readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <PackFirst order={o} run={run} />
            <span className="text-12 text-ink-tertiary">Pack first orders are offered to pickers before the rest.</span>
          </div>
        )}
        {open && !readOnly && <BibPacket order={o} run={run} />}
        {open && readOnly && o.packFirst !== null && (
          <p>
            <StatusPill tone="info">Pack first · {o.packFirst}</StatusPill>
          </p>
        )}

        {o.summaryUrl && <SummaryLink url={o.summaryUrl} />}

        <Section title="Items · grey = packed, green = dropped in the zone">
          <div className="grid grid-cols-[minmax(74px,max-content)_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-14">
            {/* One block per item. After a top-up an item has a done task and the top-up's task: a pill each. */}
            {[...new Set(o.tasks.map((t) => t.item))].map((item) => (
              <Fragment key={item}>
                <p className="col-span-3 mt-1 flex flex-wrap items-center gap-2 border-t border-line-secondary pt-2 font-medium text-ink first:mt-0 first:border-0 first:pt-0">
                  {CORP_ITEM_LABEL[item]}
                  {o.tasks
                    .filter((t) => t.item === item)
                    .map((t) => (
                      <StatusPill key={t.id} tone={t.status === "done" ? "active" : t.stuck ? "expired" : t.status === "queued" ? "pending" : "info"}>
                        {t.topup ? `Top-up: ${t.state}` : t.state}
                      </StatusPill>
                    ))}
                </p>
                {o.lines
                  .filter((l) => l.item === item)
                  .sort((a, b) => sizeRank(a.size) - sizeRank(b.size))
                  .map((l) => (
                    <Fragment key={`${l.item}|${l.size ?? ""}`}>
                      <span className="text-12 text-ink-secondary">{lineName(l)}</span>
                      {l.separately ? (
                        <>
                          <Bar due={l.due} packed={l.due} dropped={l.due} />
                          <span className="whitespace-nowrap text-right text-12 tabular-nums text-ink-tertiary">
                            <span className="text-ink">{fmt(l.due)}</span> handed over separately
                          </span>
                        </>
                      ) : (
                        <>
                          <Bar due={l.due} packed={l.packed} dropped={l.dropped} />
                          <span className="whitespace-nowrap text-right text-12 tabular-nums text-ink-tertiary">
                            <span className="text-ink">{fmt(l.packed)}</span> of {fmt(l.due)} packed · {fmt(l.dropped)} dropped
                          </span>
                        </>
                      )}
                    </Fragment>
                  ))}
              </Fragment>
            ))}
          </div>
        </Section>

        {open && (
          <Section title="SUPERHERO BIBs">
            {!readOnly && (
              <HeroesControl
                key={`${o.id}:${o.heroes.due}`}
                eventId={eventId}
                order={o}
                onSaved={(ok, message) => {
                  setHeroMsg({ ok, message });
                  if (ok) void reload();
                }}
              />
            )}
            <p className="text-12 text-ink-tertiary">
              For the company&apos;s child runners. {fmt(o.heroes.due)} due · {fmt(o.heroes.packed)} packed.
            </p>
            {heroMsg && <p className={`text-14 ${heroMsg.ok ? "text-on-tint-green" : "text-[#B42318]"}`}>{heroMsg.message}</p>}
          </Section>
        )}

        {o.status !== "cancelled" && (
          <Section title="Shorts">
            <OrderShorts order={o} run={run} readOnly={readOnly} />
            {!readOnly && (
              <p className="text-12 text-ink-tertiary">Close asks why there is no top-up. A top-up box goes out in the next part of the handover.</p>
            )}
          </Section>
        )}

        {o.late > 0 && (
          <p className="border-t border-line-secondary pt-3 text-12 text-ink-tertiary">
            {plural(o.late, "runner")} of {o.company} {o.late === 1 ? "isn't" : "aren't"} in this order (paid after it was made):
            they collect at the Expo.
          </p>
        )}
      </div>
    </Card>
  );
}

/**
 * Pack first (0050, choice I) for an order not handed over: Pack first (outline), or, once marked, the pill
 * "Pack first · 1" (its place among the marked orders) and Unmark.
 */
/**
 * 0077: the order's BIBs, grouped by hand, as one packet: the label prints at the station and the packet goes straight
 * to the handover (no picker, no zone). The BIBs still to pack: its runners' BIB numbers and the SUPERHERO BIBs.
 */
function BibPacket({ order, run }: { order: CorpOrder; run: Run }) {
  const [station, setStation] = useState("P1");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const left = (item: "bib" | "superhero") =>
    order.lines.filter((l) => l.item === item && !l.separately).reduce((n, l) => n + Math.max(l.due - l.packed, 0), 0);
  const bibs = left("bib");
  const heroes = left("superhero");
  if (bibs === 0 && heroes === 0 && !answer) return null;
  const what = [bibs ? plural(bibs, "BIB") : "", heroes ? plural(heroes, "SUPERHERO BIB") : ""].filter(Boolean).join(" + ");

  async function print() {
    setBusy(true);
    setAnswer(null);
    const res = await run({ action: "bib-packet", orderId: order.id, station: station.trim().toUpperCase() });
    setBusy(false);
    setAnswer(res);
  }

  return (
    <div className="flex flex-col gap-2 rounded-8 border border-line bg-surface-secondary p-3">
      {what && (
        <>
          <p className="text-14 text-ink">
            <span className="font-semibold">BIB packet</span> · {what} still to pack. Grouped by hand? Print its label: the packet
            goes straight to the handover.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-12 text-ink-tertiary">
              Printer
              <input
                value={station}
                onChange={(e) => setStation(e.target.value)}
                maxLength={20}
                className="h-8 w-16 rounded-6 border border-line bg-white px-2 text-14 uppercase text-ink"
                aria-label="Print station"
              />
            </label>
            <Button size="sm" variant="dark" disabled={busy || !station.trim()} onClick={() => void print()}>
              <Icon name="print" size={14} />
              Print BIB packet label
            </Button>
          </div>
        </>
      )}
      {answer && (
        <p role={answer.ok ? "status" : "alert"}>
          <StatusPill tone={answer.ok ? "active" : "warning"}>{answer.message ?? (answer.ok ? "Done" : "Try again")}</StatusPill>
        </p>
      )}
    </div>
  );
}

function PackFirst({ order, run }: { order: CorpOrder; run: Run }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(on: boolean) {
    setBusy(true);
    setError(null);
    const res = await run({ action: "pack-first", orderId: order.id, on });
    setBusy(false);
    if (!res.ok) setError(res.message ?? "Try again");
  }

  return (
    <>
      {order.packFirst !== null ? (
        <>
          <StatusPill tone="info">Pack first · {order.packFirst}</StatusPill>
          <Button size="sm" disabled={busy} onClick={() => void set(false)}>
            Unmark
          </Button>
        </>
      ) : (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void set(true)}>
          Pack first
        </Button>
      )}
      {error && (
        <p role="alert" className="basis-full">
          <StatusPill tone="warning">{error}</StatusPill>
        </p>
      )}
    </>
  );
}

/**
 * The SUPERHERO BIBs on one corporate order (0051, choice L): a number and Save. Adding makes a task like a top-up;
 * the number never goes below what is packed (kit_corp_heroes says so).
 */
function HeroesControl({
  eventId,
  order,
  onSaved,
}: {
  eventId: string;
  order: CorpOrder;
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

/**
 * An order's shorts (0048, choices K, L, M): each with where it came from and when, and for an open one Make top-up
 * and Close (a reason in place, then Close short). Report short opens ShortForm, as at the desk.
 */
function OrderShorts({ order, run, readOnly }: { order: CorpOrder; run: Run; readOnly: boolean }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    const res = await run(body);
    setBusy(false);
    setNote({ ok: res.ok, text: res.message ?? (res.ok ? "Done" : "Try again") });
    return res;
  }

  async function report(s: ShortInput) {
    setFormError(null);
    setBusy(true);
    const res = await run({ action: "short", orderId: order.id, ...s });
    setBusy(false);
    if (!res.ok) return setFormError(res.message ?? "Could not record the short");
    setReporting(false);
    setNote({ ok: true, text: res.message ?? "Short recorded" });
  }

  async function close(shortId: string) {
    const res = await act({ action: "short-close", shortId, reason });
    if (res.ok) {
      setClosing(null);
      setReason("");
    }
  }

  return (
    <div>
      {order.shorts.length === 0 ? (
        <p className="mb-2 text-14 text-ink-tertiary">No short reported.</p>
      ) : (
        <ul className="mb-3 space-y-2">
          {order.shorts.map((s) => (
            <li key={s.id} className="text-14">
              <div className="flex flex-wrap items-center gap-2">
                <span className={s.status === "open" ? "font-semibold text-on-tint-orange" : "text-ink-secondary"}>Short: {shortWhat(s)}</span>
                <span className="text-ink-tertiary">
                  · {SHORT_SOURCE[s.source]} · {IST.format(new Date(s.reportedAt))}
                  {s.note ? ` · ${s.note}` : ""}
                </span>
                {s.status === "topped_up" ? (
                  <StatusPill tone={s.taskStatus === "done" ? "active" : "info"}>{s.taskStatus === "done" ? "Topped up" : "Top-up packing"}</StatusPill>
                ) : s.status === "closed" ? (
                  <StatusPill tone="pending">Closed: {s.closedReason ?? ""}</StatusPill>
                ) : readOnly ? (
                  <StatusPill tone="warning">Open</StatusPill>
                ) : closing !== s.id ? (
                  <>
                    <Button size="sm" variant="dark" disabled={busy} onClick={() => void act({ action: "topup", shortId: s.id })}>
                      <Icon name="package" size={14} />
                      Make top-up
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setClosing(s.id);
                        setReason("");
                      }}
                    >
                      Close
                    </Button>
                  </>
                ) : null}
              </div>
              {s.status === "open" && closing === s.id && !readOnly && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[220px] flex-1">
                    <TextField
                      id={`close-${s.id}`}
                      label="Why close it without a top-up?"
                      value={reason}
                      onChange={(e) => setReason(e.target.value.slice(0, 200))}
                      maxLength={200}
                      disabled={busy}
                    />
                  </div>
                  <Button disabled={busy} onClick={() => setClosing(null)}>
                    Cancel
                  </Button>
                  <Button variant="dark" disabled={busy || reason.trim().length < 3} onClick={() => void close(s.id)}>
                    <Icon name="check" size={16} />
                    Close short
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {readOnly ? null : reporting ? (
        <ShortForm
          onSubmit={(s) => void report(s)}
          onCancel={() => {
            setReporting(false);
            setFormError(null);
          }}
          busy={busy}
          error={formError}
        />
      ) : (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => {
            setReporting(true);
            setNote(null);
          }}
        >
          <Icon name="alert" size={14} />
          Report short
        </Button>
      )}
      {note && (
        <p
          role={note.ok ? "status" : "alert"}
          className={`mt-2 w-fit rounded-4 px-1.5 py-1 text-12 font-medium ${note.ok ? "bg-tint-green text-on-tint-green" : "bg-tint-orange text-on-tint-orange"}`}
        >
          {note.text}
        </p>
      )}
    </div>
  );
}
