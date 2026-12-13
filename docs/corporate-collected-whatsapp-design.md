# Corporate "collected by HR" WhatsApp (gap 6): design

Status: agreed design, 13 Dec 2026. Brainstorm answers 1–3 and the design approved by the user on 13 Dec. Not built yet. Plan: `docs/corporate-collected-whatsapp-plan.md` (next).
Builds on: `docs/corporate-page-design.md` (Corporate → Handovers, live since f4009db), migration 0048 (`kit_corp_handover`) and the Expo's "kit collected" WhatsApp (`notifyKitCollected`, kit flow v2).

## 1. Why

Gap 6 of the corporate walkthrough was "WhatsApp to the rep or the runners, and a list of past handovers". The list exists: Corporate → Handovers shows every part, newest first, with the receiver, the check, who handed it over and the photo. The WhatsApp does not: a runner who collects at the Expo gets "kit collected", but when a company's boxes go to its rep the runners are marked collected and hear nothing. They don't know their kit is with HR.

## 2. Behaviour

Brainstorm answers (13 Dec): (1) **each runner** gets it, not the receiver; (2) the user writes a **new AiSensy template**, "the kit has been collected by HR, reach out to HR for your kit", not the Expo one; (3) its values are **name, BIB, time**.

- **When:** the handover that completes the company's order. That is the moment `kit_corp_handover` (0048) marks the order fulfilled and the runners collected (its answer has `fulfilled: true`). An earlier part sends nothing: a runner's kit may still be in a box that hasn't gone out.
- **Who:** every runner of the order (`kit_order_runners`) with a phone. A child runner has no phone and is skipped, as at the Expo.
- **Never twice:** a runner who already has a `sent` row in `wa_message_log` for this template is skipped. That covers an order that reopens after a short is topped up and is completed again.
- **What:** the campaign named in a new env var, **`AISENSY_CORP_COLLECTED_CAMPAIGN`** (Raigarh: `AISENSY_CORP_COLLECTED_CAMPAIGN_RAIGARH`). Its values, in order:
  1. `{{1}}` the runner's full name;
  2. `{{2}}` the BIB number (`—` when there is none);
  3. `{{3}}` when the order was handed over, IST, e.g. "17 Dec, 6:20 pm".
- **Unset env var:** nothing is sent and the server logs a warning. There is no fallback to the Expo template: its words fit a runner who collected in person.
- **Never in the way:** the messages go after the desk's answer (Next's `after`, as the Expo does), so the volunteer never waits, and a failed message never undoes the handover.

## 3. How

- **No migration.** Every fact needed is already stored: `kit_order_runners`, `registrations` (name, phone, BIB), `wa_message_log`.
- **`src/lib/event-profiles.ts`:** a new field, `aisensyCorpCollectedCampaignEnv`, `AISENSY_CORP_COLLECTED_CAMPAIGN` on TGCG 2026 and `AISENSY_CORP_COLLECTED_CAMPAIGN_RAIGARH` on Raigarh 2027.
- **`src/lib/notify.ts`: `notifyCorpCollected(orderId)`**, beside `notifyKitCollected`:
  - loads the order's runners with their name, phone, country code, BIB and event;
  - resolves the campaign from the event's profile; unset → `console.warn` and return;
  - drops runners with no phone and runners already sent this campaign (`wa_message_log`: `registration_id`, `template_name` = the campaign, `status` = `sent`);
  - sends at most 10 at a time, so a company of 300 takes seconds;
  - logs each send in `wa_message_log` (`channel` `whatsapp`, `template_name` the campaign, `sent` with the provider id, or `failed` with the error);
  - never throws.
- **`src/app/api/admin/kit/route.ts`, `handover`:** when `kit_corp_handover` answers `ok` and `fulfilled`, `after(() => notifyCorpCollected(orderId))`. The answer to the desk is unchanged.
- **`.env.example`:** the two new names, empty.

## 4. Screens

**Corporate → Handovers, the open part** (the panel on the right). On the part that completed the order (`Part N · last`), one more line under "Handed over: N runners marked collected":

- "WhatsApp to runners: 312 sent · 3 failed · 5 no phone" (counts from `wa_message_log` for the order's runners and the current campaign; a runner counts as failed only if no send to them succeeded);
- "WhatsApp to runners: none sent" when the campaign is set and nothing is logged yet (the sends are still going, a moment after the handover);
- "WhatsApp to runners: not set up (AISENSY_CORP_COLLECTED_CAMPAIGN)" when the env var is unset on the server.

Other parts, the handover desk's done banner and the Expo are unchanged. No runner names or phones are shown: counts only.

## 5. Testing

- tsc, eslint, `next build --webpack`.
- Browser checks (Claude, read only, admin, `localhost:3000`): Corporate → Handovers opens as before; a last part, if production has one, shows the WhatsApp line (production has no fulfilled corporate order yet, so likely "not seen on data").
- **A real send only on the user's yes**, after the template is approved and the env var is set in Vercel: the test POC (as for 0042) made corporate, its order handed over on production, the WhatsApp arriving on the test runner's phone, the Handovers line counting it; then the cleanup, as before.

## 6. Left out

- **A receipt to the receiver** (each part's boxes, order code, time): not asked for; needs its own template.
- **A queue table with a scheduled sender:** sturdier for very large companies, but a migration and a cron for one day's burst; the send after the answer is what the Expo already relies on.
- **A resend button** for failed messages: the counts show failures; a resend can follow if the day needs it.
