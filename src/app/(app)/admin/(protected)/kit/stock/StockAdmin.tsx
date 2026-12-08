"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, EmptyState, Icon, SegmentedControl, StatusPill, TextField, buttonClass } from "@/components/ds";
import type { CartonBatch, StockBox, StockSettings } from "@/lib/expo";
import { ResultBanner, alertFrom, type Alert } from "../ScanInput";
import { postExpo } from "../expo-client";

const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
type Size = (typeof SIZES)[number];

/** A whole number from a text field, or null when it isn't one. */
const int = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

export default function StockAdmin({
  eventId,
  settings,
  stock,
  batches,
  stations,
}: {
  eventId: string;
  settings: StockSettings;
  stock: StockBox[];
  batches: CartonBatch[];
  stations: string[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <DesksCard eventId={eventId} stations={stations} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <StockTable eventId={eventId} stock={stock} />
        <SettingsCard eventId={eventId} settings={settings} />
      </div>
      <CartonsCard eventId={eventId} settings={settings} batches={batches} />
    </div>
  );
}

/** Runs one admin action, shows its answer and reloads the page data. */
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<Alert | null>(null);
  async function run(body: Record<string, unknown>) {
    setBusy(true);
    const res = await postExpo(body);
    setBusy(false);
    setAlert(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Failed")));
    if (res.ok) router.refresh();
    return res;
  }
  return { busy, alert, setAlert, run };
}

function DesksCard({ eventId, stations }: { eventId: string; stations: string[] }) {
  const { busy, alert, setAlert, run } = useAction();
  const [desks, setDesks] = useState("A, B, C");
  const [small, setSmall] = useState("3");
  const list = desks
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const n = int(small);
  const valid = list.length > 0 && list.every((s) => /^[A-Z]{1,3}$/.test(s)) && n !== null && n >= 1 && n <= 20;
  const example = list[0] ? `${list[0]}1–${list[0]}${n ?? "?"} small + ${list[0]}${(n ?? 0) + 1} large` : "";

  async function setup() {
    if (!valid || n === null) {
      setAlert({ tone: "error", title: "Desks are 1 to 3 letters each, small pigeonholes 1 to 20" });
      return;
    }
    if (
      !confirm(
        `Set up desks ${list.join(", ")} with ${example} each?\n\nEvery other pigeonhole is retired (one that holds an order keeps it until handover). Then assign each desk volunteer to a new desk in Configuration → Volunteers, and print the new pigeonhole and bag-box labels.`
      )
    )
      return;
    await run({ action: "setup-desks", eventId, stations: list, small: n });
  }

  return (
    <Card title="Desks and pigeonholes">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        Current desks: {stations.length ? stations.join(", ") : "none"}. Each desk gets small pigeonholes for one runner, one large one
        for a group, a bag box (BAG-A), and a SUPERHERO stack (KID-A) when the event has child runners. Safe to run again.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label="Desks" value={desks} onChange={(e) => setDesks(e.target.value)} className="sm:w-48" />
        <TextField
          label="Small pigeonholes per desk"
          inputMode="numeric"
          value={small}
          onChange={(e) => setSmall(e.target.value)}
          className="sm:w-52"
        />
        <Button variant="dark" onClick={setup} disabled={busy || !valid}>
          <Icon name="configuration" size={16} />
          {busy ? "Setting up…" : "Set up desks"}
        </Button>
      </div>
      {valid && <p className="mt-2 text-12 text-ink-muted">Per desk: {example}.</p>}
      <ResultBanner banner={alert} className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/admin/kit/labels?type=crates" className={buttonClass({ variant: "outline", size: "sm" })}>
          <Icon name="print" size={14} />
          Pigeonhole labels
        </Link>
        <Link href="/admin/kit/labels?type=bins" className={buttonClass({ variant: "outline", size: "sm" })}>
          <Icon name="print" size={14} />
          Size-box and bag-box labels
        </Link>
      </div>
    </Card>
  );
}

function SettingsCard({ eventId, settings }: { eventId: string; settings: StockSettings }) {
  const { busy, alert, run } = useAction();
  // 0049: the SUPERHERO stack size has its own Save (kit_hero_stack_save); its alert uses the saved percentage.
  const hero = useAction();
  const [heroCap, setHeroCap] = useState(String(settings.heroCap));
  const h = int(heroCap);
  const heroValid = h !== null && h >= 1 && h <= 10000;
  const [tshirt, setTshirt] = useState(String(settings.tshirtCap));
  const [bag, setBag] = useState(String(settings.bagCap));
  const [pct, setPct] = useState(String(settings.thresholdPct));
  const t = int(tshirt);
  const b = int(bag);
  const p = int(pct);
  const valid = t !== null && t >= 1 && b !== null && b >= 1 && p !== null && p >= 1 && p <= 100;

  return (
    <Card title="Box sizes and alert level">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        A box below the alert level calls restock. With these numbers:{" "}
        {valid ? `below ${Math.ceil((t * p) / 100)} T-shirts or ${Math.ceil((b * p) / 100)} bags.` : "—"}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TextField label="T-shirts per size box" inputMode="numeric" value={tshirt} onChange={(e) => setTshirt(e.target.value)} />
        <TextField label="Bags per desk box" inputMode="numeric" value={bag} onChange={(e) => setBag(e.target.value)} />
        <TextField label="Alert below (%)" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} />
      </div>
      <Button
        variant="dark"
        className="mt-4"
        disabled={busy || !valid}
        onClick={() => run({ action: "stock-settings", eventId, tshirtCap: t, bagCap: b, thresholdPct: p })}
      >
        {busy ? "Saving…" : "Save"}
      </Button>
      <ResultBanner banner={alert} className="mt-3" />

      <div className="mt-5 border-t border-line-secondary pt-4">
        <p className="mb-3 text-14 text-ink-tertiary">
          Child runners collect a SUPERHERO BIB from the desk&apos;s KID- stack. With this number and the saved{" "}
          {settings.thresholdPct}%:{" "}
          {heroValid ? `below ${Math.ceil((h * settings.thresholdPct) / 100)} SUPERHERO BIB${Math.ceil((h * settings.thresholdPct) / 100) === 1 ? "" : "s"}.` : "—"}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextField
            label="SUPERHERO BIBs per desk stack"
            inputMode="numeric"
            value={heroCap}
            onChange={(e) => setHeroCap(e.target.value)}
            className="sm:w-60"
          />
          <Button
            variant="dark"
            disabled={hero.busy || !heroValid || h === settings.heroCap}
            onClick={() => hero.run({ action: "hero-stack", eventId, cap: h })}
          >
            {hero.busy ? "Saving…" : "Save"}
          </Button>
        </div>
        <ResultBanner banner={hero.alert} className="mt-3" />
      </div>
    </Card>
  );
}

function StockTable({ eventId, stock }: { eventId: string; stock: StockBox[] }) {
  const { busy, alert, run } = useAction();
  const [draft, setDraft] = useState<Record<string, string>>({});

  return (
    <Card title="Counts">
      {stock.length === 0 ? (
        <EmptyState title="No boxes yet: set up the desks first." />
      ) : (
        <>
          <p className="-mt-2 mb-3 text-14 text-ink-tertiary">
            Picks and handovers count down, carton refills count up. Type a counted number to correct a box.
          </p>
          <ul className="divide-y divide-line-secondary">
            {stock.map((s) => {
              const value = draft[s.code] ?? String(s.count);
              const n = int(value);
              const changed = n !== null && n !== s.count;
              const low = s.count < s.threshold;
              return (
                <li key={s.code} className="flex items-center gap-3 py-2">
                  <span className="w-20 shrink-0 font-mono text-16 font-semibold text-ink">{s.code}</span>
                  <span className="min-w-0 flex-1">
                    {low ? <StatusPill tone="warning">Below {s.threshold}: restock called</StatusPill> : <span className="text-12 text-ink-muted">OK (alert below {s.threshold})</span>}
                  </span>
                  <input
                    aria-label={`Count for ${s.code}`}
                    inputMode="numeric"
                    value={value}
                    onChange={(e) => setDraft((d) => ({ ...d, [s.code]: e.target.value }))}
                    className="h-9 w-20 rounded-6 border border-line bg-white px-2 text-right text-14 tabular-nums text-ink"
                  />
                  <Button
                    size="sm"
                    disabled={busy || !changed}
                    onClick={async () => {
                      const res = await run({ action: "stock-set", eventId, code: s.code, count: n });
                      // Back to showing the saved count.
                      if (res.ok) setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== s.code)));
                    }}
                  >
                    Set
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <ResultBanner banner={alert} className="mt-3" />
    </Card>
  );
}

function CartonsCard({ eventId, settings, batches }: { eventId: string; settings: StockSettings; batches: CartonBatch[] }) {
  const { busy, alert, run } = useAction();
  const [kind, setKind] = useState<"tshirt" | "bag">("tshirt");
  const [size, setSize] = useState<Size>("M");
  const [qty, setQty] = useState(String(settings.tshirtCap));
  const [count, setCount] = useState("1");
  const q = int(qty);
  const c = int(count);
  const valid = q !== null && q >= 1 && q <= 1000 && c !== null && c >= 1 && c <= 200;

  return (
    <Card title="Cartons">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        Make a label for each carton with what it holds. At restock, scanning a carton and a box adds the carton&apos;s quantity to the
        box; each carton can be used once.
      </p>
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
        <div>
          <p className="mb-1.5 text-14 font-medium text-ink-secondary">Holds</p>
          <SegmentedControl
            size="md"
            ariaLabel="Carton holds"
            options={[
              { value: "tshirt", label: "T-shirts" },
              { value: "bag", label: "Kit bags" },
            ]}
            value={kind}
            onChange={(v) => {
              setKind(v as "tshirt" | "bag");
              setQty(String(v === "tshirt" ? settings.tshirtCap : settings.bagCap));
            }}
          />
        </div>
        {kind === "tshirt" && (
          <div>
            <p className="mb-1.5 text-14 font-medium text-ink-secondary">Size</p>
            <SegmentedControl
              size="md"
              ariaLabel="T-shirt size"
              options={SIZES.map((s) => ({ value: s, label: s }))}
              value={size}
              onChange={(v) => setSize(v as Size)}
            />
          </div>
        )}
        <TextField label="Per carton" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} className="lg:w-32" />
        <TextField label="How many cartons" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} className="lg:w-40" />
        <Button
          variant="dark"
          disabled={busy || !valid}
          onClick={() => run({ action: "create-cartons", eventId, kind, size: kind === "tshirt" ? size : null, qty: q, count: c })}
        >
          <Icon name="box" size={16} />
          {busy ? "Making…" : `Make ${c ?? ""} carton label${c === 1 ? "" : "s"}`}
        </Button>
      </div>
      <ResultBanner banner={alert} className="mt-3" />

      <div className="mt-5">
        {batches.length === 0 ? (
          <p className="text-14 text-ink-muted">No cartons yet.</p>
        ) : (
          <ul className="divide-y divide-line-secondary">
            {batches.map((b) => (
              <li key={b.first} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-14">
                <span className="w-44 font-medium text-ink">
                  {b.total} × {b.qty} {b.kind === "tshirt" ? `T-shirts ${b.size}` : "kit bags"}
                </span>
                <span className="font-mono text-ink-secondary">
                  {b.first}
                  {b.total > 1 ? ` – ${b.last}` : ""}
                </span>
                <span className="text-ink-tertiary">
                  {b.unused} unused · {new Date(b.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                </span>
                {b.unused > 0 && (
                  <Link
                    href={`/admin/kit/labels?type=cartons&from=${b.first}&to=${b.last}`}
                    className={`${buttonClass({ variant: "outline", size: "sm" })} ml-auto`}
                  >
                    <Icon name="print" size={14} />
                    Print labels
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
