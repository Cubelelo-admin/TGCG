# Kit flow v2: desk bag boxes, 3-scan handover, stock-driven refills

Status: agreed with the user 2 Dec 2026; built 2 Dec 2026 (migration 0037, test supabase/tests/0037_kit_flow_v2_test.sql). Walkthrough of the flow:
https://claude.ai/artifact/U8VN1DwZVDonjRHF2pQ6dx (also https://clever-kitten-d493ff.netlify.app/).
Builds on docs/expo-on-demand-design.md and docs/volunteer-assignments-design.md (0030–0035).

## User decisions

1. Pickers pick BIB and T-shirt only. The kit bag ("pack") comes from a box at each desk.
2. Handover is 3 scans at the desk: pigeonhole → bag box (once PER RUNNER, each scan = 1 bag) → runner's QR.
3. Stock counts: one box per T-shirt size (TS-S … TS-XXL, codes already used by pickers) and one bag box
   per desk (BAG-A, BAG-B, BAG-C). Defaults: 40 T-shirts per size box, 30 bags per desk box, refill alert
   below 30%. All three editable by an admin (per event).
4. Refills use cartons with a preset quantity. Admin creates carton batches (kind tshirt+size or bag,
   qty per carton, how many) and prints their labels. Restock scans a carton + the target box: the box
   count goes up by the carton's qty, the carton is marked used. (This is the whiteboard's "box inbound
   size-wise scan".)
5. Pigeonholes: per desk A1–A3 (small) + one large (A4; confirmed 2 Dec), same for B and C. Desks are A, B, C.
6. "BIB collect msg" (whiteboard) = a WhatsApp to each runner after the handover scan (decided 2 Dec): AiSensy
   campaign in AISENSY_KIT_COLLECTED_CAMPAIGN (Raigarh: _RAIGARH), params name, BIB, T-shirt size, time (IST).
   Sent after the response (next/server after); unset env var = skipped; logged in wa_message_log.

## Design (migration 0037, as built)

- `kit_stock_settings(event_id pk, tshirt_cap 40, bag_cap 30, threshold_pct 30)`.
- `kit_stock(event_id, code, kind tshirt|bag, size, station, count)`; seeded per event: TS-<size> for every
  T-shirt size, BAG-<station> for every desk. Start at 0 → alerts fire → restock fills from cartons.
- `kit_cartons(id, event_id, code CT-000123, kind, size, qty, status new|used, used_at, used_by, used_into)`.
- Auto alerts reuse `kit_bin_alerts` (raised_by 'system', task_id null): raise when count < ceil(cap*pct/100),
  resolve when a refill lifts it back over. Picker "bin empty" flags keep working.
- `kit_build_lines`: stop creating 'pack' lines, so no pack task. Order is Ready when no pending lines
  (unchanged rule in kit_put_away / kit_task_scan).
- T-shirt stock: trigger on kit_order_lines — picked_at null→set on a tshirt line: TS-<size> count −1;
  a picked tshirt line set to cancelled (kit_cancel_order): +1. Avoids rewriting kit_task_scan (0035).
- New `kit_handover(p_event, p_order_code, p_bag_code, p_bags int, p_runner_code, p_admin)`: bag code must be
  BAG-<order station>, p_bags = runners needing a bag (child runners "SUPERHERO" get none), runner code must
  be a registration_code (or booking code) in the order. Decrements the bag box (floor 0 + alert), inserts
  pack lines as done, then does what kit_fulfil_order does. Desk "fulfil" action calls it.
- `kit_refill(p_event, p_carton, p_box, p_email)`: carton unused and matching kind/size; count += qty.
- Pigeonholes: add `retired_at` to kit_pigeonholes; function to retire free D1-S1-style holes and seed
  A1–A3 + A4 (large). listStations, desk/floor hole counts and labels skip retired holes. Admins then
  reassign desk volunteers to A/B/C (0033 desk check uses current stations).

## Screens

- Desk (DeskStation.tsx): after the pigeonhole scan the modal walks through "Scan bag box BAG-A (1 of N)"
  then "Scan the runner's QR", with its own ScanInput; Hand over happens on the QR scan (keep the instant
  optimistic update from ff53493). DeskOrder needs runner registration codes and bagsNeeded. HANDOVER_CODE
  regex must accept A1..C4.
- Restock (RestockStation.tsx): stock levels list (red under threshold) + open alerts; scan carton and box
  in either order; BIB-file flags keep the "Refilled" button.
- Floor board: stock panel. Labels page: stock box labels, carton labels, new pigeonholes.
- Kit admin (KitControls / kit page): stock settings, carton batch creation, manual count correction,
  pigeonhole reseed.
- Configuration → Volunteers: drop the Pack chip from picker items.

## Testing

Migration test in supabase/tests/0037_*_test.sql (same pattern as 0033/0035/0036: build test data, check,
raise on purpose so it rolls back, report "TEST REPORT: n failed"). The user applies migrations by hand
in the TGCG Supabase SQL editor.

## Built (2 Dec 2026)

- Desks are set up from Kit → Stock & desks (`kit_setup_desks`): nothing is seeded by the migration. A retired
  pigeonhole that still holds an order keeps it until handover (listStations keeps that desk listed meanwhile).
- Stock counts start when a box is seeded; `kit_stock_adjust` ignores a box that doesn't exist.
- `kit_refill` takes the two codes in either order; a refill (or an admin correction) also resolves a picker's
  "bin empty" flag once the count is back over the level. Settings changes only resolve system alerts.
- Handover answers `{ok, result}` with result wrong-bag / bag-count / wrong-runner / not-ready / no-order / done.
  An order with no lines at all (a child runner alone: no BIB, no T-shirt) skips the QR check, as before 0037.
- Old tests 0030 / 0035 expect a pack task and now fail on those checks by design.
- Known gap (from before 0037): a child runner in an order has no order lines, so they are not checked in at handover.
