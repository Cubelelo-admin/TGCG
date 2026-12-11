# Access page polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Configuration → Access looks like the rest of the dashboard: Dock `Select` for every level picker, a quiet Remove, even rows, a compact Levels card on Users; on Levels, fixed level columns with the picker centred, one Admin note, short page notes, quiet Rename · Delete. The collapsed sidebar's hover names show above every page. Nothing the page does or saves changes.

**Architecture:** UI only. `src/lib/access.ts` gets the shorter page notes and `levelLine` (in place of `levelSummary`, whose only caller is the Users view). `UsersPanel.tsx` and `LevelsGrid.tsx` change their markup and keep every handler, API body and rule. `Sidebar.tsx` gets `z-40`.

**Tech Stack:** Next.js 16 App Router, React client components, Tailwind v4, Dock (`@/components/ds`: `Select`, `Button`, `Icon`, `Banner`, `inputClass`), `InlineConfirm`.

**Spec:** `docs/access-polish-design.md` (approved with the mockup, 11 Dec 2026). Mockup: Access canvas, second row, boards `project/UsersPolish.dc.html` and `project/LevelsPolish.dc.html` (slug `851c748a-9246-4550-ba5e-32d211a9e565`, read only).

**Testing note:** no JS test runner (the user does not want one), no database change. Per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` as an admin (the **production** database: open menus and confirms, then Cancel or Discard; never pick a new level, Remove, Save, Add or Delete).

**Commits:** one commit at the end, only after the user's yes, `git fetch` first. Never stage `.env.local`, `.taste-skill/`, `shots/`, `.playwright-mcp/`, `AGENTS.md`, `CLAUDE.md`.

**Next.js docs:** nothing here touches routing, data or caching (client markup only), so no guide applies beyond what the Access plan read.

All paths under `src/app/(app)/admin/(protected)/` are written short: `assets/UsersPanel.tsx`.

## Ground rules

- `core.autocrlf` is true: keep every file LF (Edit tool, or Python reading with `newline=""`, replacing `\r\n` with `\n`, asserting each old text occurs once, writing LF).
- Same behaviour: the same `postAccess` bodies (`user-add`, `user-set`, `user-remove`, `levels-save`, `level-delete`), the same locks (self, last admin), the same draft rules on Levels.
- No `window.confirm`; codes and emails never monospace; the user's own email never in a doc or commit.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | Dock `Select` as it is (36 px, `width` prop); no new size | One component, the same height as the email field; rows are 56 px anyway. |
| B | A Select pick of the level already set does nothing | Dock `Select` calls `onChange` on every click, the native select only on a change. |
| C | Remove's confirm is `InlineConfirm` in its own full-width row under the user | The 88 px actions cell can't hold the question; focus still lands on Cancel. Button order stays `InlineConfirm`'s (confirm, then Cancel), as everywhere else in the app. |
| D | `levelSummary` is replaced by `levelLine` | Its only caller is the Users view's card. |
| E | The page notes change in `PAGES[…].covers` | Only the Levels grid shows them. |
| F | Levels table `table-fixed`, Admin 120 px, levels 236 px, Page auto, `minWidth` 260 + 120 + 236 × n | The Page column absorbs the width; the picker never floats in a wide cell; many levels scroll sideways with the Page column pinned (as now). |
| G | The Users / Levels switch is left as it is unless Task 5 shows a ring after a mouse click alone | The ring is `:focus-visible`; Chrome shows it once a key is pressed while the link has focus. |
| H | The sidebar's `z-40` (done) ships with this | It is the fix for the hover names the user reported on this page. |

## File map

| File | Change |
|---|---|
| `src/components/ds/Sidebar.tsx` | `z-40` on the nav (done, Task 1) |
| `src/lib/access.ts` | 5 `covers` strings; `levelLine` in place of `levelSummary` |
| `assets/UsersPanel.tsx` | rewritten markup (handlers kept) |
| `assets/LevelsGrid.tsx` | header, cells, picker, contact row, Add level form, texts |
| `assets/AccessTab.tsx` | only if Task 5 Step 3 needs the blur |

---

### Task 1: Sidebar hover names above the page (done 11 Dec)

- [x] **Step 1:** `src/components/ds/Sidebar.tsx`: the nav's class gains `z-40` (`sticky top-0 z-40 flex h-screen …`) and its comment says why (sticky = own stacking context; z-40 is above the page's sticky layers z-10 to z-30, below the phone overlay z-50, Modal z-[200], Popover z-[300]). The desktop wrapper in `AdminShell.tsx` is not positioned, so the z-index counts at the root.
- [x] **Step 2:** `npx tsc --noEmit` and `npx eslint --max-warnings=0 src/components/ds/Sidebar.tsx`: clean.

### Task 2: `src/lib/access.ts`

- [x] **Step 1:** The page notes:

```ts
  registrations: { label: "Registrations", href: "/admin/registrations", covers: "Also Deleted registrations and Collections" },
  corporate: { label: "Corporate", href: "/admin/corporate", covers: "Also the Handover desk" },
  expo: { label: "Expo", href: "/admin/expo", covers: "Also the Desk station and Expo TV" },
  support: { label: "Support desk", href: "/admin/expo?tab=support", covers: "Also Special tasks and Remarks" },
```

and in `configuration`: `covers: "Every tab except Access",`.

- [x] **Step 2:** Replace the whole `levelSummary` function with:

```ts
/**
 * One line for a level on the Users view's Levels card (polish, 11 Dec): "Edits Support desk · views 7 pages ·
 * contact off". Up to 2 pages are named, more are counted.
 */
export function levelLine(level: Pick<AccessLevel, "contact" | "pages">): string {
  const by = (m: PageMode) => PAGE_KEYS.filter((p) => (level.pages[p] ?? "none") === m);
  const [edits, views] = [by("edit"), by("view")];
  const list = (keys: PageKey[]) =>
    keys.length <= 2 ? keys.map((k) => PAGES[k].label).join(" and ") : `${keys.length} pages`;
  const contact = `contact ${level.contact || level.pages.registrations === "edit" ? "on" : "off"}`;
  const parts =
    edits.length > 0
      ? [`Edits ${list(edits)}`, ...(views.length > 0 ? [`views ${list(views)}`] : [])]
      : views.length > 0
        ? [`Views ${list(views)}`, "edits nothing"]
        : ["No access anywhere"];
  return [...parts, contact].join(" · ");
}
```

- [x] **Step 3:** `grep -rn "levelSummary" src` shows only `assets/UsersPanel.tsx` (fixed in Task 3). `npx tsc --noEmit` fails there until Task 3: expected.

### Task 3: `assets/UsersPanel.tsx`

- [x] **Step 1:** Imports and the options list:

```tsx
import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Banner, Button, Icon, Select, inputClass, type SelectOption } from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import { ADMIN_LEVEL, levelLine } from "@/lib/access";
```

`levelOptions` (the `<option>` fragment) becomes:

```tsx
  const levelOptions: SelectOption[] = [
    { value: "admin", label: ADMIN_LEVEL },
    ...levels.map((l) => ({ value: l.id, label: l.name })),
  ];
  /** An email as the table shows it: "you", or the part before the @. null = a row from before Access. */
  const who = (email: string | null) =>
    email === null ? "First admin" : email.toLowerCase() === me ? "you" : email.split("@")[0];
```

`send`, `add`, the state and the intro paragraph stay; the paragraph's text becomes "People who sign in here with Google. Their level sets which pages they see and whether they can change things. A change applies on their next click." (`max-w-[720px]`).

- [x] **Step 2:** The layout: `<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">`; the Users `section` loses `lg:col-span-8`.

- [x] **Step 3:** The form:

```tsx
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
```

(`Select`'s `label` is Dock's `FieldLabel`: 12 px medium grey with `mb-1.5`, the same as the email label; it is also the button's `aria-label`.)

- [x] **Step 4:** The table head: `<table className="w-full min-w-[720px] table-fixed border-separate border-spacing-0 text-left">`; columns `w-[30%] pl-4` Email, `w-[196px]` Level, `w-[120px]` Added, (no width) Last change, `w-[88px] pr-4` with the sr-only Actions.

- [x] **Step 5:** The rows (each user a `Fragment`: the row, then its confirm row while asking):

```tsx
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
```

(`Icon` takes `className`; `text-ink-muted` and `text-ink-disabled` are theme colours: checked 11 Dec.)

- [x] **Step 6:** The footer line stays. The Levels card (in place of `Card` + `LevelBlock`):

```tsx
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
```

```tsx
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
```

Remove `LevelBlock`, `StatusPill` and `Card` from the imports if unused; `Th` stays.

- [x] **Step 7:** `npx tsc --noEmit`; `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/assets/UsersPanel.tsx" src/lib/access.ts`: clean.

### Task 4: `assets/LevelsGrid.tsx`

- [x] **Step 1:** Imports: `import { Banner, Button, Icon, Select, inputClass } from "@/components/ds";`. `START_FROM` stays; the Select's options are `START_FROM.map((s) => ({ value: s.id, label: s.label }))`.

- [x] **Step 2:** Card header text: `"Changes wait for Save changes, at the bottom."`. The Add level form: the native `<select>` becomes

```tsx
              <Select
                label="Start from"
                width={190}
                options={START_FROM.map((s) => ({ value: s.id, label: s.label }))}
                value={adding.from}
                onChange={(v) => setAdding({ ...adding, from: v as typeof adding.from })}
              />
```

the Name label gets `gap-1.5`, and the buttons are Cancel (outline) then Add (dark).

- [x] **Step 3:** The table: `className="w-full table-fixed border-separate border-spacing-0 text-left"` and `style={{ minWidth: 260 + 120 + 236 * cols.length }}`. Page header: drop `w-[190px]`. Admin header:

```tsx
                <th scope="col" className={`${headCell} w-[120px] text-center`}>
                  <span className="inline-flex items-center gap-1 text-14 font-semibold text-ink">
                    <Icon name="lock" size={12} />
                    {ADMIN_LEVEL}
                  </span>
                  <span className="block text-12 font-normal text-ink-tertiary">
                    {admins} user{admins === 1 ? "" : "s"} · fixed
                  </span>
                </th>
```

Each level header: `w-[236px] text-center` in place of `min-w-[186px]`; its users line reads `New, not saved yet` for a new level. The rename row is `inline-flex` (centred by the cell). The links row:

```tsx
                          <span className="mt-1 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-normal">
                            <button type="button" onClick={…as now…} className="text-12 text-ink-tertiary hover:text-ink hover:underline">
                              Rename
                            </button>
                            <span aria-hidden="true" className="text-12 text-ink-disabled">·</span>
                            {isNew ? (
                              <button type="button" onClick={() => void del(c)} className="text-12 text-ink-tertiary hover:text-on-tint-red hover:underline">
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
                              <button type="button" disabled={busy} onClick={…as now…} className="text-12 text-ink-tertiary hover:text-on-tint-red hover:underline">
                                Delete
                              </button>
                            )}
                          </span>
```

The delete `InlineConfirm` keeps its props and gains `justify-center` in `className`.

- [x] **Step 4:** Body cells: the Admin cell `<td className={`${bodyCell} ${line} text-center`}><span className="text-12 text-ink-muted">Edit</span></td>`; level cells add `text-center`. Contact row: Admin cell `text-center` with `On` (`text-12 text-ink-muted`); each level cell's inner `span` becomes `flex items-center justify-center gap-2` and the words `w-[150px] text-left text-12 text-ink-secondary`, reading `On (Edit on Registrations)` when forced.

- [x] **Step 5:** `ModePicker`: the group is `inline-grid grid-cols-[repeat(3,68px)] gap-0.5 rounded-8 bg-surface-tertiary p-0.5`; each button `h-7 whitespace-nowrap rounded-6 px-0 text-12` (looks as now).

- [x] **Step 6:** The note under the card: "Admin is fixed: Edit on every page and contact details on. The Access tab is admins only, whatever the Configuration row says. Edit on Registrations needs contact details, so it turns them on." (the "Pages without a sidebar item follow their parent" sentence goes: the row notes say it now).

- [x] **Step 7:** `npx tsc --noEmit`; `npx eslint --max-warnings=0 "src/app/(app)/admin/(protected)/assets/LevelsGrid.tsx"`: clean.

### Task 5: Whole checks and browser checks (read only)

- [x] **Step 1:** `npx tsc --noEmit`; `npx eslint --max-warnings=0` on the 4 changed files; `npx next build --webpack`; every changed file LF (`python -c` on the bytes).
- [x] **Step 2:** `http://localhost:3000/admin/assets?tab=access` as an admin, 1440 px: the Add user Select opens a Dock menu; a row's Select opens a Dock menu (Esc closes it; **pick nothing new**); your own row shows the lock line; rows the same height; Remove turns red on hover; Remove → the confirm row → **Cancel**; the Levels card lines read right for each level.
- [x] **Step 3:** The Users / Levels switch: click Levels with the mouse, touch no key: no orange ring. Tab to it: ring. If a mouse click alone shows the ring, `AccessTab.tsx` gets a tiny client `SegLink` (`onClick={(e) => { if (e.detail > 0) e.currentTarget.blur(); }}`) for the two links; re-check.
- [x] **Step 4:** Levels at 1440 px: columns 236 px with centred pickers, Page notes on one line, Admin's faint Edit, Rename · Delete grey (Delete red on hover). Click one cell (yellow), then **Discard**. Add level → the Start from Select opens → **Cancel**. Collapse the sidebar and hover Floor board over the grid: the name shows above it. At 390 px: the grid scrolls sideways with Page pinned; Users table scrolls inside its box.
- [x] **Step 5:** Fix what the checks find; re-run Step 1.

### Task 6: Commit and push (after the user's yes)

- [x] **Step 1:** `git status`, the diff summary; ask the user.
- [x] **Step 2:** `git fetch`, then:

```bash
git add src/components/ds/Sidebar.tsx src/lib/access.ts \
  "src/app/(app)/admin/(protected)/assets/UsersPanel.tsx" "src/app/(app)/admin/(protected)/assets/LevelsGrid.tsx" \
  docs/access-polish-design.md docs/access-polish-plan.md
git commit -m "Access page polish: Dock Select for levels, quiet Remove, even rows, compact Levels card; Levels grid fixed columns with centred pickers, one Admin note, short page notes; sidebar above the page so the collapsed rail's hover names show

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

(add `assets/AccessTab.tsx` if Task 5 Step 3 changed it).

## Spec coverage

| Design section | Task |
|---|---|
| 3.1 Add form | 3.3 |
| 3.2–3.6 table, Level, Added, Last change, Remove | 3.4, 3.5 |
| 3.8 Levels card | 2.2, 3.6 |
| 4.1–4.2 columns, picker | 4.3, 4.5 |
| 4.3 Admin column | 4.3, 4.4 |
| 4.4 page notes | 2.1 |
| 4.5 level header | 4.3 |
| 4.6 texts | 4.2, 4.6 |
| 4.7 contact row | 4.4 |
| 4.8 Add level | 4.2 |
| 5.1 focus ring | 5.3 |
| 5.2 sidebar | 1 |

## Progress

| Date | Done |
|---|---|
| 11 Dec | Design + mockup approved; Task 1 (sidebar z-40) built, tsc + eslint clean; plan written |
| 11 Dec | Plan approved; Tasks 2–4 built (access.ts, UsersPanel, LevelsGrid), tsc + eslint (4 files) + next build clean, all LF |
| 11 Dec | Task 5 browser checks (read only, localhost, 1568 px): Users Select menus (Esc, nothing picked), lock line on own row, even rows, Remove confirm row then Cancel, Levels card lines; Levels columns and centred pickers, one-line page notes, Admin faint Edit, Rename · Delete grey, Add level Start from Select then Cancel, still "No unsaved changes"; no ring after a mouse click on Levels (Step 3: no change needed, AccessTab untouched); collapsed rail: Floor board name shows above the grid. Not checked: 390 px |
| 11 Dec | Task 6: committed and pushed on the user's go-ahead ("end this session once this is shipped") |
