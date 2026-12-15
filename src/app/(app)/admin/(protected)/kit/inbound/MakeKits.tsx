"use client";

import { useEffect, useState } from "react";
import { Button, Card, Icon } from "@/components/ds";
import type { InvItemSetup } from "@/lib/inventory";
import { fmt, retailRow, type KitBuild, type RetailBoard } from "@/lib/inventory-shared";
import { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import NowCard, { NowField } from "../NowCard";
import { postInventory } from "../inventory-client";
import { buzz } from "../expo-client";
import { MadeList, REPRINT_WHERE, WIDE_GRID } from "./InboundViews";
import { OpenBuild, type Act, type KitAnswer } from "./OpenBuild";

type Jobs = { id: string; ref: string }[];

const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
const buzzFor = (ok: boolean) => (ok ? buzz(150) : navigator.vibrate?.([200, 120, 200]));

/**
 * Make kits (0050, choice J; spec section 10). Start a build of N kits, scan a Retail box of bags, bottles, napkins
 * or bib clip sets and take from it (typed, or weighed where the item is), until each of the four reaches N. Then
 * pick the kit box size: the kit boxes are made (Retail), their labels print at the phone's station, and they are
 * put away at the Kits location with the Put away tab. Undo last puts the last lot back; Cancel puts everything back.
 * Codes, items and counts only.
 */
export default function MakeKits({
  eventId,
  isAdmin,
  items,
  retail,
  station,
  onChanged,
  onPrinted,
  wide = false,
  ensureStation,
  onReprint,
}: {
  /** The Kits screen (0064, choice D): Reprint on each kit box just made. */
  onReprint?: (code: string) => Promise<Alert>;
  eventId: string;
  isAdmin: boolean;
  items: InvItemSetup[];
  retail: RetailBoard | null;
  station: string | null;
  /** The board changed (stock taken, kits made): reload it. Awaited when a build ends (see act). */
  onChanged: () => Promise<void>;
  onPrinted: (jobs: Jobs) => void;
  /** The Inventory page: the build on the left, Open kit builds (always) on the right from lg up. */
  wide?: boolean;
  /** /v: the printer, asked for in a pop-up when none is saved. */
  ensureStation?: () => Promise<string | null>;
}) {
  // undefined = loading.
  const [build, setBuild] = useState<KitBuild | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [made, setMade] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void postInventory<{ build?: KitBuild | null }>({ action: "kit-build", eventId }).then((res) => {
      if (!live) return;
      if (res.ok) setBuild(res.build ?? null);
      else setBanner(alertFrom(false, res.message ?? "Can't reach the server"));
    });
    return () => {
      live = false;
    };
  }, [eventId]);

  /**
   * One step: the answer's banner, and the build as it is now. When the build ends (finished or cancelled) the board
   * is reloaded before the Start screen shows, so its kit count and open builds are never the old ones.
   */
  async function act(body: Record<string, unknown>, changed = true): Promise<(KitAnswer & { ok: boolean; message?: string }) | null> {
    setBusy(true);
    const res = await postInventory<KitAnswer>({ ...body, eventId });
    // A build ended: this volunteer's own (the answer has no build any more), or one an admin cancelled.
    const ended = res.ok && (body.action === "kit-build-cancel" || ("build" in res && !res.build && build !== null));
    if (res.ok && changed && ended) await onChanged();
    setBusy(false);
    buzzFor(res.ok);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Try again")));
    if ("build" in res) setBuild(res.build ?? null);
    if (res.ok && changed && !ended) void onChanged();
    return res;
  }

  if (!retail) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">Run migration 0050 first: Make kits isn&apos;t in the database yet.</p>
      </Card>
    );
  }
  if (build === undefined) {
    return (
      <Card>
        <p className="text-14 text-ink-muted">Loading…</p>
        <ResultBanner banner={banner} />
      </Card>
    );
  }

  const builds = isAdmin && (wide || retail.openBuilds.length > 0) ? <OpenBuilds retail={retail} busy={busy} act={act} /> : null;
  const main = (
    <div className="flex flex-col gap-4">
      {build ? (
        <OpenBuild
          build={build}
          items={items}
          station={station}
          ensureStation={ensureStation}
          busy={busy}
          act={act}
          onFinished={(res, at) => {
            onPrinted(res.print?.ok ? res.print.jobs : []);
            setMade(res.codes ?? []);
            if (res.print && !res.print.ok) {
              setBanner({
                tone: "warn",
                title: res.message ?? "Kits made",
                text: `Labels not sent: ${res.print.message ?? "try again"}. ${onReprint ? "Reprint them below." : REPRINT_WHERE}`,
              });
            } else {
              setBanner({ tone: "done", title: res.message ?? "Kits made", text: `Printing on ${at}` });
            }
          }}
        />
      ) : (
        <StartBuild retail={retail} busy={busy} act={act} onStart={() => setMade([])} />
      )}
      {/* On the phone the open builds show only while starting one, as before. */}
      {!wide && !build && builds}
      <ResultBanner banner={banner} />
      <MadeList
        codes={made.map((code) => ({ code, retail: true }))}
        busy={busy}
        onReprint={
          onReprint &&
          (async (code) => {
            setBusy(true);
            const sent = await onReprint(code);
            setBusy(false);
            buzzFor(sent.tone === "done");
            setBanner(sent);
          })
        }
      />
    </div>
  );
  if (!wide) return main;
  return (
    <div className={WIDE_GRID}>
      {main}
      {builds}
    </div>
  );
}

/** No open build: the kits made against the need, and how many to make. */
function StartBuild({ retail, busy, act, onStart }: { retail: RetailBoard; busy: boolean; act: Act; onStart: () => void }) {
  const [qty, setQty] = useState("");
  const kit = retailRow(retail, "kit", null);
  const n = int(qty);
  const valid = n !== null && n >= 1 && n <= 5000;

  return (
    <NowCard label="Make kits" title={`${fmt(kit?.have ?? 0)} made of ${fmt(kit?.need ?? 0)} needed`}>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          onStart();
          const res = await act({ action: "kit-build-start", qty: n }, false);
          if (res?.ok) setQty("");
        }}
      >
        <NowField label="How many kits?" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="w-36" />
        <Button type="submit" variant="dark" className="h-11! px-5! text-16!" disabled={busy || !valid}>
          <Icon name="kit" size={18} />
          Start
        </Button>
      </form>
      <p className="text-14 text-ink-muted">
        Each kit takes a bag, a bottle, a napkin and a bib clip set, from Retail boxes that are put away.
      </p>
    </NowCard>
  );
}

/** Admins: every open kit build, theirs too, each with Cancel (everything taken goes back). */
function OpenBuilds({ retail, busy, act }: { retail: RetailBoard; busy: boolean; act: Act }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <Card title="Open kit builds">
      {retail.openBuilds.length === 0 ? (
        <p className="text-14 text-ink-muted">No open kit builds.</p>
      ) : (
        <ul className="divide-y divide-line-secondary">
          {retail.openBuilds.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="font-mono text-14 font-semibold text-ink">{b.code}</span>
              <span className="text-14 text-ink-secondary">
                {fmt(b.qty)} {b.qty === 1 ? "kit" : "kits"} · {b.by}
              </span>
              {asking === b.id ? (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  <span className="text-14 text-ink">Put everything from {b.code} back?</span>
                  <Button
                    className="h-11!"
                    variant="red"
                    disabled={busy}
                    onClick={async () => {
                      await act({ action: "kit-build-cancel", buildId: b.id });
                      setAsking(null);
                    }}
                  >
                    Yes, cancel
                  </Button>
                  <Button className="h-11!" disabled={busy} onClick={() => setAsking(null)}>
                    Keep it
                  </Button>
                </span>
              ) : (
                <Button className="h-11! ml-auto" disabled={busy} onClick={() => setAsking(b.id)}>
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
