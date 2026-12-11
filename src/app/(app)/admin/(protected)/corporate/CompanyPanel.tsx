"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner, Button, Card, Icon, StatusPill, TextField } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import { fmt, type CorpPreview } from "@/lib/corporate-shared";
import type { CompanyDetail } from "@/lib/corporate-page";
import { SIZES } from "@/lib/inventory-shared";
import { ResultBanner, postKit, type Banner as Note } from "../kit/ScanInput";
import { postCorp } from "../kit/corporate-client";
import { ORDER_PILL, corporateHref } from "./tabs";
import { CloseLink, Section, boxesText, orderStatusText, plural } from "./ui";

/** XS before S before M…; an unknown size last. */
const sizeRank = (s: string) => {
  const i = (SIZES as readonly string[]).indexOf(s);
  return i < 0 ? SIZES.length : i;
};

/** Why Create order is off, in the words of the plan ("3 runners have no T-shirt size: fix them first"). */
function blockedReason(p: CorpPreview): string | null {
  if (p.canCreate) return null;
  if (p.noBib) return `${plural(p.noBib, "runner")} ${p.noBib === 1 ? "has" : "have"} no BIB number: fix them first`;
  if (p.noSize) return `${plural(p.noSize, "runner")} ${p.noSize === 1 ? "has" : "have"} no T-shirt size: fix them first`;
  return "Nothing to pack for this company";
}

/**
 * One company (spec 4.2.3): its channel, its order or the Create order preview, its receivers (proposal 1: out of the
 * pop-up; last 4 digits only), the override code, and the parts handed over. The same kit and corporate API actions
 * as the old Kit page; every ok change refreshes the page.
 */
/**
 * One company: channel, order, receivers, override code, parts handed over. readOnly (View on Corporate, 0058): no Make
 * expo / corporate, Create order, Add or Remove receiver, and no Override code section.
 */
export default function CompanyPanel({
  eventId,
  c,
  closeHref,
  readOnly = false,
}: {
  eventId: string;
  c: CompanyDetail;
  closeHref: string;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [note, setNote] = useState<Note>(null);
  const corporate = c.corporate > 0;

  async function run(post: () => Promise<{ ok: boolean; message?: string }>, done = "Done"): Promise<boolean> {
    setNote(null);
    const res = await post();
    setNote({ ok: res.ok, text: res.message ?? (res.ok ? done : "Try again") });
    router.refresh();
    return res.ok;
  }

  return (
    <Card>
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-18 font-semibold text-ink">{c.name}</h2>
            <p className="text-14 text-ink-tertiary">{plural(c.paid, "paid runner")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <StatusPill tone={corporate ? "info" : "pending"}>{corporate ? "Corporate" : "Expo"}</StatusPill>
            <CloseLink href={closeHref} />
          </div>
        </div>
        <ResultBanner banner={note} onDismiss={() => setNote(null)} />

        <Channel c={c} eventId={eventId} run={run} readOnly={readOnly} />
        {corporate && (c.order ? <OrderLine c={c} /> : <CreateOrder c={c} eventId={eventId} run={run} readOnly={readOnly} />)}
        {corporate && <Receivers c={c} eventId={eventId} run={run} readOnly={readOnly} />}
        {c.canOverride && !readOnly && <OverrideCode group={c.name} eventId={eventId} />}
        {c.parts.length > 0 && (
          <Section title="Handed over">
            <ul className="flex flex-col gap-1.5">
              {c.parts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 text-14">
                  <span>
                    Part {p.no} · {p.at} · {p.receiver} · {p.check === "otp" ? "OTP" : p.check === "override" ? "admin override" : "not checked"}{" "}
                    · {plural(p.boxes, "box", "boxes")}
                  </span>
                  {p.hasPhoto && (
                    <Link href={corporateHref("handovers", { part: p.id })} className="text-link underline decoration-dashed underline-offset-4">
                      Photo
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </Card>
  );
}

type Run = (post: () => Promise<{ ok: boolean; message?: string }>, done?: string) => Promise<boolean>;

/** The old Kit page's ChannelToggle: Make expo / Make corporate; locked once the company has an order (0047). */
function Channel({ c, eventId, run, readOnly }: { c: CompanyDetail; eventId: string; run: Run; readOnly: boolean }) {
  const [busy, setBusy] = useState(false);
  const corporate = c.corporate > 0;
  async function toggle() {
    setBusy(true);
    await run(() => postKit({ action: "set-channel", eventId, pocName: c.name, channel: corporate ? "expo" : "corporate" }));
    setBusy(false);
  }
  return (
    <Section title="Channel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-14 text-ink">
          {corporate ? `Corporate: ${fmt(c.corporate)} of ${fmt(c.paid)} runners` : "Expo: the runners collect at a desk"}
        </span>
        {!c.order && !readOnly && (
          <Button size="sm" onClick={() => void toggle()} disabled={busy}>
            <Icon name="swap" size={14} />
            {corporate ? "Make expo" : "Make corporate"}
          </Button>
        )}
      </div>
      {c.order && <p className="text-12 text-ink-tertiary">Locked: the company has an order.</p>}
    </Section>
  );
}

function OrderLine({ c }: { c: CompanyDetail }) {
  const o = c.order!;
  return (
    <Section title="Order">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-14 font-semibold text-ink">{o.code}</span>
          <StatusPill tone={ORDER_PILL[o.status]}>{orderStatusText(o)}</StatusPill>
        </span>
        <Link href={corporateHref("orders", { order: o.code })} className="text-14 text-link underline decoration-dashed underline-offset-4">
          Open in Orders
        </Link>
      </div>
      <p className="text-12 text-ink-tertiary">{boxesText(o.boxes)}</p>
    </Section>
  );
}

/** The old Kit page's Create order preview, shown at once (open question 5). No runner names: counts and BIB numbers. */
function CreateOrder({ c, eventId, run, readOnly }: { c: CompanyDetail; eventId: string; run: Run; readOnly: boolean }) {
  const [busy, setBusy] = useState(false);
  const p = c.preview;
  async function create() {
    setBusy(true);
    await run(() => postCorp<{ code?: string }>({ action: "create", eventId, company: c.name }), "Created");
    setBusy(false);
  }
  if (!p) return null;
  const reason = p.ok ? blockedReason(p) : null;
  return (
    <Section title="Order">
      {!p.ok ? (
        <Banner tone="danger">{p.message ?? "Try again"}</Banner>
      ) : (
        <>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-14">
            <dt className="text-ink-tertiary">Runners</dt>
            <dd className="text-ink">
              {fmt(p.runners ?? 0)}
              {p.leftOut ? <span className="text-ink-tertiary"> · {fmt(p.leftOut)} already collected: left out</span> : null}
            </dd>
            <dt className="text-ink-tertiary">BIBs</dt>
            <dd className="text-ink">
              {p.bibs
                ? `${fmt(p.bibs)} in ${plural(p.bibRuns?.length ?? 0, "run")}: ${(p.bibRuns ?? [])
                    .map((r) => (r.count === 1 ? `${r.from}` : `${r.from}–${r.to}`))
                    .join(", ")}`
                : "None"}
            </dd>
            <dt className="text-ink-tertiary">T-shirts</dt>
            <dd className="text-ink">
              {Object.keys(p.tshirts ?? {}).length
                ? Object.entries(p.tshirts ?? {})
                    .sort(([a], [b]) => sizeRank(a) - sizeRank(b))
                    .map(([s, n]) => `${s} ${fmt(n)}`)
                    .join(" · ")
                : "None"}
            </dd>
            {p.superhero ? (
              <>
                <dt className="text-ink-tertiary">SUPERHERO BIBs</dt>
                <dd className="text-ink">{fmt(p.superhero)} (children)</dd>
              </>
            ) : null}
            <dt className="text-ink-tertiary">PACK</dt>
            <dd className="text-ink">{p.pack ? `${fmt(p.pack)} each of bag, bottle, napkin and bib clip set` : "None"}</dd>
            <dt className="text-ink-tertiary">Tasks</dt>
            <dd className="text-ink">
              {fmt(p.tasks ?? 0)}: one per item, each to a picker with that item
              {p.superhero ? " (SUPERHERO BIB: a BIB picker)" : ""}
            </dd>
          </dl>
          {(p.noBib || p.noSize) && reason ? <Banner tone="danger">{reason}</Banner> : null}
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" variant="dark" onClick={() => void create()} disabled={busy || !p.canCreate}>
                <Icon name="check" size={14} />
                {busy ? "Creating…" : "Create order"}
              </Button>
              <span className="text-12 text-ink-tertiary">Locks the runners&apos; BIB, category, T-shirt size, kit and channel.</span>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

/** The old Kit page's Receivers pop-up, in the panel (proposal 1). Last 4 digits only (open question 1). Up to 3. */
function Receivers({ c, eventId, run, readOnly }: { c: CompanyDetail; eventId: string; run: Run; readOnly: boolean }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const full = c.receivers.length >= 3;

  async function add() {
    setBusy(true);
    const ok = await run(() => postKit({ action: "receiver-add", eventId, group: c.name, name, mobile }));
    setBusy(false);
    if (ok) {
      setName("");
      setMobile("");
      setAdding(false);
    }
  }

  async function remove(id: string) {
    setRemoving(null);
    setBusy(true);
    await run(() => postKit({ action: "receiver-remove", receiverId: id }));
    setBusy(false);
  }

  return (
    <Section
      title={`Receivers · ${c.receivers.length} of 3`}
      actions={
        !readOnly && !full && !adding ? (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Icon name="userPlus" size={14} />
            Add receiver
          </Button>
        ) : undefined
      }
    >
      <p className="text-12 text-ink-tertiary">Only these people can collect the boxes on day 0. The handover desk sends each a WhatsApp code.</p>
      {c.receivers.length === 0 ? (
        <p>
          <StatusPill tone="warning">No receiver: the boxes can&apos;t be handed over</StatusPill>
        </p>
      ) : (
        <ul className="flex flex-col">
          {c.receivers.map((r) =>
            removing === r.id && !readOnly ? (
              <li key={r.id} className="py-1">
                <InlineConfirm danger confirmLabel="Remove" cancelLabel="Keep" busy={busy} onConfirm={() => void remove(r.id)} onCancel={() => setRemoving(null)}>
                  Remove <span className="font-medium">{r.name}</span> as a receiver of {c.name}?
                </InlineConfirm>
              </li>
            ) : (
              <li key={r.id} className="flex items-center justify-between gap-2 py-1">
                <span className="min-w-0 text-14 text-ink">
                  <span className="font-medium">{r.name}</span>
                  <span className="text-ink-tertiary"> · mobile ending {r.mobileLast4}</span>
                </span>
                {!readOnly && (
                  <Button size="sm" disabled={busy} aria-label={`Remove ${r.name}`} onClick={() => setRemoving(r.id)}>
                    <Icon name="trash" size={14} />
                    Remove
                  </Button>
                )}
              </li>
            )
          )}
        </ul>
      )}
      {full && <p className="text-12 text-ink-tertiary">{c.name} has 3 receivers: remove one to add someone else.</p>}
      {adding && !full && (
        <form
          className="grid gap-2 sm:grid-cols-[1fr_150px] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <TextField id="rcv-name" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            id="rcv-mobile"
            label="WhatsApp mobile"
            value={mobile}
            onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
            inputMode="numeric"
          />
          <div className="flex gap-2 sm:col-span-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="dark" disabled={busy || name.trim().length < 2 || mobile.length !== 10}>
              <Icon name="userPlus" size={14} />
              Add
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

/** The old Kit page's Override code pop-up, in the panel (proposal 1). The code shows once; nothing else changes. */
function OverrideCode({ group, eventId }: { group: string; eventId: string }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  async function make() {
    setBusy(true);
    setError(null);
    const res = await postKit<{ code?: string }>({ action: "override-code", eventId, group, reason });
    setBusy(false);
    if (res.ok && res.code) setCode(res.code);
    else setError(res.message ?? "Could not make the code");
  }

  return (
    <Section title="Override code">
      <p className="text-12 text-ink-tertiary">
        Only when the WhatsApp code can&apos;t arrive. The receiver must still be on the list, and a photo is still taken.
      </p>
      {code ? (
        <>
          <p className="text-32 font-semibold tracking-[0.2em] text-ink">{code}</p>
          <p className="text-12 text-ink-tertiary">
            Shown once. Only the latest code works. The volunteer taps &quot;Use an admin code instead&quot; and types it.
          </p>
          <div>
            <Button
              size="sm"
              onClick={() => {
                setCode(null);
                setReason("");
              }}
            >
              Done
            </Button>
          </div>
        </>
      ) : (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void make();
          }}
        >
          <div className="min-w-[200px] flex-1">
            <TextField
              id={`override-reason-${group}`}
              label="Reason (logged)"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 200))}
              placeholder="e.g. rep's phone is dead"
            />
          </div>
          <Button type="submit" size="sm" variant="dark" disabled={busy || reason.trim().length < 3}>
            <Icon name="lock" size={14} />
            {busy ? "Making code…" : "Make code"}
          </Button>
        </form>
      )}
      {error && <p className="text-14 font-medium text-on-tint-orange">{error}</p>}
    </Section>
  );
}
