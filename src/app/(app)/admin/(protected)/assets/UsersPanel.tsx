"use client";

import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Banner, Button, Icon, Select, inputClass, type SelectOption } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import { ADMIN_LEVEL, levelLine } from "@/lib/access";
import type { AccessLevelRow, AccessUser } from "@/lib/access-admin";
import { postAccess, shortWhen } from "./access-client";

/**
 * Configuration → Access → Users (spec 4.1, choice Q; polished 11 Dec, docs/access-polish-design.md section 3): add a
 * Google sign-in with a level, change a level (Dock Select, saves at once), remove after an inline confirm in its own
 * row. Nobody can change or remove themselves, and the last admin can't be changed or removed: the screen shows those
 * rows locked, and the 0058 functions refuse them anyway.
 */
export default function UsersPanel({ users, levels, me }: { users: AccessUser[]; levels: AccessLevelRow[]; me: string }) {
  const router = useRouter();
  const defaultLevel = levels.find((l) => l.name === "Viewer")?.id ?? levels[0]?.id ?? "admin";
  const [email, setEmail] = useState("");
  const [levelChoice, setLevelChoice] = useState(defaultLevel);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const admins = users.filter((u) => u.levelId === null).length;

  async function send(body: Record<string, unknown>, after?: () => void) {
    setBusy(true);
    const res = await postAccess(body);
    setBusy(false);
    setBanner({ ok: res.ok, text: res.message });
    if (res.ok) {
      after?.();
      router.refresh();
    }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    void send({ action: "user-add", email, level: levelChoice === "admin" ? null : levelChoice }, () => {
      setEmail("");
      setLevelChoice(defaultLevel);
    });
  }

  const levelOptions: SelectOption[] = [
    { value: "admin", label: ADMIN_LEVEL },
    ...levels.map((l) => ({ value: l.id, label: l.name })),
  ];
  /** An email as the table shows it: "you", or the part before the @. null = a row from before Access. */
  const who = (address: string | null) =>
    address === null ? "First admin" : address.toLowerCase() === me ? "you" : address.split("@")[0];

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-[720px] text-14 text-ink-tertiary">
        People who sign in here with Google. Their level sets which pages they see and whether they can change things. A
        change applies on their next click.
      </p>

      {banner && (
        <div aria-live="polite">
          <Banner tone={banner.ok ? "info" : "danger"}>{banner.text}</Banner>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-label="Users" className="min-w-0 overflow-hidden rounded-8 bg-white shadow-card">
          <form
            onSubmit={add}
            className="grid items-end gap-3 border-b border-line-secondary p-4 sm:grid-cols-[minmax(0,1fr)_180px_auto]"
          >
            <label className="flex min-w-0 flex-col gap-1.5 text-12 font-medium text-ink-secondary">
              Email they sign in with (Google)
              <input
                type="email"
                required
                autoComplete="off"
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </label>
            <Select label="Level" options={levelOptions} value={levelChoice} onChange={setLevelChoice} disabled={busy} />
            <Button type="submit" variant="dark" disabled={busy}>
              Add user
            </Button>
          </form>

          {/* relative: the header's sr-only "Actions" (absolute) is clipped here, not widening the page on a phone. */}
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] table-fixed border-separate border-spacing-0 text-left">
              <thead>
                <tr className="text-12 text-ink-muted">
                  <Th className="w-[30%] pl-4">Email</Th>
                  <Th className="w-[196px]">Level</Th>
                  <Th className="w-[120px]">Added</Th>
                  <Th>Last change</Th>
                  <Th className="w-[88px] pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {users.map((u, i) => {
                  const self = u.email.toLowerCase() === me;
                  const lastAdmin = u.levelId === null && admins === 1;
                  const locked = self || lastAdmin;
                  const asking = confirming === u.email;
                  const current = u.levelId ?? "admin";
                  const line = i < users.length - 1 || asking ? "border-b border-line-secondary" : "";
                  const td = `h-14 px-3 align-middle ${line}`;
                  return (
                    <Fragment key={u.email}>
                      <tr className={asking ? "bg-tint-red" : undefined}>
                        <td className={`${td} pl-4 text-14`}>
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate font-medium text-ink" title={u.email}>
                              {u.email}
                            </span>
                            {self && (
                              <span className="shrink-0 rounded-full bg-surface-tertiary px-[7px] py-px text-[11px] font-semibold text-ink-secondary">
                                You
                              </span>
                            )}
                          </span>
                        </td>
                        <td className={td}>
                          {locked ? (
                            <span className="flex items-center gap-1.5 whitespace-nowrap text-14 text-ink">
                              <Icon name="lock" size={14} className="shrink-0 text-ink-tertiary" />
                              {u.levelName}
                              <span className="text-12 text-ink-tertiary">· {self ? "your own level" : "the last admin"}</span>
                            </span>
                          ) : (
                            <Select
                              width={168}
                              ariaLabel={`Level for ${u.email}`}
                              options={levelOptions}
                              value={current}
                              disabled={busy}
                              onChange={(v) => {
                                // Dock's Select answers every pick, the native one only a change.
                                if (v !== current) void send({ action: "user-set", email: u.email, level: v === "admin" ? null : v });
                              }}
                            />
                          )}
                        </td>
                        <td className={`${td} text-14`}>
                          <span className="block truncate text-ink">{who(u.addedBy)}</span>
                          <span className="block text-12 text-ink-tertiary">{shortWhen(u.addedAt)}</span>
                        </td>
                        <td className={`${td} text-14`}>
                          {u.lastChange ? (
                            <>
                              <span className="block truncate text-ink">
                                {u.lastChange.from} → {u.lastChange.to}
                              </span>
                              <span className="block truncate text-12 text-ink-tertiary">
                                {shortWhen(u.lastChange.at, true)} · {who(u.lastChange.actor)}
                              </span>
                            </>
                          ) : (
                            <span className="text-ink-tertiary">—</span>
                          )}
                        </td>
                        <td className={`${td} pr-4 text-right`}>
                          {!locked && !asking && (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Remove ${u.email}`}
                              onClick={() => {
                                setConfirming(u.email);
                                setBanner(null);
                              }}
                              className="h-7 rounded-6 px-2 text-[13px] text-ink-tertiary hover:bg-tint-red hover:text-on-tint-red disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      </tr>
                      {asking && (
                        <tr className="bg-tint-red">
                          <td colSpan={5} className={`px-4 py-2.5 ${i < users.length - 1 ? "border-b border-line-secondary" : ""}`}>
                            <InlineConfirm
                              danger
                              confirmLabel="Remove access"
                              busy={busy}
                              onConfirm={() => void send({ action: "user-remove", email: u.email }, () => setConfirming(null))}
                              onCancel={() => setConfirming(null)}
                            >
                              <span className="text-on-tint-red">Remove {u.email}? Their next click goes to Access denied.</span>
                            </InlineConfirm>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line-secondary px-4 py-2.5 text-12 text-ink-tertiary">
            {admins} admin{admins === 1 ? "" : "s"}. Nobody can change or remove themselves, and the last admin can&apos;t be
            changed or removed.
          </p>
        </section>

        <section aria-label="Levels" className="min-w-0 rounded-8 bg-white p-4 shadow-card">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-16 font-semibold text-ink">Levels</h2>
            <Link href="/admin/assets?tab=access&view=levels" className="text-14 text-link">
              Edit levels
            </Link>
          </div>
          <div>
            <LevelLine name={ADMIN_LEVEL} users={admins} line="Edits everything, this tab too · contact on · locked" />
            {levels.map((l) => (
              <LevelLine key={l.id} name={l.name} users={l.users} line={levelLine(l)} />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function Th({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <th scope="col" className={`border-b border-line-secondary bg-surface-secondary px-3 py-2 font-medium ${className}`}>
      {children}
    </th>
  );
}

function LevelLine({ name, users, line }: { name: string; users: number; line: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-line-secondary py-2.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-14 font-medium text-ink">{name}</span>
        <span className="rounded-full bg-surface-tertiary px-[7px] py-px text-[11px] font-semibold tabular-nums text-ink-secondary">
          {users}
        </span>
      </div>
      <span className="text-12 text-ink-secondary">{line}</span>
    </div>
  );
}
