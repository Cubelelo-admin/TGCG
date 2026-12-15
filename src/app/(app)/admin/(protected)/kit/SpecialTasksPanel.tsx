"use client";

import { useRef, useState } from "react";
import { Button, Card, Modal, StatusPill } from "@/components/ds";
import type { RunnerItems, SpecialTask } from "@/lib/expo";
import InlineConfirm from "@/components/InlineConfirm";
import { ResultBanner, alertFrom, type Alert } from "./ScanInput";
import NowCard from "./NowCard";
import ItemEditor, { cleanItems, itemsSummary } from "./ItemEditor";
import { chime, elapsed, postExpo, usePoll } from "./expo-client";

/**
 * Special tasks (0038): an admin's special remark on a registration ("give one extra kit bag")
 * becomes a task on that runner's kit order, and the order isn't ready until it's done. Super
 * users (a switch on any volunteer) and admins see this list: Take a task, do what the remark
 * says, change the order's items if needed (Edit order), then Mark done.
 */
export default function SpecialTasksPanel({
  eventId,
  me,
  isAdmin,
  readOnly = false,
  onScreen = false,
}: {
  eventId: string;
  /** The signed-in email, to tell my tasks from others'. */
  me: string;
  isAdmin: boolean;
  /** View on the Support desk (0058): the list without Take, Edit order, Mark done or Release. */
  readOnly?: boolean;
  /**
   * The volunteer app (docs/volunteer-now-card-design.md 2): nothing at 0, for admins too; with tasks, the orange Now
   * card. The Support desk leaves it off and keeps its card with "No special tasks waiting".
   */
  onScreen?: boolean;
}) {
  const [tasks, setTasks] = useState<SpecialTask[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  // The task whose Mark done is waiting for a yes.
  const [confirmDone, setConfirmDone] = useState<string | null>(null);
  const [banner, setBanner] = useState<Alert | null>(null);
  const [editing, setEditing] = useState<{ task: SpecialTask; items: Record<string, RunnerItems> } | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const mine = me.toLowerCase();

  async function refresh() {
    const res = await postExpo<{ tasks?: SpecialTask[]; now?: string }>({ action: "special-list", eventId });
    if (!res.ok || !res.tasks) return;
    if (res.now) setOffset(Date.parse(res.now) - Date.now());
    setNow(Date.now());
    const ids = res.tasks.map((t) => t.id);
    if (seen.current && ids.some((id) => !seen.current!.has(id))) chime();
    seen.current = new Set(ids);
    setTasks(res.tasks);
  }
  usePoll(refresh, 4000);

  async function act(key: string, body: Record<string, unknown>) {
    setBusy(key);
    const res = await postExpo(body);
    setBusy(null);
    setBanner(alertFrom(res.ok, res.message ?? (res.ok ? "Done" : "Failed")));
    await refresh();
    return res.ok;
  }

  // Volunteers only see the panel when there is something to do; admins too, except in the volunteer app (onScreen).
  if (!tasks || (tasks.length === 0 && (!isAdmin || onScreen))) return null;

  const body = (
    <>
      <ResultBanner banner={banner} onDismiss={() => setBanner(null)} className="mb-3" />
      {tasks.length === 0 ? (
        <p className="text-14 text-ink-muted">No special tasks waiting.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {tasks.map((t) => {
            const mineTask = t.status === "accepted" && t.takenByEmail?.toLowerCase() === mine;
            const canWork = mineTask || isAdmin;
            return (
              <li key={t.id} className="rounded-8 border border-line-secondary p-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-20 font-semibold text-ink">{t.order.crate ?? "—"}</span>
                  <span className="text-14 text-ink-secondary">
                    {t.order.code} · desk {t.order.station}
                  </span>
                  <span className="text-14 text-ink-tertiary">waiting {elapsed(t.queuedAt, now + offset)}</span>
                  <span className="ml-auto">
                    {t.status === "accepted" ? (
                      <StatusPill tone={mineTask ? "info" : "pending"}>{mineTask ? "Yours" : `With ${t.takenBy ?? "someone"}`}</StatusPill>
                    ) : (
                      <StatusPill tone="warning">Not taken</StatusPill>
                    )}
                  </span>
                </div>
                <ul className="mt-2 flex flex-col gap-2">
                  {t.runners.map((r) => (
                    <li key={r.registrationId}>
                      <p className="text-14 text-ink">
                        <span className="font-medium">{r.name}</span>
                        <span className="text-ink-tertiary">
                          {" "}
                          · {r.bib ?? "no BIB"} · {itemsSummary(r.items)}
                        </span>
                      </p>
                      {r.specialRemark && (
                        <p className="mt-1 rounded-6 border border-[#FEDF89] bg-tint-orange px-3 py-2 text-14 text-on-tint-orange">
                          {r.specialRemark}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
                {readOnly ? null : confirmDone === t.id && canWork ? (
                  <InlineConfirm
                    className="mt-3"
                    confirmLabel="Mark done"
                    cancelLabel="Not yet"
                    busy={busy !== null}
                    onConfirm={() => {
                      setConfirmDone(null);
                      void act(`done:${t.id}`, { action: "special-done", taskId: t.id });
                    }}
                    onCancel={() => setConfirmDone(null)}
                  >
                    Mark the special task on {t.order.code} done? The order turns Ready once its picks are in.
                  </InlineConfirm>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {t.status === "queued" && (
                      <Button className="h-11!" variant="dark" disabled={busy !== null} onClick={() => void act(`take:${t.id}`, { action: "special-take", taskId: t.id })}>
                        Take
                      </Button>
                    )}
                    {canWork && (
                      <Button
                        className="h-11!"
                        disabled={busy !== null}
                        onClick={() =>
                          setEditing({ task: t, items: Object.fromEntries(t.runners.map((r) => [r.registrationId, r.items])) })
                        }
                      >
                        Edit order
                      </Button>
                    )}
                    {canWork && (
                      <Button
                        className="h-11!"
                        variant="dark"
                        disabled={busy !== null}
                        onClick={() => setConfirmDone(t.id)}
                      >
                        Mark done
                      </Button>
                    )}
                    {t.status === "accepted" && canWork && (
                      <Button className="h-11!" disabled={busy !== null} onClick={() => void act(`rel:${t.id}`, { action: "special-release", taskId: t.id })}>
                        Release
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <Modal
          open
          title={`Edit order ${editing.task.order.code}`}
          subtitle="Extra T-shirts or a BIB you add: fetch them yourself and put them in the pigeonhole. Kit bags are scanned from the desk's kit stack (A-0) at handover."
          icon="kit"
          width={560}
          onClose={() => setEditing(null)}
          footer={
            <div className="flex justify-end gap-2">
              <Button onClick={() => setEditing(null)} disabled={busy !== null}>
                Back
              </Button>
              <Button
                variant="dark"
                disabled={busy !== null}
                onClick={async () => {
                  const items = Object.fromEntries(Object.entries(editing.items).map(([id, i]) => [id, cleanItems(i)]));
                  if (await act(`edit:${editing.task.id}`, { action: "order-edit", orderId: editing.task.order.id, items })) setEditing(null);
                }}
              >
                {busy?.startsWith("edit:") ? "Saving…" : "Save order"}
              </Button>
            </div>
          }
        >
          <ItemEditor
            runners={editing.task.runners.map((r) => ({ id: r.registrationId, name: r.name, bib: r.bib, note: r.specialRemark }))}
            value={editing.items}
            editable={() => true}
            onChange={(items) => setEditing((e) => e && { ...e, items })}
          />
        </Modal>
      )}
    </>
  );
  if (onScreen) {
    return (
      <NowCard tone="ring" label={`Special tasks · ${tasks.length}`} title="An order needs something extra" className="mb-4">
        {body}
      </NowCard>
    );
  }
  return (
    <Card title={`Special tasks (${tasks.length})`} className="mb-4 border-[#FEDF89]!">
      {body}
    </Card>
  );
}
