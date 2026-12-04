"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FieldLabel,
  Icon,
  StatusPill,
  Tabs,
  inputClass,
  type ColumnDef,
} from "@/components/ds";
import ScanInput, { ResultBanner, postKit, type Banner } from "../ScanInput";
import type { KitBoxStatus, KitGroupBoxes } from "@/lib/kit";
import ReceiverCheck, { type ReceiverCheckState } from "./ReceiverCheck";

const MODE_TABS = [
  { key: "stage", label: "Stage ready boxes" },
  { key: "handover", label: "Day-0 handover" },
];

const stagedCount = (g: KitGroupBoxes) =>
  g.boxes.filter((b) => b.status === "staged" || b.status === "handed_over").length;

/** 0045: a box's state in the scan-out list. Only staged boxes are scanned; the rest go out in a later part. */
function boxPill(status: KitBoxStatus, isOut: boolean) {
  if (status === "staged") {
    return isOut ? <StatusPill tone="active">Scanned</StatusPill> : <StatusPill tone="pending">To scan</StatusPill>;
  }
  if (status === "handed_over") return <StatusPill tone="info">Handed over</StatusPill>;
  return <StatusPill tone="warning">{status === "ready" ? "Ready" : "Open"}</StatusPill>;
}

const groupColumns: ColumnDef<KitGroupBoxes>[] = [
  { key: "group", header: "Group", render: (g) => <span className="text-14 font-medium">{g.group}</span> },
  { key: "boxes", header: "Boxes", align: "right", width: 80, render: (g) => <span className="text-14">{g.boxes.length}</span> },
  {
    key: "staged",
    header: "Staged",
    align: "right",
    width: 96,
    render: (g) => {
      const n = stagedCount(g);
      return (
        <StatusPill tone={g.boxes.length > 0 && n === g.boxes.length ? "active" : n > 0 ? "warning" : "pending"}>
          {n}
        </StatusPill>
      );
    },
  },
];

export default function HandoverStation({ eventId }: { eventId: string }) {
  const [mode, setMode] = useState<"stage" | "handover">("stage");
  const [groups, setGroups] = useState<KitGroupBoxes[]>([]);
  const [banner, setBanner] = useState<Banner>(null);
  const [busy, setBusy] = useState(false);

  const [group, setGroup] = useState("");
  const [scanned, setScanned] = useState<string[]>([]);
  // 0042: receiver picked from the list, code verified, photo uploaded (null until all three are done).
  const [check, setCheck] = useState<ReceiverCheckState | null>(null);
  const [codeRejected, setCodeRejected] = useState(0);
  const [photoRejected, setPhotoRejected] = useState(0);
  const [unboxed, setUnboxed] = useState<{ count: number; text: string } | null>(null);
  // 0045: the server's part question (boxes still to come), and whether the volunteer said yes to it.
  const [part, setPart] = useState<{ staged: number; text: string } | null>(null);
  const [partConfirmed, setPartConfirmed] = useState(false);

  const refresh = useCallback(async () => {
    const res = await postKit<{ groups?: KitGroupBoxes[] }>({ action: "groups", eventId });
    if (res.ok && res.groups) setGroups(res.groups);
  }, [eventId]);

  useEffect(() => {
    // Initial load of the group list; setState happens after the awaited fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function stage(code: string) {
    setBusy(true);
    const res = await postKit<{ group?: string; boxNo?: number; staged?: number; total?: number }>({
      action: "stage",
      boxCode: code,
    });
    setBusy(false);
    if (!res.ok) return setBanner({ ok: false, text: res.message ?? "Could not stage" });
    setBanner({
      ok: true,
      text: `${res.group} box ${res.boxNo} staged: ${res.staged} of ${res.total}`,
    });
    void refresh();
  }

  const selected = groups.find((g) => g.group === group);
  // 0045: a handover (a part) is every box of the group that is staged right now.
  const expected = selected?.boxes.filter((b) => b.status === "staged").map((b) => b.code) ?? [];
  const toCome = selected?.boxes.filter((b) => b.status !== "staged" && b.status !== "handed_over").length ?? 0;
  const allScanned = expected.length > 0 && expected.every((c) => scanned.includes(c));

  function scanOut(raw: string) {
    const code = raw.trim().toUpperCase();
    if (!selected) return setBanner({ ok: false, text: "Pick the group first" });
    const box = selected.boxes.find((b) => b.code === code);
    if (!box) return setBanner({ ok: false, text: `${code} is not a box of ${selected.group}` });
    if (box.status === "handed_over") return setBanner({ ok: false, text: `Box #${box.boxNo} is already handed over` });
    if (box.status !== "staged") return setBanner({ ok: false, text: `Box #${box.boxNo} is not staged` });
    if (scanned.includes(code)) return setBanner({ ok: false, text: `${code} already scanned` });
    const next = [...scanned, code];
    setScanned(next);
    setBanner({ ok: true, text: `${next.length} of ${expected.length} boxes scanned out` });
  }

  async function signOff(confirmUnboxed = false, confirmPart = partConfirmed) {
    if (!check) return;
    setBusy(true);
    const res = await postKit<{ result?: string; count?: number; staged?: number }>({
      action: "handover",
      eventId,
      group,
      receiverId: check.receiverId,
      codeId: check.codeId,
      photoPath: check.photoPath,
      boxCodes: scanned,
      confirmUnboxed,
      confirmPart,
    });
    setBusy(false);
    // 0045: other boxes of the group are still open or ready. The volunteer sees box numbers and states only,
    // and confirms handing over the staged ones now.
    if (!res.ok && res.result === "part") {
      setBanner(null);
      setPartConfirmed(false);
      return setPart({
        staged: res.staged ?? scanned.length,
        text: res.message ?? "Some boxes of this group are not staged yet. Hand over the staged ones now?",
      });
    }
    setPart(null);
    // Paid runners of this group in no box (0041): the volunteer sees only the count and confirms. The server asks
    // this after the part question, so a yes to the part is kept for the next send.
    if (!res.ok && res.result === "unboxed") {
      setBanner(null);
      setPartConfirmed(confirmPart);
      return setUnboxed({ count: res.count ?? 0, text: res.message ?? "Some runners are in no box. Hand over anyway?" });
    }
    setUnboxed(null);
    setPartConfirmed(false);
    if (!res.ok) {
      // A stale or used code, or a photo the server didn't find: the volunteer redoes just that step.
      if (/code/i.test(res.message ?? "")) setCodeRejected((n) => n + 1);
      if (/photo/i.test(res.message ?? "")) setPhotoRejected((n) => n + 1);
      return setBanner({ ok: false, text: res.message ?? "Handover failed" });
    }
    setBanner({ ok: true, text: `${res.message ?? "Handed over"} (${group} to ${check.receiverName})` });
    setScanned([]);
    setCheck(null);
    setGroup("");
    void refresh();
  }

  const pct = expected.length ? Math.round((scanned.length / expected.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <Tabs
        variant="segmented"
        tabs={MODE_TABS}
        activeKey={mode}
        onChange={(m) => {
          setMode(m as "stage" | "handover");
          setBanner(null);
        }}
      />

      <ResultBanner banner={banner} />

      {mode === "stage" ? (
        <>
          <Card>
            <ScanInput label="Scan each ready group-box label" onScan={stage} disabled={busy} />
          </Card>
          <Card title="Group boxes">
            <DataTable
              columns={groupColumns}
              rows={groups}
              rowKey={(g) => g.group}
              minWidth={0}
              empty={<EmptyState title="No group boxes yet" />}
            />
          </Card>
        </>
      ) : (
        <div className="space-y-4">
          <Card>
            <FieldLabel label="Company / group collecting" htmlFor="handover-group" />
            <select
              id="handover-group"
              value={group}
              onChange={(e) => {
                setGroup(e.target.value);
                setScanned([]);
                setCheck(null);
                setBanner(null);
                setUnboxed(null);
                setPart(null);
                setPartConfirmed(false);
              }}
              className={`${inputClass} h-12! text-16!`}
            >
              <option value="">Choose a group</option>
              {groups.map((g) => {
                const out = g.boxes.filter((b) => b.status === "handed_over").length;
                const done = out === g.boxes.length;
                return (
                  <option key={g.group} value={g.group} disabled={done}>
                    {g.group} ({g.boxes.length} box{g.boxes.length === 1 ? "" : "es"}
                    {done ? ", handed over" : out > 0 ? `, ${out} handed over` : ""})
                  </option>
                );
              })}
            </select>
          </Card>

          {selected && expected.length === 0 && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
            >
              <Icon name="warning" size={20} className="mt-px shrink-0" />
              <p className="min-w-0">No box of {selected.group} is staged yet: stage the ready boxes first.</p>
            </div>
          )}

          {selected && expected.length > 0 && (
            <>
              <Card>
                <ScanInput label="Scan every box out" onScan={scanOut} disabled={busy} />
                <div className="mt-5 flex items-baseline justify-between gap-3">
                  <p className="text-32 font-semibold text-ink">
                    {scanned.length} of {expected.length}
                  </p>
                  {allScanned && (
                    <StatusPill tone="active">{toCome > 0 ? "All staged boxes scanned" : "All boxes scanned"}</StatusPill>
                  )}
                </div>
                <div
                  className="mt-2 h-3 overflow-hidden rounded-full bg-surface-tertiary"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={expected.length}
                  aria-valuenow={scanned.length}
                  aria-label="Boxes scanned out"
                >
                  <div
                    className={`h-full rounded-full transition-all ${allScanned ? "bg-[#079455]" : "bg-dark"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <ul className="relative mt-4 max-h-56 divide-y divide-line-secondary overflow-y-auto rounded-8 border border-line">
                  {selected.boxes.map((b) => {
                    const isOut = scanned.includes(b.code);
                    return (
                      <li key={b.code} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <span className="min-w-0 text-14 font-medium text-ink">Box #{b.boxNo}</span>
                        {boxPill(b.status, isOut)}
                      </li>
                    );
                  })}
                </ul>
              </Card>

              <ReceiverCheck
                key={group}
                eventId={eventId}
                group={group}
                receivers={selected.receivers}
                ready={allScanned}
                codeRejected={codeRejected}
                photoRejected={photoRejected}
                onRefresh={() => void refresh()}
                onChange={setCheck}
              />

              {part ? (
                <div
                  role="alert"
                  className="space-y-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
                >
                  <p className="flex items-start gap-3">
                    <Icon name="warning" size={20} className="mt-px shrink-0" />
                    <span className="min-w-0">{part.text}</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button onClick={() => setPart(null)} disabled={busy} className="h-12! w-full">
                      Cancel
                    </Button>
                    <Button variant="dark" onClick={() => signOff(false, true)} disabled={busy} className="h-12! w-full">
                      <Icon name="handover" size={18} />
                      {part.staged === 1 ? "Hand over this box" : `Hand over these ${part.staged}`}
                    </Button>
                  </div>
                </div>
              ) : unboxed ? (
                <div
                  role="alert"
                  className="space-y-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
                >
                  <p className="flex items-start gap-3">
                    <Icon name="warning" size={20} className="mt-px shrink-0" />
                    <span className="min-w-0">
                      {unboxed.text} An admin can move them to the expo afterwards.
                    </span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button
                      onClick={() => {
                        setUnboxed(null);
                        setPartConfirmed(false);
                      }}
                      disabled={busy}
                      className="h-12! w-full"
                    >
                      Cancel
                    </Button>
                    <Button variant="dark" onClick={() => signOff(true)} disabled={busy} className="h-12! w-full">
                      <Icon name="handover" size={18} />
                      Hand over anyway
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  variant="dark"
                  disabled={busy || !allScanned || !check}
                  onClick={() => signOff()}
                  className="h-14! w-full text-16!"
                >
                  <Icon name="handover" size={20} />
                  Sign off handover
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
