"use client";

import { useRef, useState } from "react";
import { Card, EmptyState, SearchInput, SegmentedControl, StatusPill } from "@/components/ds";
import {
  kitText,
  orderText,
  stamp,
  who,
  type RemarkList,
  type RemarkRow,
  type RemarkState,
  type SupportRunner,
} from "@/lib/support-shared";
import { postExpo, usePoll } from "../../kit/expo-client";
import SupportRunnerCard from "./SupportRunnerCard";
import { splitClasses, useRevealCard } from "./split";

const FILTERS: { value: RemarkState; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
];

/**
 * The remarks list (0051, choice P): every runner with a desk remark (or a special remark), so the support desk can
 * fix kits before the runner reaches the desk. Desk remarks are set only by admins in Registrations; the support desk
 * closes them. Open first. Master-detail (docs/expo-page-design.md section 4.3): picking a row loads the runner's card
 * on the right (under the list on /v and phones). Polls every 30 seconds, so remarks added in Registrations show up.
 * No mobiles in the list.
 */
export default function RemarksList({
  eventId,
  isAdmin,
  stacked = false,
  onBanner,
  readOnly = false,
  registrationsLink = true,
}: {
  eventId: string;
  isAdmin: boolean;
  /** View on the Support desk (0058): the card without its writes. */
  readOnly?: boolean;
  /** The card's "Open in Registrations" (the level opens Registrations). */
  registrationsLink?: boolean;
  /** The card under the list, not beside it (/v). */
  stacked?: boolean;
  onBanner: (ok: boolean, message: string) => void;
}) {
  const [state, setState] = useState<RemarkState>("open");
  const [list, setList] = useState<RemarkList | null>(null);
  const [failed, setFailed] = useState(false);
  const [narrow, setNarrow] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [runner, setRunner] = useState<SupportRunner | null>(null);
  // The filter the last request asked for: a poll that left before a filter change is dropped.
  const want = useRef<RemarkState>("open");
  // The runner the last card request asked for: a slow answer for a row picked before is dropped.
  const wantRunner = useRef<string | null>(null);
  const cardRef = useRevealCard<HTMLDivElement>(openId, stacked);
  const cls = splitClasses(stacked);

  async function load(s = state) {
    want.current = s;
    const res = await postExpo<{ list?: RemarkList }>({ action: "support-remarks", eventId, state: s });
    if (want.current !== s) return;
    if (!res.ok || !res.list) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setList(res.list);
  }
  usePoll(() => load(), 30_000);

  async function openRow(id: string) {
    if (openId === id) return;
    setOpenId(id);
    setRunner(null);
    await loadRunner(id);
  }

  async function loadRunner(id: string) {
    wantRunner.current = id;
    const res = await postExpo<{ runner?: SupportRunner }>({ action: "support-runner", eventId, registrationId: id });
    if (wantRunner.current !== id) return;
    if (res.ok && res.runner) setRunner(res.runner);
    else onBanner(false, res.message ?? "Could not load the runner");
  }

  const t = narrow.trim().toLowerCase();
  const rows = (list?.rows ?? []).filter(
    (r) =>
      !t ||
      r.name.toLowerCase().includes(t) ||
      (r.code ?? "").toLowerCase().includes(t) ||
      (r.bib ?? "").toLowerCase().includes(t)
  );

  return (
    <div className={cls.grid}>
      <div className={cls.list}>
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-16 font-semibold text-ink">
              {list
                ? `${list.open} open desk remark${list.open === 1 ? "" : "s"} · ${list.closed} closed`
                : failed
                  ? "Can't load the remarks: retrying…"
                  : "Loading…"}
            </p>
            <SegmentedControl
              ariaLabel="Which remarks"
              options={FILTERS}
              value={state}
              onChange={(s) => {
                setState(s);
                setOpenId(null);
                setRunner(null);
                wantRunner.current = null;
                void load(s);
              }}
            />
          </div>
          <SearchInput
            type="text"
            value={narrow}
            onChange={(e) => setNarrow(e.target.value)}
            placeholder="Name, pass code or BIB"
            aria-label="Narrow the remarks"
            className="mt-3"
          />
        </Card>

        {list && rows.length === 0 && (
          <Card>
            <EmptyState title={t ? "No remark matches." : state === "open" ? "No open desk remarks." : "No remarks."} />
          </Card>
        )}

        {rows.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Desk remarks">
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => void openRow(r.id)}
                  aria-pressed={openId === r.id}
                  className={`w-full rounded-12 border bg-white p-3.5 text-left hover:bg-surface-tertiary ${
                    openId === r.id ? "border-dark" : "border-line-secondary"
                  }`}
                >
                  <Row r={r} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div ref={cardRef} className={cls.card}>
        {openId &&
          (runner ? (
            <SupportRunnerCard
              key={runner.registrationId}
              eventId={eventId}
              runner={runner}
              isAdmin={isAdmin}
              readOnly={readOnly}
              registrationsLink={registrationsLink}
              onDone={(ok, message) => {
                onBanner(ok, message);
                void load();
                void loadRunner(runner.registrationId);
              }}
            />
          ) : (
            <Card>
              <p className="text-14 text-ink-muted">Loading…</p>
            </Card>
          ))}
        {!openId && rows.length > 0 && !stacked && (
          <div className="hidden lg:block">
            <Card>
              <EmptyState title="Pick a remark to see the runner's card." />
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ r }: { r: RemarkRow }) {
  const d = r.desk;
  return (
    <>
      <span className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-16 font-semibold text-ink">{r.name}</span>
        <span className="text-14 text-ink-tertiary">
          {r.code ?? "no pass"} · {r.bib ? `BIB ${r.bib}` : "no BIB"}
        </span>
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-2 text-14 text-ink-tertiary">
        {r.category}
        <StatusPill tone={r.channel === "corporate" ? "warning" : "pending"}>
          {r.channel === "corporate" ? `Corporate${r.company ? `: ${r.company}` : ""}` : "Expo"}
        </StatusPill>
        {d && <StatusPill tone={d.open ? "warning" : "active"}>{d.open ? "Open" : "Closed"}</StatusPill>}
        {r.collected && <StatusPill tone="active">Collected</StatusPill>}
      </span>
      {d && (
        <span
          className={`mt-2 block rounded-6 px-3 py-2 text-14 ${
            d.open ? "border border-[#FEDF89] bg-tint-orange text-on-tint-orange" : "border border-line-secondary text-ink-secondary"
          }`}
        >
          <span className="font-semibold">Desk remark: </span>
          {d.text}
          <span className="mt-0.5 block text-12">
            Set in Registrations by {who(d.setBy)}
            {d.setAt ? ` · ${stamp(d.setAt)}` : ""}
            {!d.open && ` · Closed by ${who(d.doneBy)} · ${stamp(d.doneAt, true)}${d.note ? ` · ${d.note}` : ""}`}
          </span>
        </span>
      )}
      {r.special && (
        <span className="mt-1.5 block text-14 text-ink-tertiary">
          Special remark: {r.special.text} · Special task: {r.special.done ? "done" : "open"}
        </span>
      )}
      {r.channel === "expo" && (
        <span className="mt-1.5 block text-14 text-ink">
          Collects: {kitText(r.kit)}
          {r.savedKit && <span className="text-ink-tertiary"> (set by the support desk)</span>}
        </span>
      )}
      {r.order && <span className="mt-1 block text-14 font-semibold text-ink">{orderText(r.order)}</span>}
    </>
  );
}
