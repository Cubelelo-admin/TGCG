"use client";

import { useRef, useState } from "react";
import { Banner, Button, Card, TextField } from "@/components/ds";
import type { ReminderStatus } from "@/lib/bib-reminder-shared";

/**
 * Configuration -> WA Group: the BIB collection reminder on WhatsApp, an English and a Hindi message, each once to each
 * expo runner with a phone (only the languages whose campaign is set). A test send first, then Send to all: the page asks the API for one batch after another (keep the tab open); Stop ends after the
 * batch in flight. Sending: admins only (the API checks it again).
 */

const n = (v: number) => v.toLocaleString("en-IN");

type BatchAnswer = { sent: number; failed: number; skipped: number; status: ReminderStatus | null };

export default function BibReminderCard({
  eventId,
  initial,
  canSend,
}: {
  eventId: string;
  initial: ReminderStatus | null;
  canSend: boolean;
}) {
  const [status, setStatus] = useState<ReminderStatus | null>(initial);
  const [phone, setPhone] = useState("");
  const [bib, setBib] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [testNote, setTestNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<"new" | "retry" | null>(null);
  const [runDone, setRunDone] = useState({ sent: 0, failed: 0 });
  const [error, setError] = useState<string | null>(null);
  const stop = useRef(false);

  if (!status) {
    return (
      <Card title="BIB collection reminder">
        <Banner tone="danger" title="Could not load the reminder counts">
          Refresh the page; if it keeps failing, check the server logs.
        </Banner>
      </Card>
    );
  }
  const langs = status.languages;
  const live = langs.filter((l) => l.campaignSet);
  const missing = langs.filter((l) => !l.campaignSet);
  const first = langs[0]?.counts;
  const left = live.reduce((t, l) => t + l.counts.left, 0);
  const failedAll = live.reduce((t, l) => t + l.counts.failed, 0);

  async function sendTest() {
    setTestBusy(true);
    setTestNote(null);
    try {
      const res = await fetch("/api/admin/bib-reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", eventId, phone, bib: bib.trim() || undefined }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        who?: string;
        results?: { label: string; error: string | null }[];
      };
      if (!res.ok || !body.results) {
        setTestNote({ ok: false, text: body.error ?? "Test failed" });
      } else {
        const bad = body.results.filter((r) => r.error);
        const each = body.results.map((r) => `${r.label} ${r.error ? `failed (${r.error})` : "sent"}`).join(", ");
        setTestNote({ ok: bad.length === 0, text: `To ${phone.trim()} with ${body.who}: ${each}.` });
      }
    } catch {
      setTestNote({ ok: false, text: "No connection. Try again." });
    } finally {
      setTestBusy(false);
    }
  }

  async function run(mode: "new" | "retry") {
    setConfirming(false);
    setError(null);
    setRunning(mode);
    setRunDone({ sent: 0, failed: 0 });
    stop.current = false;
    // A retry pass tries each failed runner once; a send to all goes on until no one is left.
    let tries = mode === "retry" ? failedAll : Infinity;
    try {
      while (!stop.current && tries > 0) {
        const res = await fetch("/api/admin/bib-reminder", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "send", eventId, mode }),
        });
        const body = (await res.json().catch(() => ({}))) as Partial<BatchAnswer> & { error?: string };
        if (!res.ok) {
          setError(body.error ?? "Sending stopped: the server refused");
          break;
        }
        if (body.status) setStatus(body.status);
        const did = (body.sent ?? 0) + (body.failed ?? 0) + (body.skipped ?? 0);
        setRunDone((d) => ({ sent: d.sent + (body.sent ?? 0), failed: d.failed + (body.failed ?? 0) }));
        if (did === 0) break;
        tries -= did;
      }
    } catch {
      setError("Sending stopped: no connection. Press Send again to carry on; no one gets it twice.");
    } finally {
      setRunning(null);
    }
  }

  return (
    <Card title="BIB collection reminder">
      {missing.length > 0 && (
        <div className="mb-4">
          <Banner tone="note" title={live.length === 0 ? "Not set up yet" : `${missing.map((l) => l.label).join(", ")} not set up`}>
            When a template is approved, put its AiSensy campaign name in Vercel as{" "}
            {missing.map((l) => `${l.envName} (${l.label})`).join(" and ")}, then redeploy.
            {live.length > 0 && " Until then Send to all sends only the languages set up."}
          </Banner>
        </div>
      )}

      {first && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-14">
          <Stat label="Expo runners" value={n(first.runners)} />
          <Stat label="No phone" value={n(first.noPhone)} />
        </div>
      )}
      <div className="mt-4 flex flex-col gap-4">
        {langs.map((l) => {
          const c = l.counts;
          const reachable = c.runners - c.noPhone;
          const pct = reachable > 0 ? Math.round((c.sent / reachable) * 100) : 0;
          return (
            <div key={l.label}>
              <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                <p className="w-[72px] text-14 font-medium text-ink">{l.label}</p>
                {l.campaignSet ? (
                  <>
                    <Stat label="Sent" value={n(c.sent)} tone="green" />
                    {c.sending > 0 && <Stat label="Sending" value={n(c.sending)} />}
                    <Stat label="Failed" value={n(c.failed)} tone={c.failed > 0 ? "red" : undefined} />
                    <Stat label="Left" value={n(c.left)} />
                  </>
                ) : (
                  <p className="text-12 text-ink-tertiary">Not set up ({l.envName})</p>
                )}
              </div>
              {l.campaignSet && (
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-tertiary" aria-hidden>
                  <div className="h-full bg-[#17B26A]" style={{ width: `${pct}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-12 text-ink-tertiary">
        Each runner with a phone gets English, then Hindi: each message once, never twice.
      </p>

      {!canSend ? (
        <p className="mt-4 text-12 text-ink-tertiary">Only admins can send the reminder.</p>
      ) : (
        live.length > 0 && (
          <>
            <div className="mt-5 border-t border-line-secondary pt-4">
              <p className="text-14 font-medium text-ink">1. Send a test</p>
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <div className="w-[200px]">
                  <TextField
                    label="Mobile"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setTestNote(null);
                    }}
                  />
                </div>
                <div className="w-[140px]">
                  <TextField label="BIB (optional)" inputMode="numeric" value={bib} onChange={(e) => setBib(e.target.value)} />
                </div>
                <Button variant="outline" onClick={() => void sendTest()} disabled={testBusy || !phone.trim() || !!running}>
                  {testBusy ? "Sending…" : "Send test"}
                </Button>
              </div>
              <p className="mt-1 text-12 text-ink-tertiary">
                Sends {live.map((l) => l.label).join(" and ")}. With a BIB the test carries that runner&apos;s name,
                race and ticket link; without, sample values. A test never counts as a runner&apos;s reminder.
              </p>
              {testNote && (
                <p className={`mt-2 text-12 ${testNote.ok ? "text-on-tint-green" : "text-[#B42318]"}`}>{testNote.text}</p>
              )}
            </div>

            <div className="mt-5 border-t border-line-secondary pt-4">
              <p className="text-14 font-medium text-ink">2. Send to all</p>
              {running ? (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <p className="text-14 text-ink">
                    {running === "retry" ? "Retrying" : "Sending"}… {n(runDone.sent)} sent
                    {runDone.failed > 0 ? `, ${n(runDone.failed)} failed` : ""} so far. Keep this tab open.
                  </p>
                  <Button variant="red" onClick={() => (stop.current = true)}>
                    Stop
                  </Button>
                </div>
              ) : confirming ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p className="text-14 text-ink">
                    Send {n(left)} messages ({live.map((l) => l.label).join(" + ")}) now?
                  </p>
                  <Button variant="green" onClick={() => void run("new")}>
                    Yes, send
                  </Button>
                  <Button variant="outline" onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button variant="dark" onClick={() => setConfirming(true)} disabled={left === 0}>
                    {left === 0 ? "Everyone has it" : `Send to all (${n(left)} messages)`}
                  </Button>
                  {failedAll > 0 && (
                    <Button variant="outline" onClick={() => void run("retry")}>
                      Retry failed ({n(failedAll)})
                    </Button>
                  )}
                </div>
              )}
              {!running && runDone.sent + runDone.failed > 0 && !error && (
                <p className="mt-2 text-12 text-ink-tertiary">
                  Last run: {n(runDone.sent)} sent{runDone.failed > 0 ? `, ${n(runDone.failed)} failed` : ""}.
                </p>
              )}
              {error && <p className="mt-2 text-12 text-[#B42318]">{error}</p>}
              <p className="mt-2 text-12 text-ink-tertiary">
                About 40 messages every few seconds. Stop ends after the batch in flight; Send again carries on from where
                it stopped.
              </p>
            </div>
          </>
        )
      )}
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "green" | "red" }) {
  const color = tone === "green" ? "text-on-tint-green" : tone === "red" ? "text-[#B42318]" : "text-ink";
  return (
    <div>
      <p className="text-12 text-ink-tertiary">{label}</p>
      <p className={`text-18 font-semibold ${color}`}>{value}</p>
    </div>
  );
}
