"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Banner, Button, Icon, Select, inputClass } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import { ADMIN_LEVEL, PAGE_KEYS, PAGES, type LevelMode, type PageKey, type PageMode } from "@/lib/access";
import type { AccessLevelRow } from "@/lib/access-admin";
import { postAccess } from "./access-client";

/**
 * Configuration → Access → Levels (spec 4.2, choice P): pages down the side, levels across. Add level and Rename change
 * the draft, as the cells and switches do (marked yellow, counted in "N unsaved changes"), and all go with Save
 * changes (the new and changed levels only, one transaction in access_levels_save). Delete is at once, for a saved
 * level with no users while nothing is unsaved; an unsaved new level's Delete just drops it.
 */

type Col = {
  key: string;
  /** null = new, not saved yet. */
  id: string | null;
  name: string;
  contact: boolean;
  pages: Partial<Record<PageKey, LevelMode>>;
  users: number;
};

const MODES: { mode: PageMode; label: string }[] = [
  { mode: "none", label: "No access" },
  { mode: "view", label: "View" },
  { mode: "edit", label: "Edit" },
];
const START_FROM = [
  { id: "Viewer", label: "Viewer's pages" },
  { id: "Support", label: "Support's pages" },
  { id: "blank", label: "No access anywhere" },
] as const;
/** "Marked in yellow" (the mockup's #FFFAEB). */
const DIRTY = "bg-[#FFFAEB]";

const fromProps = (levels: AccessLevelRow[]): Col[] =>
  levels.map((l) => ({ key: l.id, id: l.id, name: l.name, contact: l.contact, pages: { ...l.pages }, users: l.users }));
const contactOn = (c: Pick<Col, "contact" | "pages">) => c.contact || c.pages.registrations === "edit";
const modeOf = (c: Pick<Col, "pages">, p: PageKey): PageMode => c.pages[p] ?? "none";

/** The SQL's words (access_levels_save), checked here first; the server checks again. */
function nameProblem(name: string, key: string, cols: Col[]): string | null {
  const n = name.trim();
  if (n.length < 1 || n.length > 30) return "A level name is 1 to 30 characters";
  if (n.toLowerCase() === ADMIN_LEVEL.toLowerCase()) return '"Admin" is the fixed level: pick another name';
  if (cols.some((c) => c.key !== key && c.name.trim().toLowerCase() === n.toLowerCase())) return `There is already a level called ${n}`;
  return null;
}

export default function LevelsGrid({ levels, admins }: { levels: AccessLevelRow[]; admins: number }) {
  const router = useRouter();
  const sig = JSON.stringify(levels);
  const [seen, setSeen] = useState(sig);
  const [cols, setCols] = useState<Col[]>(() => fromProps(levels));
  const [nextNew, setNextNew] = useState(1);
  const [renaming, setRenaming] = useState<{ key: string; draft: string; error: string | null } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ name: string; from: (typeof START_FROM)[number]["id"]; error: string | null } | null>(null);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // New levels from the server (after a save or a delete, router.refresh()): start the draft again from them. The
  // banner stays, so the save's answer is still on screen.
  if (seen !== sig) {
    setSeen(sig);
    setCols(fromProps(levels));
    setRenaming(null);
    setConfirmDelete(null);
  }

  const saved = new Map(levels.map((l) => [l.id, l]));
  const changesOf = (c: Col): number => {
    const o = c.id ? saved.get(c.id) : undefined;
    if (!o) return 1;
    return (
      Number(o.name !== c.name.trim()) +
      Number(contactOn(o) !== contactOn(c)) +
      PAGE_KEYS.filter((p) => modeOf(o, p) !== modeOf(c, p)).length
    );
  };
  const total = cols.reduce((n, c) => n + changesOf(c), 0);
  const cellDirty = (c: Col, p: PageKey) => {
    const o = c.id ? saved.get(c.id) : undefined;
    return !o || modeOf(o, p) !== modeOf(c, p);
  };

  const put = (key: string, fn: (c: Col) => Col) => {
    setCols((cs) => cs.map((c) => (c.key === key ? fn(c) : c)));
    setBanner(null);
  };
  const setMode = (key: string, p: PageKey, m: PageMode) =>
    put(key, (c) => {
      const pages = { ...c.pages };
      if (m === "none") delete pages[p];
      else pages[p] = m;
      return { ...c, pages };
    });

  function addLevel(e: FormEvent) {
    e.preventDefault();
    if (!adding) return;
    const key = `new-${nextNew}`;
    const error = nameProblem(adding.name, key, cols);
    if (error) {
      setAdding({ ...adding, error });
      return;
    }
    const base = adding.from === "blank" ? undefined : levels.find((l) => l.name === adding.from);
    setCols((cs) => [...cs, { key, id: null, name: adding.name.trim(), contact: false, pages: { ...(base?.pages ?? {}) }, users: 0 }]);
    setNextNew((n) => n + 1);
    setAdding(null);
    setBanner(null);
  }

  function finishRename() {
    if (!renaming) return;
    const error = nameProblem(renaming.draft, renaming.key, cols);
    if (error) {
      setRenaming({ ...renaming, error });
      return;
    }
    put(renaming.key, (c) => ({ ...c, name: renaming.draft.trim() }));
    setRenaming(null);
  }
  function renameKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      finishRename();
    } else if (e.key === "Escape") {
      setRenaming(null);
    }
  }

  function discard() {
    setCols(fromProps(levels));
    setRenaming(null);
    setConfirmDelete(null);
    setAdding(null);
    setBanner(null);
  }

  async function save() {
    const changed = cols.filter((c) => changesOf(c) > 0);
    if (changed.length === 0 || busy) return;
    for (const c of changed) {
      const error = nameProblem(c.name, c.key, cols);
      if (error) {
        setBanner({ ok: false, text: error });
        return;
      }
    }
    setBusy(true);
    const res = await postAccess({
      action: "levels-save",
      levels: changed.map((c) => ({ id: c.id, name: c.name.trim(), contact: contactOn(c), pages: c.pages })),
    });
    setBusy(false);
    setBanner({ ok: res.ok, text: res.message });
    if (res.ok) router.refresh();
  }

  async function del(c: Col) {
    if (!c.id) {
      setCols((cs) => cs.filter((x) => x.key !== c.key));
      return;
    }
    setBusy(true);
    const res = await postAccess({ action: "level-delete", levelId: c.id });
    setBusy(false);
    setConfirmDelete(null);
    setBanner({ ok: res.ok, text: res.message });
    if (res.ok) router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {banner && (
        <div aria-live="polite">
          <Banner tone={banner.ok ? "info" : "danger"}>{banner.text}</Banner>
        </div>
      )}

      <section aria-label="Page grid" className="min-w-0 rounded-8 bg-white shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line-secondary px-4 py-3.5">
          <div>
            <h2 className="text-16 font-semibold text-ink">What each level can open</h2>
            <p className="mt-0.5 text-12 text-ink-tertiary">Changes wait for Save changes, at the bottom.</p>
          </div>
          {adding ? (
            <form onSubmit={addLevel} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1.5 text-12 font-medium text-ink-secondary">
                Name
                <input
                  autoFocus
                  maxLength={30}
                  placeholder="e.g. Finance"
                  value={adding.name}
                  onChange={(e) => setAdding({ ...adding, name: e.target.value, error: null })}
                  aria-invalid={adding.error ? true : undefined}
                  className={`${inputClass} w-[180px]!`}
                />
              </label>
              <Select
                label="Start from"
                width={190}
                options={START_FROM.map((s) => ({ value: s.id, label: s.label }))}
                value={adding.from}
                onChange={(v) => setAdding({ ...adding, from: v as typeof adding.from })}
              />
              <Button type="button" onClick={() => setAdding(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="dark">
                Add
              </Button>
              {adding.error && (
                <p role="alert" className="basis-full text-12 text-on-tint-red">
                  {adding.error}
                </p>
              )}
            </form>
          ) : (
            <Button
              onClick={() => {
                setAdding({ name: "", from: "Viewer", error: null });
                setBanner(null);
              }}
            >
              Add level
            </Button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full table-fixed border-separate border-spacing-0 text-left" style={{ minWidth: 260 + 120 + 236 * cols.length }}>
            <thead>
              <tr>
                <th scope="col" className={`${headCell} sticky left-0 z-10 pl-4 text-12 text-ink-muted`}>
                  Page
                </th>
                <th scope="col" className={`${headCell} w-[120px] text-center`}>
                  <span className="inline-flex items-center gap-1 text-14 font-semibold text-ink">
                    <Icon name="lock" size={12} />
                    {ADMIN_LEVEL}
                  </span>
                  <span className="block text-12 font-normal text-ink-tertiary">
                    {admins} user{admins === 1 ? "" : "s"} · fixed
                  </span>
                </th>
                {cols.map((c) => {
                  const isNew = !c.id;
                  const renamingThis = renaming?.key === c.key;
                  const asking = confirmDelete === c.key;
                  return (
                    <th
                      key={c.key}
                      scope="col"
                      className={`${headCell} w-[236px] text-center ${isNew || (c.id && saved.get(c.id)?.name !== c.name.trim()) ? DIRTY : ""}`}
                    >
                      {renamingThis ? (
                        <span className="flex flex-col items-center gap-1">
                          <span className="flex items-center gap-1.5">
                            <input
                              autoFocus
                              maxLength={30}
                              aria-label={`New name for ${c.name}`}
                              value={renaming.draft}
                              onChange={(e) => setRenaming({ ...renaming, draft: e.target.value, error: null })}
                              onKeyDown={renameKey}
                              aria-invalid={renaming.error ? true : undefined}
                              className={`${inputClass} h-[30px]! w-[120px]! text-[13px]! font-normal`}
                            />
                            <button type="button" onClick={finishRename} className="text-12 font-medium text-link">
                              Done
                            </button>
                            <button type="button" onClick={() => setRenaming(null)} className="text-12 font-normal text-ink-tertiary">
                              Cancel
                            </button>
                          </span>
                          {renaming.error && (
                            <span role="alert" className="text-12 font-normal text-on-tint-red">
                              {renaming.error}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="block text-14 font-semibold text-ink">{c.name}</span>
                      )}
                      <span className="block text-12 font-normal text-ink-tertiary">
                        {isNew ? "New, not saved yet" : c.users === 0 ? "No users" : `${c.users} user${c.users === 1 ? "" : "s"}`}
                      </span>
                      {asking ? (
                        <InlineConfirm
                          danger
                          size="sm"
                          confirmLabel="Delete"
                          busy={busy}
                          onConfirm={() => void del(c)}
                          onCancel={() => setConfirmDelete(null)}
                          className="mt-1.5 justify-center px-2 py-2 font-normal"
                        >
                          <span className="text-12 text-on-tint-red">Delete {c.name}?</span>
                        </InlineConfirm>
                      ) : (
                        !renamingThis && (
                          <span className="mt-1 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-normal">
                            <button
                              type="button"
                              onClick={() => {
                                setRenaming({ key: c.key, draft: c.name, error: null });
                                setConfirmDelete(null);
                              }}
                              className="text-12 text-ink-tertiary hover:text-ink hover:underline"
                            >
                              Rename
                            </button>
                            <span aria-hidden="true" className="text-12 text-ink-disabled">
                              ·
                            </span>
                            {isNew ? (
                              <button
                                type="button"
                                onClick={() => void del(c)}
                                className="text-12 text-ink-tertiary hover:text-on-tint-red hover:underline"
                              >
                                Delete
                              </button>
                            ) : c.users > 0 ? (
                              <span className="text-12 text-ink-tertiary" title="Move its users to another level first">
                                Delete: has users
                              </span>
                            ) : total > 0 ? (
                              <span className="text-12 text-ink-tertiary" title="Save or discard your changes first">
                                Delete: save first
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setConfirmDelete(c.key);
                                  setRenaming(null);
                                  setBanner(null);
                                }}
                                className="text-12 text-ink-tertiary hover:text-on-tint-red hover:underline"
                              >
                                Delete
                              </button>
                            )}
                          </span>
                        )
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {PAGE_KEYS.map((p) => (
                <tr key={p}>
                  <th scope="row" className={`${rowHead} ${line} bg-white`}>
                    <span className="block text-14 font-medium text-ink">{PAGES[p].label}</span>
                    {PAGES[p].covers && <span className="block text-12 font-normal text-ink-tertiary">{PAGES[p].covers}</span>}
                  </th>
                  <td className={`${bodyCell} ${line} text-center`}>
                    <span className="text-12 text-ink-muted">Edit</span>
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className={`${bodyCell} ${line} text-center ${cellDirty(c, p) ? DIRTY : ""}`}>
                      <ModePicker
                        label={`${c.name} on ${PAGES[p].label}`}
                        value={modeOf(c, p)}
                        onPick={(m) => setMode(c.key, p, m)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row" className={`${rowHead} bg-surface-secondary`}>
                  <span className="block text-14 font-medium text-ink">Runner contact details</span>
                  <span className="block text-12 font-normal text-ink-tertiary">Names, emails, phone numbers, export</span>
                </th>
                <td className={`${bodyCell} bg-surface-secondary text-center`}>
                  <span className="text-12 text-ink-muted">On</span>
                </td>
                {cols.map((c) => {
                  const on = contactOn(c);
                  const forced = c.pages.registrations === "edit";
                  const o = c.id ? saved.get(c.id) : undefined;
                  return (
                    <td key={c.key} className={`${bodyCell} ${!o || contactOn(o) !== on ? DIRTY : ""}`}>
                      <span className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={`Contact details for ${c.name}`}
                          disabled={forced}
                          onClick={() => put(c.key, (x) => ({ ...x, contact: !x.contact }))}
                          className={`inline-flex h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${
                            on ? "justify-end bg-dark" : "justify-start bg-ink-disabled"
                          } disabled:cursor-not-allowed disabled:opacity-55`}
                        >
                          <span className="size-4 rounded-full bg-white shadow-card" />
                        </button>
                        <span className="w-[150px] text-left text-12 text-ink-secondary">
                          {forced ? "On (Edit on Registrations)" : on ? "On" : "Off: hidden, no export"}
                        </span>
                      </span>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>

        <div
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-b-8 border-t border-line-secondary px-4 py-3 ${
            total > 0 ? `sticky bottom-0 z-20 ${DIRTY}` : "bg-white"
          }`}
        >
          <span className="text-14 text-ink-secondary">
            {total > 0
              ? `${total} unsaved change${total === 1 ? "" : "s"}, marked in yellow.`
              : "No unsaved changes."}
          </span>
          <span className="flex gap-2">
            <Button disabled={total === 0 || busy} onClick={discard}>
              Discard
            </Button>
            <Button variant="dark" disabled={total === 0 || busy} onClick={() => void save()}>
              Save changes
            </Button>
          </span>
        </div>
      </section>

      <p className="text-12 text-ink-tertiary">
        Admin is fixed: Edit on every page and contact details on. The Access tab is admins only, whatever the Configuration
        row says. Edit on Registrations needs contact details, so it turns them on.
      </p>
    </div>
  );
}

const headCell = "border-b border-line-secondary bg-surface-secondary px-2 py-2.5 align-top font-medium";
const line = "border-b border-line-secondary";
const rowHead = "sticky left-0 z-10 py-2.5 pl-4 pr-2 text-left align-middle font-normal";
const bodyCell = "px-2 py-2.5 align-middle";

/** No access · View · Edit for one level on one page (Edit dark, View white, No access grey). */
function ModePicker({ label, value, onPick }: { label: string; value: PageMode; onPick: (m: PageMode) => void }) {
  return (
    <span role="radiogroup" aria-label={label} className="inline-grid grid-cols-[repeat(3,68px)] gap-0.5 rounded-8 bg-surface-tertiary p-0.5">
      {MODES.map(({ mode, label: text }) => {
        const on = value === mode;
        const look = !on
          ? "text-ink-tertiary hover:text-ink"
          : mode === "edit"
            ? "bg-dark font-medium text-white"
            : mode === "view"
              ? "bg-white font-medium text-ink shadow-[0_1px_2px_rgba(16,24,40,0.12)] ring-1 ring-line"
              : "bg-white font-medium text-ink-tertiary shadow-[0_1px_2px_rgba(16,24,40,0.12)]";
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(mode)}
            className={`h-7 whitespace-nowrap rounded-6 px-0 text-12 ${look}`}
          >
            {text}
          </button>
        );
      })}
    </span>
  );
}
