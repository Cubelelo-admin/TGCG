"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Icon, Modal, StatusPill, TextField } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import { postKit } from "./ScanInput";

/**
 * Kit page controls for the corporate day-0 receiver check (0042, docs/corporate-receiver-check-design.md):
 * authorised receivers per group, the admin override code, and the handover photo. Admin only.
 */

type Receiver = { id: string; name: string; mobile: string };
type Note = { ok: boolean; text: string } | null;

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p
      role={note.ok ? "status" : "alert"}
      className={`mt-3 rounded-8 px-3 py-2 text-14 font-medium ${
        note.ok ? "bg-tint-green text-on-tint-green" : "bg-tint-orange text-on-tint-orange"
      }`}
    >
      {note.text}
    </p>
  );
}

export function ReceiversButton({ eventId, group, receivers }: { eventId: string; group: string; receivers: Receiver[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  // The receiver whose Remove is waiting for a yes.
  const [removing, setRemoving] = useState<string | null>(null);

  async function run(body: Record<string, unknown>, after?: () => void) {
    setBusy(true);
    setNote(null);
    const res = await postKit(body);
    setBusy(false);
    setNote({ ok: res.ok, text: res.message ?? (res.ok ? "Done" : "Failed") });
    if (res.ok) {
      after?.();
      router.refresh();
    }
  }

  const full = receivers.length >= 3;

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Icon name="users" size={14} />
        Receivers ({receivers.length})
      </Button>
      {receivers.length === 0 && <StatusPill tone="warning">No receiver</StatusPill>}
      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          setNote(null);
          setRemoving(null);
        }}
        title={`Receivers: ${group}`}
        subtitle="Only these people can collect the boxes on day 0. Up to 3."
        icon="users"
        width={520}
      >
        {receivers.length === 0 ? (
          <p className="text-14 text-ink-tertiary">No receivers yet. The boxes can&apos;t be handed over without one.</p>
        ) : (
          <ul className="divide-y divide-line-secondary rounded-8 border border-line">
            {receivers.map((r) =>
              removing === r.id ? (
                <li key={r.id} className="px-2 py-2">
                  <InlineConfirm
                    danger
                    confirmLabel="Remove"
                    cancelLabel="Keep"
                    busy={busy}
                    onConfirm={() => {
                      setRemoving(null);
                      void run({ action: "receiver-remove", receiverId: r.id });
                    }}
                    onCancel={() => setRemoving(null)}
                  >
                    Remove <span className="font-medium">{r.name}</span> as a receiver of {group}?
                  </InlineConfirm>
                </li>
              ) : (
                <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0 text-14 text-ink">
                    <span className="font-medium">{r.name}</span>
                    <span className="ml-2 font-mono text-ink-tertiary">{r.mobile}</span>
                  </span>
                  <Button size="sm" disabled={busy} aria-label={`Remove ${r.name}`} onClick={() => setRemoving(r.id)}>
                    <Icon name="trash" size={14} />
                    Remove
                  </Button>
                </li>
              )
            )}
          </ul>
        )}

        {full ? (
          <p className="mt-4 text-14 text-ink-tertiary">{group} has 3 receivers: remove one to add someone else.</p>
        ) : (
          <form
            className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              void run({ action: "receiver-add", eventId, group, name, mobile }, () => {
                setName("");
                setMobile("");
              });
            }}
          >
            <TextField id={`rcv-name-${group}`} label="Name" value={name} onChange={(e) => setName(e.target.value)} />
            <TextField
              id={`rcv-mobile-${group}`}
              label="WhatsApp mobile"
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
              inputMode="numeric"
            />
            <Button type="submit" variant="dark" disabled={busy || name.trim().length < 2 || mobile.length !== 10}>
              <Icon name="userPlus" size={16} />
              Add
            </Button>
          </form>
        )}
        <NoteLine note={note} />
      </Modal>
    </>
  );
}

export function OverrideCodeButton({ eventId, group }: { eventId: string; group: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [code, setCode] = useState<string | null>(null);

  async function make() {
    setBusy(true);
    setNote(null);
    const res = await postKit<{ code?: string }>({ action: "override-code", eventId, group, reason });
    setBusy(false);
    if (res.ok && res.code) {
      setCode(res.code);
      setNote({ ok: true, text: res.message ?? "" });
    } else {
      setNote({ ok: false, text: res.message ?? "Could not make the code" });
    }
  }

  function close() {
    setOpen(false);
    setReason("");
    setNote(null);
    setCode(null);
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <Icon name="lock" size={14} />
        Override code
      </Button>
      <Modal
        open={open}
        onClose={close}
        title={`Override code: ${group}`}
        subtitle="Only when the WhatsApp code can't arrive. The receiver must still be on the list, and a photo is still taken."
        icon="lock"
        width={480}
      >
        {code ? (
          <div className="space-y-3">
            <p className="text-center font-mono text-32 font-semibold tracking-[0.2em] text-ink">{code}</p>
            <NoteLine note={note} />
            <p className="text-14 text-ink-tertiary">
              Shown once. Only the latest admin code of a group works. The volunteer taps &quot;Use an admin code
              instead&quot; and types it.
            </p>
          </div>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void make();
            }}
          >
            <TextField
              id={`override-reason-${group}`}
              label="Reason (logged)"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 200))}
              placeholder="e.g. rep's phone is dead"
            />
            <Button type="submit" variant="dark" disabled={busy || reason.trim().length < 3}>
              <Icon name="lock" size={16} />
              {busy ? "Making code..." : "Make code"}
            </Button>
            <NoteLine note={note} />
          </form>
        )}
      </Modal>
    </>
  );
}

/** Opens the private handover photo through a 10-minute signed URL. */
export function HandoverPhotoButton({ handoverId, label = "Photo" }: { handoverId: string; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setBusy(true);
    setError(null);
    const res = await postKit<{ url?: string }>({ action: "handover-photo-url", handoverId });
    setBusy(false);
    if (res.ok && res.url) setUrl(res.url);
    else setError(res.message ?? "Could not open the photo");
  }

  return (
    <>
      <Button size="sm" onClick={show} disabled={busy}>
        <Icon name="image" size={14} />
        {label}
      </Button>
      {error && <span className="text-12 font-medium text-on-tint-orange">{error}</span>}
      <Modal open={!!url} onClose={() => setUrl(null)} title="Handover photo" icon="image" width={720}>
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket
          <img src={url} alt="Receiver with the boxes at handover" className="mx-auto max-h-[70vh] rounded-8" />
        )}
      </Modal>
    </>
  );
}
