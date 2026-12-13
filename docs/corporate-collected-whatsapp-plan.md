# Corporate "collected by HR" WhatsApp (gap 6) Implementation Plan

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax for tracking. Tick each step when it is done and add a Progress row.

**Goal:** When a company's corporate order is fully handed over, every runner of the order with a phone gets the new "collected by HR" WhatsApp (name, BIB, time), once; Corporate → Handovers shows on the completing part how many were sent.

**Design:** `docs/corporate-collected-whatsapp-design.md` (approved 13 Dec 2026). Answers: each runner, not the receiver; the user's new AiSensy template, no fallback to the Expo one; values name, BIB, time.

**Architecture:** no migration. A dependency-free file (`src/lib/corp-collected-shared.ts`) holds the pure parts: who gets the message, the counts, the Handovers words, the IST time; a scratch Node check runs them first. A server module (`src/lib/corp-collected.ts`) reads the order, its runners and the campaign's `wa_message_log` rows, sends 10 at a time and logs each send; it also builds the Handovers line. The kit API's `handover` action calls it with Next's `after` when `kit_corp_handover` answers `fulfilled`. The campaign's env var name comes from the event profile (`aisensyCorpCollectedCampaignEnv`).

**Tech stack:** Next.js 16.3 App Router (route handler, `after` from `next/server`, as the Expo route already uses it), Supabase JS (service client), AiSensy (`sendWhatsAppTemplate`), React 19.2 (one `dt`/`dd` pair in `HandoverPanel`).

**Testing note:** no JS test runner. The pure helpers get a scratch check run with plain `node` (Node 24 strips types) before and after they exist (Task 1). Then per task `npx tsc --noEmit` and `npx eslint --max-warnings=0 <files>`; then `npx next build --webpack`; then read-only browser checks on `http://localhost:3000` (Task 7). A real send is the user's call (Task 9).

**Commit:** one, at Task 8, only after the user's yes and a `git fetch`: the code, `.env.example`, this plan, the design doc, and the uncommitted Task 36 ticks in `docs/v-practice-run-part2-plan.md`.

**Deploy order:** safe either way. Until `AISENSY_CORP_COLLECTED_CAMPAIGN` is set in Vercel (and a deploy has run after it), a completed handover sends nothing and logs a warning; the Handovers line says "not set up". A Vercel env var reaches the app only with a new deploy.

Short paths: `corporate/…` = `src/app/(app)/admin/(protected)/corporate/…`.

---

## Ground rules

- Never edit migrations 0001–0061 or their tests. No Supabase MCP writes.
- No real WhatsApp is sent during the build: browser checks don't hand anything over. A real send only on the user's yes (Task 9).
- Runner names and phones never reach the browser: the Handovers line is counts only.
- Files stay LF (check with Python). Codes are never monospace. The user's email goes into no file or commit.
- Dev server: `http://localhost:3000`, never `127.0.0.1`. It uses the production database, so browser checks are read only.
- Other people push to `main`: `git fetch` before the push.

## Choices this plan makes

| | Choice | Why |
|---|---|---|
| A | **Own module `src/lib/corp-collected.ts`**, not inside `notify.ts` (design 3 named `notify.ts`). | `notify.ts` is ~550 lines; the sender and the Handovers line share the runner and log reads. |
| B | **Pure parts in `src/lib/corp-collected-shared.ts`** with no import. | A scratch `node` check can run them; the repo has no JS test runner. |
| C | **"Never twice"** reads every `wa_message_log` row of the campaign (`template_name` = the campaign) and skips runners with a `sent` row. If that read fails, **nothing is sent** (fail closed). | A failed read must not resend to a whole company. |
| D | **The time** is the order's `fulfilled_at` in IST ("17 Dec, 6:20 pm", the Expo's format); `now` only if it is missing. | The same moment the runners were marked collected. |
| E | **`withOrder` gains an optional `then(data)`** called after a successful RPC; `handover` passes one that schedules `after(() => notifyCorpCollected(orderId))` when `data.ok && data.fulfilled`. | The desk's answer is unchanged; the send runs after it. |
| F | **The Handovers line** is a `dt` "WhatsApp to runners" with the value "312 sent · 3 failed · 5 no phone", "none sent" (plus " · N no phone" when some have none), or "not set up (AISENSY_CORP_COLLECTED_CAMPAIGN)". Only on a part labelled `· last`. | Design 4, in the panel's existing `dl`. |
| G | **A runner counts as failed** only if no send to them succeeded. | A retry that worked isn't a failure. |

## File map

- Create `src/lib/corp-collected-shared.ts`: `CorpRunner`, `CorpLog`, `pickRecipients`, `whatsAppCounts`, `whatsAppText`, `istTime`.
- Create `src/lib/corp-collected.ts`: `notifyCorpCollected(orderId)`, `corpWhatsAppText(orderId)`.
- Modify `src/lib/event-profiles.ts`: `aisensyCorpCollectedCampaignEnv` on the type and both profiles.
- Modify `.env.example`: the new name.
- Modify `src/app/api/admin/kit/route.ts`: `after` import, `withOrder`'s `then`, the `handover` case.
- Modify `src/lib/corporate-page.ts`: `HandoverDetail.whatsapp`, loaded in `loadHandoverDetail`.
- Modify `corporate/HandoverPanel.tsx`: the `dt`/`dd` pair.

---

### Task 1: The pure parts, check first

**Files:**
- Create: `C:/Users/USER/AppData/Local/Temp/claude/s/030599520964/scratchpad/check-corp-collected.mts` (scratch, not committed)
- Create: `src/lib/corp-collected-shared.ts`

- [x] **Step 1: The check**

```ts
import assert from "node:assert/strict";
const { istTime, pickRecipients, whatsAppCounts, whatsAppText } = await import("file:///e:/GitHub/Cloned%20Repo/TGCG/src/lib/corp-collected-shared.ts");

const R = (id: string, phone: string | null) => ({ id, name: `Runner ${id}`, phone, countryCode: "+91", bib: "101" });
const runners = [R("a", "9000000001"), R("b", null), R("c", "9000000003"), R("d", "9000000004")];
const logs = [
  { registrationId: "a", status: "sent" },
  { registrationId: "c", status: "failed" },
  { registrationId: "d", status: "failed" },
  { registrationId: "d", status: "sent" },
  { registrationId: "x", status: "sent" },
];

// Who gets it: a phone and no "sent" row (b has no phone; a and d were sent; c only failed).
assert.deepEqual(pickRecipients(runners, logs).map((r) => r.id), ["c"]);
// Counts over the order's runners only (x is another order's); d's later success clears its failure.
assert.deepEqual(whatsAppCounts(runners, logs), { sent: 2, failed: 1, noPhone: 1 });
assert.equal(whatsAppText("ENV", false, { sent: 0, failed: 0, noPhone: 0 }), "not set up (ENV)");
assert.equal(whatsAppText("ENV", true, { sent: 0, failed: 0, noPhone: 0 }), "none sent");
assert.equal(whatsAppText("ENV", true, { sent: 0, failed: 0, noPhone: 2 }), "none sent · 2 no phone");
assert.equal(whatsAppText("ENV", true, { sent: 312, failed: 3, noPhone: 5 }), "312 sent · 3 failed · 5 no phone");
assert.equal(istTime("2026-12-17T12:50:00Z"), "17 Dec, 6:20 pm");
console.log("corp-collected-shared: ok");
```

- [x] **Step 2: Run it** — `node "C:/Users/USER/AppData/Local/Temp/claude/s/030599520964/scratchpad/check-corp-collected.mts"` → fails: module not found.

- [x] **Step 3: `src/lib/corp-collected-shared.ts`**

```ts
/*
 * Gap 6 (docs/corporate-collected-whatsapp-design.md): the pure parts of the "collected by HR" WhatsApp. No import,
 * so a scratch check runs them with plain node; client-safe too.
 */

/** A runner of a corporate order, as the sender and the Handovers line need them. */
export interface CorpRunner {
  id: string;
  name: string;
  phone: string | null;
  countryCode: string;
  bib: string | null;
}

/** One wa_message_log row of the campaign. */
export interface CorpLog {
  registrationId: string;
  status: string;
}

/** Who gets the message now: a phone, and no "sent" row of this campaign yet (design 2: never twice). */
export function pickRecipients(runners: CorpRunner[], logs: CorpLog[]): CorpRunner[] {
  const sent = new Set(logs.filter((l) => l.status === "sent").map((l) => l.registrationId));
  return runners.filter((r) => !!r.phone && !sent.has(r.id));
}

/** The Handovers counts over the order's runners (choice G: failed only if no send to them succeeded). */
export function whatsAppCounts(runners: CorpRunner[], logs: CorpLog[]): { sent: number; failed: number; noPhone: number } {
  const ids = new Set(runners.map((r) => r.id));
  const sent = new Set<string>();
  const failed = new Set<string>();
  for (const l of logs) {
    if (!ids.has(l.registrationId)) continue;
    if (l.status === "sent") sent.add(l.registrationId);
    else if (l.status === "failed") failed.add(l.registrationId);
  }
  for (const id of sent) failed.delete(id);
  return { sent: sent.size, failed: failed.size, noPhone: runners.filter((r) => !r.phone).length };
}

/** The value of "WhatsApp to runners" on the completing part (design 4, choice F). */
export function whatsAppText(envName: string, campaignSet: boolean, c: { sent: number; failed: number; noPhone: number }): string {
  if (!campaignSet) return `not set up (${envName})`;
  if (c.sent === 0 && c.failed === 0) return `none sent${c.noPhone > 0 ? ` · ${c.noPhone} no phone` : ""}`;
  return `${c.sent} sent · ${c.failed} failed · ${c.noPhone} no phone`;
}

/** "17 Dec, 6:20 pm" in IST: the Expo's "kit collected" format (choice D). */
export function istTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
```

- [x] **Step 4: Run it again** → `corp-collected-shared: ok`. (If only `istTime` differs, e.g. "17 Dec, 6:20 PM", keep the function as is: it is the Expo's exact format; fix the expected string and note it in Progress.)

- [x] **Step 5: Check** — `npx eslint --max-warnings=0 src/lib/corp-collected-shared.ts` → silent.

---

### Task 2: The campaign's env var

**Files:**
- Modify: `src/lib/event-profiles.ts`
- Modify: `.env.example`

- [x] **Step 1: The type** — after the `aisensyKitCollectedCampaignEnv: string;` line (and its comment):

```ts
  /** Corporate order fully handed over (gap 6): "collected by HR", to each runner of the order. */
  aisensyCorpCollectedCampaignEnv: string;
```

- [x] **Step 2: The profiles** — after `aisensyKitCollectedCampaignEnv: "AISENSY_KIT_COLLECTED_CAMPAIGN",` add `aisensyCorpCollectedCampaignEnv: "AISENSY_CORP_COLLECTED_CAMPAIGN",`; after `aisensyKitCollectedCampaignEnv: "AISENSY_KIT_COLLECTED_CAMPAIGN_RAIGARH",` add `aisensyCorpCollectedCampaignEnv: "AISENSY_CORP_COLLECTED_CAMPAIGN_RAIGARH",`.

- [x] **Step 3: `.env.example`** — after `AISENSY_REGISTRATION_CAMPAIGN=`:

```
# "Collected by HR" WhatsApp to each runner when their company's order is fully
# handed over (values: name, BIB, time). Unset = not sent. Raigarh: _RAIGARH.
AISENSY_CORP_COLLECTED_CAMPAIGN=
```

- [x] **Step 4: Check** — `npx tsc --noEmit` → clean (both profiles have the field); eslint on `event-profiles.ts` → silent.

---

### Task 3: The sender and the Handovers count

**Files:**
- Create: `src/lib/corp-collected.ts`

- [x] **Step 1: The module**

```ts
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { sendWhatsAppTemplate } from "@/lib/aisensy";
import { getEventProfile } from "@/lib/event-profiles";
import { allRows } from "@/lib/inventory";
import { istTime, pickRecipients, whatsAppCounts, whatsAppText, type CorpLog, type CorpRunner } from "@/lib/corp-collected-shared";

/*
 * Gap 6 (docs/corporate-collected-whatsapp-design.md): when a corporate order is fully handed over, each of its
 * runners with a phone gets the "collected by HR" WhatsApp once. The kit API calls notifyCorpCollected after its
 * answer; Corporate → Handovers shows corpWhatsAppText on the part that completed the order.
 */

/** At most this many WhatsApps in flight at once (design 3). */
const AT_ONCE = 10;

type OrderInfo = { fulfilledAt: string | null; envName: string; campaign: string | null };

/** The order's completion time and its event's campaign (env var name, and its value when set). */
async function loadOrderInfo(orderId: string): Promise<OrderInfo | null> {
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("kit_orders").select("event_id, fulfilled_at").eq("id", orderId).maybeSingle();
  const order = o as { event_id: string; fulfilled_at: string | null } | null;
  if (!order) return null;
  const { data: ev } = await supabase.from("events").select("slug").eq("id", order.event_id).maybeSingle();
  const envName = getEventProfile((ev as { slug: string } | null)?.slug).aisensyCorpCollectedCampaignEnv;
  return { fulfilledAt: order.fulfilled_at, envName, campaign: process.env[envName] || null };
}

type RunnerRow = {
  registration_id: string;
  registrations: { full_name: string; phone: string | null; phone_country_code: string; bib_number: string | null } | null;
};

/** The order's runners (kit_order_runners, 0047). A failed read is an empty list: nothing is sent. */
async function loadRunners(orderId: string): Promise<CorpRunner[]> {
  const supabase = createServiceClient();
  const rows = await allRows<RunnerRow>("corp collected runners", (from, to) =>
    supabase
      .from("kit_order_runners")
      .select("registration_id, registrations(full_name, phone, phone_country_code, bib_number)")
      .eq("order_id", orderId)
      .order("registration_id")
      .range(from, to)
  );
  return rows.map((r) => ({
    id: r.registration_id,
    name: r.registrations?.full_name ?? "",
    phone: r.registrations?.phone || null,
    countryCode: r.registrations?.phone_country_code ?? "+91",
    bib: r.registrations?.bib_number ?? null,
  }));
}

/** Every wa_message_log row of the campaign; null when the read fails (choice C: then nothing is sent). */
async function loadLogs(campaign: string): Promise<CorpLog[] | null> {
  const supabase = createServiceClient();
  const out: CorpLog[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("wa_message_log")
      .select("registration_id, status")
      .eq("template_name", campaign)
      .order("id")
      .range(from, from + 999);
    if (error) {
      console.error("corp collected: wa_message_log read failed", error);
      return null;
    }
    const got = (data ?? []) as { registration_id: string | null; status: string }[];
    for (const r of got) if (r.registration_id) out.push({ registrationId: r.registration_id, status: r.status });
    if (got.length < 1000) return out;
  }
}

/**
 * Sends the "collected by HR" WhatsApp to each runner of a fully handed over order who has a phone and hasn't had it
 * (values: name, BIB, time). Unset campaign env var = skipped. Never throws: the handover is done either way.
 */
export async function notifyCorpCollected(orderId: string): Promise<void> {
  try {
    const order = await loadOrderInfo(orderId);
    if (!order) return;
    const campaign = order.campaign;
    if (!campaign) {
      console.warn(`${order.envName} not set — skipping corporate collected WhatsApp`);
      return;
    }
    const [runners, logs] = await Promise.all([loadRunners(orderId), loadLogs(campaign)]);
    if (!logs) return;
    const to = pickRecipients(runners, logs);
    const at = istTime(order.fulfilledAt ?? new Date().toISOString());
    const supabase = createServiceClient();
    for (let i = 0; i < to.length; i += AT_ONCE) {
      await Promise.all(
        to.slice(i, i + AT_ONCE).map(async (r) => {
          try {
            const result = await sendWhatsAppTemplate({
              campaignName: campaign,
              destinationPhoneE164: `${r.countryCode}${r.phone}`,
              userName: r.name,
              templateParams: [r.name, r.bib ?? "—", at],
            });
            await supabase.from("wa_message_log").insert({
              registration_id: r.id,
              channel: "whatsapp",
              template_name: campaign,
              status: "sent",
              provider_message_id: (result.submitted_message_id as string) ?? null,
            });
          } catch (err) {
            console.error("AiSensy corporate collected send failed", err);
            await supabase.from("wa_message_log").insert({
              registration_id: r.id,
              channel: "whatsapp",
              template_name: campaign,
              status: "failed",
              error: err instanceof Error ? err.message : String(err),
            });
          }
        })
      );
    }
  } catch (err) {
    console.error("notifyCorpCollected failed", err);
  }
}

/** Design 4: "312 sent · 3 failed · 5 no phone", "none sent" or "not set up (…)"; null for an unknown order. */
export async function corpWhatsAppText(orderId: string): Promise<string | null> {
  const order = await loadOrderInfo(orderId);
  if (!order) return null;
  if (!order.campaign) return whatsAppText(order.envName, false, { sent: 0, failed: 0, noPhone: 0 });
  const [runners, logs] = await Promise.all([loadRunners(orderId), loadLogs(order.campaign)]);
  return whatsAppText(order.envName, true, whatsAppCounts(runners, logs ?? []));
}
```

- [x] **Step 2: Check** — `npx tsc --noEmit`; eslint on the file → silent. (If tsc says `submitted_message_id` isn't on the result type, copy `notifyKitCollected`'s exact cast.)

---

### Task 4: The handover action sends after its answer

**Files:**
- Modify: `src/app/api/admin/kit/route.ts`

- [x] **Step 1: Imports** — `import { NextResponse } from "next/server";` → `import { NextResponse, after } from "next/server";`; add `import { notifyCorpCollected } from "@/lib/corp-collected";` after the `@/lib/kit-handover-codes` import.

- [x] **Step 2: `withOrder`** becomes:

```ts
  async function withOrder(event: string, order: string, fn: string, args: Record<string, unknown>, then?: (data: RpcResult) => void) {
    const { data, error } = await supabase.rpc(fn, args);
    if (error) {
      console.error(`${fn} failed`, error);
      return NextResponse.json({ ok: false, message: "Server error: try again" }, { status: 500 });
    }
    then?.(data as RpcResult);
    return NextResponse.json({ ...(data as RpcResult), order: await loadHandoverOrder(event, order) });
  }
```

- [x] **Step 3: The `handover` case** — its `return withOrder(…, "kit_corp_handover", { … })` gains a fifth argument after the args object:

```ts
        (data) => {
          // Gap 6: the order is complete, so its runners get "collected by HR", after this answer (the desk never waits).
          if (data.ok && data.fulfilled === true) after(() => notifyCorpCollected(body.orderId));
        }
```

- [x] **Step 4: Check** — tsc; eslint on the route → silent.

---

### Task 5: The line on Corporate → Handovers

**Files:**
- Modify: `src/lib/corporate-page.ts`
- Modify: `corporate/HandoverPanel.tsx`

- [x] **Step 1: The type** — in `HandoverDetail`, after `after: string;`:

```ts
  /** Gap 6: "WhatsApp to runners" on the part that completed the order; null on other parts. */
  whatsapp: string | null;
```

- [x] **Step 2: The import** — add `import { corpWhatsAppText } from "@/lib/corp-collected";` after the `@/lib/corporate-handover` import.

- [x] **Step 3: `loadHandoverDetail`** — `const [boxes, zones, code, runners, shorts] = await Promise.all([` becomes `const [boxes, zones, code, runners, shorts, whatsapp] = await Promise.all([`; its five entries stay as they are, and after the fifth (`loadCorpShorts([p.order_id]),`) comes:

```ts
    row.part.endsWith("last") ? corpWhatsAppText(p.order_id) : Promise.resolve(null),
```

The returned object gains `whatsapp,` after `after,`.

- [x] **Step 4: `HandoverPanel.tsx`** — after the "Order after" `dd`:

```tsx
          {h.whatsapp && (
            <>
              <dt className="text-ink-tertiary">WhatsApp to runners</dt>
              <dd className="text-ink">{h.whatsapp}</dd>
            </>
          )}
```

- [x] **Step 5: Check** — tsc; eslint on both → silent.

---

### Task 6: Whole checks

- [x] **Step 1:** `npx tsc --noEmit` → clean.
- [x] **Step 2:** `npx eslint --max-warnings=0` on every changed and new file → silent.
- [x] **Step 3:** line endings: every changed file has no CR (Python check → `[]`).
- [x] **Step 4:** `npx next build --webpack > scratchpad/build-gap6.log` → exit 0.
- [x] **Step 5:** the scratch check from Task 1 → `ok` again.
- [x] **Step 6:** sweep: `grep -rn "corp-collected\"" src` → only `route.ts` and `corporate-page.ts` import the server module; nothing under `src/app/(app)` imports it from a client file.

---

### Task 7: Browser checks (Claude, read only, admin)

No handover, no Save, no send.

1. `localhost:3000/admin/corporate?tab=handovers` loads as before (counts, filters, search); a part opens with its photo, Receiver, Check, Handed by, Order after, and the boxes.
2. A part labelled `· last`, if production has one: "WhatsApp to runners: not set up (AISENSY_CORP_COLLECTED_CAMPAIGN)" while the env var is unset locally. If production has no fulfilled corporate order, note "not seen on data".
3. A part not labelled `· last`: no WhatsApp line.
4. 390 px: the panel doesn't scroll sideways. No console errors.

---

### Task 8: Commit and push (after the user's yes)

- [x] **Step 1:** `git fetch`; if `main` moved, `git pull --rebase` and re-run Task 6 Steps 1 and 4.
- [x] **Step 2:**

```bash
git add src/lib/corp-collected-shared.ts src/lib/corp-collected.ts src/lib/event-profiles.ts \
  src/app/api/admin/kit/route.ts src/lib/corporate-page.ts "src/app/(app)/admin/(protected)/corporate/HandoverPanel.tsx" \
  docs/corporate-collected-whatsapp-design.md docs/corporate-collected-whatsapp-plan.md docs/v-practice-run-part2-plan.md
git commit -m "Corporate gap 6: when a company's order is fully handed over, each runner with a phone gets the 'collected by HR' WhatsApp once (AISENSY_CORP_COLLECTED_CAMPAIGN: name, BIB, time; unset = not sent), sent after the desk's answer; Corporate → Handovers shows the counts on the completing part

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push
```

- [x] **Step 3:** Vercel deploy READY; live admin check of Corporate → Handovers (read only).

---

### Task 9: The user

- [ ] **Step 1:** the template approved in AiSensy (values `{{1}}` name, `{{2}}` BIB, `{{3}}` time), its campaign made.
- [ ] **Step 2:** `AISENSY_CORP_COLLECTED_CAMPAIGN` = the campaign name in Vercel (Production, Preview, Development), then a redeploy (an env var reaches the app only with a new deploy).
- [ ] **Step 3 (optional, on the user's yes):** a real send: the test POC made corporate with one runner whose phone is the user's, its order created, packed and handed over on production; the WhatsApp arrives; Handovers shows "1 sent · 0 failed · 0 no phone" on the last part; then the cleanup SQL, as after 0042.

---

## Spec coverage

| Design | Task |
|---|---|
| 2 When (completing handover only) | 4 (`fulfilled === true`) |
| 2 Who (phone; children skipped) | 1 (`pickRecipients`), 3 |
| 2 Never twice | 1, 3 (`loadLogs`, choice C) |
| 2 What (env var, values, unset = skipped) | 2, 3 |
| 2 Never in the way (`after`, never throws) | 3, 4 |
| 3 No migration; event profile; `.env.example` | 2 |
| 3 10 at a time; logged sent / failed | 3 |
| 4 Handovers line, three wordings, counts only | 1 (`whatsAppText`), 5 |
| 5 Testing | 1, 6, 7, 9 |

## Progress

| Date | Note |
|---|---|
| 13 Dec | Plan written from the approved design. |
| 13 Dec | Built on the user's yes. Task 1: the scratch check failed first (module not found), then passed (`istTime` gives "17 Dec, 6:20 pm" as expected). Tasks 2–5 as written; `event-profiles.ts`, `corporate-page.ts` and `HandoverPanel.tsx` were CRLF in the working tree: written back LF (git sees only the real lines). `.env.example` is git-ignored (`.env*`): its new line stays local, and Task 8 commits without it. Task 6: tsc clean, eslint clean on the 6 files, line endings `[]`, `next build --webpack` exit 0, scratch check ok again; only `route.ts` and `corporate-page.ts` import `@/lib/corp-collected` (both server). |
| 13 Dec | Task 7 (Claude in Chrome, admin, `localhost:3000`, read only): Corporate → Handovers loads as before ("Nothing handed over yet.", 0 parts, filters 0/0/0); production has no corporate order or handover yet, so the part panel and its WhatsApp line are **not seen on data**; Overview, Companies and Orders load; 390 px no sideways scroll; no console errors. |
| 13 Dec | Task 8: the user said yes; `git fetch`: main had not moved; committed and pushed 4c3e31b (with the practice-run plan's Task 36 ticks). The Vercel production deploy is READY. Live, as an admin (read only): Corporate → Handovers loads (0 parts, "Nothing handed over yet."); no console errors. Left: Task 9 (the user: template, env var in Vercel, redeploy; optional real send). |
