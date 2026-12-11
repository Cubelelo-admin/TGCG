"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Banner, Button, Card, StatusPill, inputClass } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import { ADMIN_LEVEL, levelSummary } from "@/lib/access";
import type { AccessLevelRow, AccessUser } from "@/lib/access-admin";
import { postAccess, shortWhen } from "./access-client";

/**
 * Configuration → Access → Users (spec 4.1, choice Q): add a Google sign-in with a level, change a level (saves at
 * once), remove inline. Nobody can change or remove themselves, and the last admin can't be changed or removed: the
 * screen shows those rows locked, and the 0058 functions refuse them anyway.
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

  const levelOptions = (
    <>
      <option value="admin">{ADMIN_LEVEL}</option>
      {levels.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-[760px] text-14 text-ink-tertiary">
        People who sign in to this dashboard with Google. Each has one level, and the level decides which pages they see
        and whether they can change things there. A change reaches them on their next click.
      </p>

      {banner && (
        <div aria-live="polite">
          <Banner tone={banner.ok ? "info" : "danger"}>{banner.text}</Banner>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-12">
        <section aria-label="Users" className="min-w-0 overflow-hidden rounded-8 bg-white shadow-card lg:col-span-8">
          <form onSubmit={add} className="flex flex-wrap items-end gap-2.5 border-b border-line-secondary px-4 py-3.5">
            <label className="flex min-w-0 flex-[1_1_260px] flex-col gap-1 text-12 font-medium text-ink-secondary">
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
            <label className="flex flex-col gap-1 text-12 font-medium text-ink-secondary">
              Level
              <select value={levelChoice} onChange={(e) => setLevelChoice(e.target.value)} className={`${inputClass} w-40!`}>
                {levelOptions}
              </select>
            </label>
            <Button type="submit" variant="dark" disabled={busy}>
              Add user
            </Button>
          </form>

          {/* relative: the header's sr-only "Actions" (absolute) is clipped here, not widening the page on a phone. */}
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left">
              <thead>
                <tr className="text-12 text-ink-muted">
                  <Th className="w-[30%] pl-4">Email</Th>
                  <Th className="w-[17%]">Level</Th>
                  <Th className="w-[18%]">Added by</Th>
                  <Th className="w-[22%]">Last change</Th>
                  <Th className="w-[13%] pr-4 text-right">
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
                  const td = `px-3 py-2.5 align-middle ${i < users.length - 1 ? "border-b border-line-secondary" : ""}`;
                  return (
                    <tr key={u.email} className={asking ? "bg-tint-red" : undefined}>
                      <td className={`${td} pl-4 text-14`}>
                        <span className="break-all font-medium text-ink">{u.email}</span>
                        {self && (
                          <span className="ml-1.5 rounded-full bg-surface-tertiary px-[7px] py-px text-[11px] font-semibold text-ink-secondary">
                            You
                          </span>
                        )}
                      </td>
                      <td className={td}>
                        {locked ? (
                          <span className="flex flex-col items-start gap-0.5">
                            <StatusPill tone="info">{u.levelName}</StatusPill>
                            <span className="text-12 text-ink-tertiary">{self ? "Your own level" : "The last admin"}</span>
                          </span>
                        ) : (
                          <select
                            aria-label={`Level for ${u.email}`}
                            value={u.levelId ?? "admin"}
                            disabled={busy}
                            onChange={(e) =>
                              void send({ action: "user-set", email: u.email, level: e.target.value === "admin" ? null : e.target.value })
                            }
                            className={`${inputClass} h-8! w-[140px]! text-[13px]!`}
                          >
                            {levelOptions}
                          </select>
                        )}
                      </td>
                      <td className={`${td} text-14 text-ink`}>
                        <span className="break-all">{u.addedBy ?? "Set up in SQL"}</span>
                        <span className="block text-12 text-ink-tertiary">{shortWhen(u.addedAt)}</span>
                      </td>
                      <td className={`${td} text-[13px] text-ink-secondary`}>
                        {u.lastChange
                          ? `${u.lastChange.from} → ${u.lastChange.to} · ${shortWhen(u.lastChange.at, true)} · ${
                              u.lastChange.actor.toLowerCase() === me ? "you" : u.lastChange.actor.split("@")[0]
                            }`
                          : "—"}
                      </td>
                      <td className={`${td} pr-4 text-right`}>
                        {locked ? null : asking ? (
                          <InlineConfirm
                            danger
                            confirmLabel="Remove"
                            busy={busy}
                            onConfirm={() => void send({ action: "user-remove", email: u.email }, () => setConfirming(null))}
                            onCancel={() => setConfirming(null)}
                            className="ml-auto max-w-[260px] text-left"
                          >
                            <span className="text-12 text-on-tint-red">Remove access? Applies on their next click.</span>
                          </InlineConfirm>
                        ) : (
                          <Button
                            size="sm"
                            variant="red"
                            disabled={busy}
                            onClick={() => {
                              setConfirming(u.email);
                              setBanner(null);
                            }}
                          >
                            Remove
                          </Button>
                        )}
                      </td>
                    </tr>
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

        <div className="min-w-0 lg:col-span-4">
          <Card
            title="Levels"
            actions={
              <Link href="/admin/assets?tab=access&view=levels" className="text-14 text-link">
                Edit page grid
              </Link>
            }
          >
            <div className="flex flex-col">
              <LevelBlock
                name={ADMIN_LEVEL}
                users={admins}
                lines={["Edit: every page, and this Access tab", "Contact details: always on", "Locked: can't be changed"]}
              />
              {levels.map((l) => {
                const s = levelSummary(l);
                return <LevelBlock key={l.id} name={l.name} users={l.users} lines={[s.edit, s.view, s.none]} />;
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Th({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <th scope="col" className={`border-b border-line-secondary bg-surface-secondary px-3 py-2 font-medium ${className}`}>
      {children}
    </th>
  );
}

function LevelBlock({ name, users, lines }: { name: string; users: number; lines: [string, string, string] }) {
  return (
    <div className="flex flex-col gap-0.5 border-t border-line-secondary py-2.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex justify-between gap-2">
        <span className="text-14 font-medium text-ink">{name}</span>
        <span className="text-12 text-ink-tertiary">
          {users} user{users === 1 ? "" : "s"}
        </span>
      </div>
      <span className="text-12 text-ink-secondary">{lines[0]}</span>
      <span className="text-12 text-ink-secondary">{lines[1]}</span>
      <span className="text-12 text-ink-tertiary">{lines[2]}</span>
    </div>
  );
}
