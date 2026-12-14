"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Card, Icon, StatusPill, TextField } from "@/components/ds";
import { shrinkImage } from "@/lib/image-shrink";

/**
 * The corporate handover's receiver check, 0042 (docs/corporate-receiver-check-design.md), used by the order desk
 * since 0048: pick one of the company's authorised receivers, verify a WhatsApp code sent to them (or an admin's
 * override code), then photograph them with the boxes. The volunteer sees names and the last 4 digits only.
 * It makes no request itself: the order desk passes the real calls (handover-api.ts), the practice run pretend ones.
 */

export interface ReceiverCheckState {
  receiverId: string;
  receiverName: string;
  codeId: string;
  photoPath: string;
}

type Reply<T> = T & { ok: boolean; message?: string };
type Verified = { codeId?: string; verifiedBy?: "otp" | "override" };

/** Everything the receiver check asks the server (choice L). The real one: handoverApi in ./handover-api. */
export interface ReceiverCheckApi {
  sendCode: (group: string, receiverId: string) => Promise<Reply<{ codeId?: string; resendAfterSeconds?: number; retryAfterSeconds?: number }>>;
  verifyCode: (codeId: string, code: string) => Promise<Reply<Verified>>;
  adminCode: (group: string, code: string) => Promise<Reply<Verified>>;
  /** The shrunk photo; answers where it is stored. */
  uploadPhoto: (photo: File) => Promise<{ ok?: boolean; path?: string; message?: string }>;
}

/** The path a Pretend photo reports (practice runs only; nothing is stored). */
export const PRETEND_PHOTO_PATH = "practice-photo";

type Receiver = { id: string; name: string; mobileLast4: string };
type Note = { ok: boolean; text: string } | null;

const PHOTO = { maxSide: 1280, quality: 0.8, fallbackName: "handover" };

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p
      role={note.ok ? "status" : "alert"}
      className={`mt-3 flex items-start gap-2 rounded-8 px-3 py-2 text-14 font-medium ${
        note.ok ? "bg-tint-green text-on-tint-green" : "bg-tint-orange text-on-tint-orange"
      }`}
    >
      <Icon name={note.ok ? "checkCircle" : "warning"} size={18} className="mt-px shrink-0" />
      <span className="min-w-0">{note.text}</span>
    </p>
  );
}

export default function ReceiverCheck({
  group,
  receivers,
  ready,
  codeRejected,
  photoRejected,
  onRefresh,
  onChange,
  api,
  codeHint,
  pretendPhoto,
}: {
  /** The company (kit_group): codes and receivers are per company. */
  group: string;
  receivers: Receiver[];
  /** Every box is scanned out: only then can a code be sent (a verified code lasts 15 minutes). */
  ready: boolean;
  /** Bumped by the station when kit_corp_handover refused the code or the photo, to make the volunteer redo it. */
  codeRejected: number;
  photoRejected: number;
  onRefresh: () => void;
  onChange: (state: ReceiverCheckState | null) => void;
  /** The server calls: the real ones at the desk, pretend ones in a practice run. */
  api: ReceiverCheckApi;
  /** Practice runs: drawn above the code field (the pretend WhatsApp message). */
  codeHint?: ReactNode;
  /** Practice runs: shows the dashed Pretend photo button; called when it is tapped. */
  pretendPhoto?: () => void;
}) {
  const [receiverId, setReceiverId] = useState("");
  const [mode, setMode] = useState<"otp" | "admin">("otp");
  const [sentCodeId, setSentCodeId] = useState("");
  const [code, setCode] = useState("");
  const [verified, setVerified] = useState<{ codeId: string; by: "otp" | "override" } | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [codeNote, setCodeNote] = useState<Note>(null);
  const [photo, setPhoto] = useState<{ path: string; preview: string | null } | null>(null);
  const [photoNote, setPhotoNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // A refusal from kit_corp_handover (stale or used code, photo not recognised): redo that step.
  const [seenCode, setSeenCode] = useState(codeRejected);
  const [seenPhoto, setSeenPhoto] = useState(photoRejected);
  if (seenCode !== codeRejected) {
    setSeenCode(codeRejected);
    setVerified(null);
    setSentCodeId("");
    setCode("");
    setResendIn(0);
  }
  if (seenPhoto !== photoRejected) {
    setSeenPhoto(photoRejected);
    setPhoto(null);
  }

  const receiver = receivers.find((r) => r.id === receiverId) ?? null;

  // Tell the station whenever the check is complete (or no longer is).
  useEffect(() => {
    onChange(
      receiver && verified && photo
        ? { receiverId: receiver.id, receiverName: receiver.name, codeId: verified.codeId, photoPath: photo.path }
        : null,
    );
  }, [receiver, verified, photo, onChange]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => () => {
    if (photo?.preview) URL.revokeObjectURL(photo.preview);
  }, [photo]);

  function pick(id: string) {
    if (id === receiverId) return;
    setReceiverId(id);
    setSentCodeId("");
    setCode("");
    setVerified(null);
    setResendIn(0);
    setCodeNote(null);
  }

  async function sendCode() {
    setBusy(true);
    const res = await api.sendCode(group, receiverId);
    setBusy(false);
    setCodeNote({ ok: res.ok, text: res.message ?? (res.ok ? "Code sent" : "Could not send the code") });
    if (res.ok && res.codeId) {
      setSentCodeId(res.codeId);
      setCode("");
      setResendIn(res.resendAfterSeconds ?? 30);
    } else if (res.retryAfterSeconds) {
      setResendIn(res.retryAfterSeconds);
    }
  }

  async function checkCode() {
    setBusy(true);
    const res = await (mode === "otp" ? api.verifyCode(sentCodeId, code) : api.adminCode(group, code));
    setBusy(false);
    if (res.ok && res.codeId) {
      setVerified({ codeId: res.codeId, by: res.verifiedBy ?? (mode === "otp" ? "otp" : "override") });
      setCodeNote(null);
    } else {
      setCodeNote({ ok: false, text: res.message ?? "That code doesn't match" });
    }
  }

  async function takePhoto(file: File | undefined) {
    if (!file) return;
    setPhotoNote(null);
    setBusy(true);
    const shrunk = await shrinkImage(file, PHOTO);
    if (!shrunk) {
      setBusy(false);
      return setPhotoNote({ ok: false, text: "Take the photo again with the camera" });
    }
    const res = await api.uploadPhoto(shrunk);
    setBusy(false);
    if (!res.ok || !res.path) return setPhotoNote({ ok: false, text: res.message ?? "Could not upload the photo: try again" });
    setPhoto({ path: res.path, preview: URL.createObjectURL(shrunk) });
  }

  if (receivers.length === 0) {
    return (
      <Card title="Receiver">
        <div
          role="alert"
          className="flex items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange"
        >
          <Icon name="warning" size={20} className="mt-px shrink-0" />
          <p className="min-w-0">No authorised receiver for {group}: ask an admin to add one on Corporate → Companies.</p>
        </div>
        <Button onClick={onRefresh} className="mt-3">
          <Icon name="refresh" size={16} />
          Refresh list
        </Button>
      </Card>
    );
  }

  const codeOk = /^\d{6}$/.test(code);

  return (
    <>
      <Card title="Receiver">
        <p className="-mt-2 mb-3 text-14 text-ink-tertiary">Tap the person collecting. Only these people may collect.</p>
        <div className="grid gap-2" role="radiogroup" aria-label="Authorised receiver">
          {receivers.map((r) => {
            const on = r.id === receiverId;
            return (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy || !!verified}
                onClick={() => pick(r.id)}
                className={`flex min-h-12 items-center justify-between gap-3 rounded-8 border px-4 py-2.5 text-left text-16 ${
                  on ? "border-dark bg-surface-secondary font-semibold text-ink" : "border-line text-ink"
                } disabled:cursor-default`}
              >
                <span className="min-w-0">{r.name}</span>
                <span className="shrink-0 font-mono text-14 text-ink-tertiary">••••••{r.mobileLast4}</span>
              </button>
            );
          })}
        </div>
        <button type="button" onClick={onRefresh} className="mt-2 text-14 font-medium text-ink-secondary underline">
          Someone new? Ask an admin to add them, then refresh the list
        </button>

        {receiver && !ready && <p className="mt-4 text-14 text-ink-tertiary">Scan every box out, then send the code.</p>}

        {receiver && ready && !verified && (
          <div className="mt-4 space-y-3 border-t border-line-secondary pt-4">
            {mode === "otp" ? (
              <>
                <Button onClick={sendCode} disabled={busy || resendIn > 0} className="h-12! w-full">
                  <Icon name="whatsapp" size={18} />
                  {sentCodeId
                    ? resendIn > 0
                      ? `Resend in 0:${String(resendIn).padStart(2, "0")}`
                      : "Resend code"
                    : `Send code on WhatsApp to ${receiver.name}`}
                </Button>
                {sentCodeId && codeHint}
                {sentCodeId && (
                  <TextField
                    id="handover-code"
                    label="Code they read out (6 digits)"
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                  />
                )}
              </>
            ) : (
              <TextField
                id="handover-admin-code"
                label="Admin code (6 digits, from an admin by phone)"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
              />
            )}
            {(mode === "admin" || sentCodeId) && (
              <Button variant="dark" onClick={checkCode} disabled={busy || !codeOk} className="h-12! w-full">
                <Icon name="check" size={18} />
                {mode === "otp" ? "Verify code" : "Check admin code"}
              </Button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "otp" ? "admin" : "otp");
                setCode("");
                setCodeNote(null);
              }}
              className="text-14 font-medium text-ink-secondary underline"
            >
              {mode === "otp" ? "Code not arriving? Use an admin code instead" : "Back to the WhatsApp code"}
            </button>
            <NoteLine note={codeNote} />
          </div>
        )}

        {receiver && verified && (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line-secondary pt-4">
            <StatusPill tone="active">
              {verified.by === "otp" ? `Verified: WhatsApp code to ${receiver.name}` : "Verified: admin code"}
            </StatusPill>
            <Button
              className="h-11!"
              disabled={busy}
              onClick={() => {
                // Wrong person picked: start the receiver check over (a new code is needed).
                setVerified(null);
                setSentCodeId("");
                setCode("");
                setResendIn(0);
                setPhoto(null);
                setReceiverId("");
              }}
            >
              <Icon name="undo" size={14} />
              Start again
            </Button>
          </div>
        )}
      </Card>

      {receiver && verified && (
        <Card title="Photo of the receiver with the boxes">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              void takePhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {photo ? (
            <div className="space-y-3">
              {photo.preview ? (
                /* eslint-disable-next-line @next/next/no-img-element -- a local object URL preview */
                <img src={photo.preview} alt={`${receiver.name} with the boxes`} className="max-h-72 rounded-8 border border-line" />
              ) : (
                <div
                  role="img"
                  aria-label="Pretend photo"
                  className="flex h-40 w-full max-w-xs items-center justify-center rounded-8 border border-line bg-surface-tertiary text-14 text-ink-tertiary"
                >
                  Pretend photo
                </div>
              )}
              <Button onClick={() => fileRef.current?.click()} disabled={busy}>
                <Icon name="refresh" size={16} />
                Retake
              </Button>
            </div>
          ) : (
            <>
              <Button onClick={() => fileRef.current?.click()} disabled={busy} className="h-12! w-full">
                <Icon name="image" size={18} />
                {busy ? "Uploading photo..." : "Take photo"}
              </Button>
              {pretendPhoto && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setPhoto({ path: PRETEND_PHOTO_PATH, preview: null });
                      pretendPhoto();
                    }}
                    className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-6 border-2 border-dashed border-[#F79009] bg-[#FFFAEB] px-3 text-14 font-semibold text-[#93370D] hover:bg-[#FEF0C7] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Icon name="image" size={18} />
                    Pretend photo
                  </button>
                  <p className="mt-2 text-14 text-ink-tertiary">The photo stays on this phone. Nothing is uploaded.</p>
                </>
              )}
            </>
          )}
          <NoteLine note={photoNote} />
        </Card>
      )}
    </>
  );
}
