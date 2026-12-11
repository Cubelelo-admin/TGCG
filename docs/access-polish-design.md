# Access page polish (Configuration → Access): design

Status: agreed design, 11 Dec 2026. Mockup approved 11 Dec. Plan: `docs/access-polish-plan.md`.
Mockup: the second row of the Access canvas, boards **UsersPolish** and **LevelsPolish**, with a blue note listing every change (https://claude.ai/artifact/HSMWqLjFiZXkDCAJREJKH6). Dock design system, sample emails only.
Before: `docs/access-management-design.md` (the feature, live since 16aac2b).

## 1. Why

On the live page (the user's screenshots, 11 Dec):

1. Both level pickers on Users are the browser's own `<select>`. Open, they draw the Windows list with its blue highlight, unlike every other dropdown in the dashboard (Dock `Select`).
2. Every user row has a pink **Remove** block: loud for a rare action.
3. Rows have different heights (your own row has a pill with "Your own level" under it).
4. "Set up in SQL" is jargon; Last change wraps over three lines.
5. The Levels card on Users repeats the Levels tab in three dense lines per level.
6. On Levels the table stretches to the full width: with three levels each column is about 440 px, and the picker sits at its left edge with empty space beside it.
7. The Admin column says "lock Edit" nine times.
8. The Configuration row's note wraps over five lines.
9. Rename and Delete sit as loose links under each level; Delete in dark red reads as black.
10. In the collapsed sidebar, the page name on hover is hidden behind the Levels grid (the user's third screenshot).

## 2. Scope (the user's answers, 11 Dec)

- **Polish and tidy**: same structure (Users table + Levels card; Levels grid), Dock components only. Nothing the page does or saves changes: same API calls, same rules (nobody changes or removes themselves, the last admin is locked, drafts wait for Save changes, Delete only for a saved level with no users and nothing unsaved).
- **Remove**: a quiet grey text button.
- **Levels card on Users**: kept, made compact.
- No database change, no new API.

## 3. Users

1. **Add user** form on one line: Email (fills the space), **Level** as Dock `Select` (180 px), **Add user** (dark). All 36 px high, labels in the same 12 px medium grey.
2. Table columns: **Email** (30%), **Level** (196 px), **Added** (120 px), **Last change** (the rest), actions (88 px). Every row 56 px high.
3. **Level** cell: Dock `Select`, 168 px, saves at once on a pick (as now). A locked row (your own, or the last admin) shows a lock icon, the level name and "· your own level" or "· the last admin" in grey on one line: no pill, no second line.
4. **Added**: who on the first line, the date in grey under it. "Set up in SQL" becomes **First admin**. Who is the email's name part (before the @); "you" for yourself.
5. **Last change**: what changed on the first line (`Support → Admin`), when and who in grey under it (`11 Dec 12:05 · harsh`); one line each, cut with an ellipsis. No change: a dash.
6. **Remove**: a grey text button (13 px), red text on a pale red fill on hover. Clicking it adds a confirm row under that user, full width, pale red: "Remove name@company.com? Their next click goes to Access denied." with **Cancel** and **Remove access** (red), through `InlineConfirm` (focus lands on Cancel). Locked rows have no Remove.
7. Footer line unchanged ("3 admins. Nobody can change or remove themselves, …").
8. **Levels card** (300 px, right): title **Levels** with an **Edit levels** link (to the Levels view). One block per level: name, a grey count badge, and one line:
   - Admin: "Edits everything, this tab too · contact on · locked"
   - others, from the level's pages: "Edits Support desk · views 7 pages · contact off", "Views 8 pages · edits nothing · contact off", "Edits 7 pages · views Registrations · contact on". Up to 2 pages are named ("Expo and Labels"), more are counted ("7 pages"). A level with no pages: "No access anywhere · contact off".
9. Below 1024 px wide the card drops under the table, as today; the table scrolls sideways inside its box on a phone, as today.

## 4. Levels

1. The grid keeps its rows and columns. Column widths become fixed: **Admin** 120 px, each level **236 px**, the **Page** column takes the rest. The table is at least 260 + 120 + 236 × levels px and scrolls sideways past that (the Page column stays pinned on the left, as now).
2. The No access / View / Edit picker has three equal 68 px segments and sits centred in its cell. Its look is unchanged (Edit dark, View white, No access grey text).
3. **Admin** column: header "lock Admin" and "3 users · fixed"; each row a faint grey "Edit" (no lock). Contact details row: a faint "On".
4. Page notes, shorter, so they fit on one line at 1440 px:
   - Registrations: "Also Deleted registrations and Collections"
   - Corporate: "Also the Handover desk"
   - Expo: "Also the Desk station and Expo TV"
   - Support desk: "Also Special tasks and Remarks"
   - Configuration: "Every tab except Access"
5. Level header, centred: name, users ("No users", "1 user", "New, not saved yet"), then **Rename · Delete** in grey 12 px (underline on hover; Delete red on hover). When Delete isn't possible: "Delete: has users" or "Delete: save first" in grey, with the full reason as a tooltip (`title`). The delete confirm stays `InlineConfirm` (small, red), centred under the name.
6. The header line under the title becomes "Changes wait for Save changes, at the bottom." The note under the card starts "Admin is fixed: Edit on every page and contact details on." (moved from the header).
7. Contact details row: the switch and its words centred in the cell; the words get 150 px so "Off: hidden, no export" sits on one line.
8. **Add level**: "Start from" becomes Dock `Select` (190 px); the buttons read **Cancel**, then **Add** (dark), Dock order.
9. The bar at the bottom is unchanged (sticky and yellow while there are unsaved changes).

## 5. Both views

1. The Users / Levels switch keeps the accent focus ring for the keyboard only (`:focus-visible`, as the whole dashboard does). The ring in the screenshot after a click is Chrome showing focus-visible once a key is pressed while the link has focus (a screenshot shortcut counts). The browser check confirms a mouse click alone shows no ring; if it does, the switch blurs itself after a mouse click.
2. **Sidebar tooltips** (item 10): the sidebar is `position: sticky`, which makes it its own stacking layer, so its tooltips (z-50 inside it) sat under the page's own sticky layers (the grid's pinned column z-10, the save bar z-20). The sidebar gets `z-40`: above every page layer (the top bar is z-30), still under the phone menu overlay (z-50), Modal (z-[200]) and Popover menus (z-[300]). Fixes every page, not only Access. Built already (uncommitted).

## 6. Files

- `src/components/ds/Sidebar.tsx`: `z-40` (done).
- `src/lib/access.ts`: the five page notes (section 4.4); `levelSummary` replaced by `levelLine` (section 3.8; Users is its only caller).
- `src/app/(app)/admin/(protected)/assets/UsersPanel.tsx`: sections 3.1–3.8.
- `src/app/(app)/admin/(protected)/assets/LevelsGrid.tsx`: sections 4.1–4.8.
- `src/app/(app)/admin/(protected)/assets/AccessTab.tsx`: only if 5.1's check needs the blur.

## 7. Not changing

The Access API, the 0058 functions, who can do what, the yellow draft marks, the save bar, the Configuration tabs, the Volunteers tab, every other page.
