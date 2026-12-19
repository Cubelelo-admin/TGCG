# Desk: one order for several bookings: design

Status: agreed design, 19 Dec 2026. The user asked on 19 Dec to "group and create multiple orders of distinct groups" at the Expo desk. The same day they answered the questions below, approved the design and approved the mockup (https://claude.ai/artifact/7LWS1muk8BNb4xYjzdGSzz). Not built yet. Plan: `docs/desk-multi-booking-order-plan.md`. Checked again on 19 Dec against `main` at `b518a7c`, after the desk changes of 18 Dec: one kit QR (0079), BIB holds (0080), no kit scan at handover (0081) and BIB not found (0082). The mockup's handover screen still shows the old kit stack step; section 5 has the current steps.

## 1. Why

One person often collects kits for friends or family who booked separately. Today the desk can't put them in one order:

- The desk scans one pass. The New order card shows that runner and the others **in the same booking** only.
- Scanning a second pass from another booking **replaces** the card. The desk has to create one order per booking, each in its own pigeonhole, and the visitor waits at several pigeonholes.

## 2. The user's answers (19 Dec)

| Question | Answer |
|---|---|
| What should the desk do? | One person brings passes from several bookings. The desk scans them all and the runners are grouped by booking. |
| A second scan while the card is open | Adds that booking below the first, as its own section. |
| Pigeonholes | All in **one** pigeonhole: "the same will be collected by a single person". |
| Separate orders per booking? | No: **one order** (one O-code, one pigeonhole, one handover), runners listed by booking. |
| More than 10 runners | Keep 10 per order. The rest stay on the card for a second order. |

## 3. The New order card

The card holds a list of **sections**, one per booking, in the order they were scanned.

**The first scan** works as today: the scanned runner is ticked; the others in the booking are listed unticked.

**Another pass while the card is open:**

- **A runner already on the card** (in any section): ticked, if they can be collected and the order isn't full. A short note says "Already on the card".
- **A new booking:** added under the others as a new section. The scanned runner is ticked; the rest of that booking is listed unticked.
- **A runner with no booking:** a one-person section.
- **A runner who can't be collected** (already collected, in another order, corporate, an open desk remark): shown with the same warning pill and banner as today, never ticked.
- **A runner whose BIB is on hold** (0080, e.g. the 3-series not at the expo yet): the lookup doesn't show the hold, as today. Create is refused with the hold's reason, and the card stays so the desk can untick that runner.
- **A pass or BIB not found:** the banner says so, as today, and the card **stays** as it is (today it closes).
- **A pigeonhole label or order code:** opens the handover pop-up, as today. The card stays.

**Each section** shows:

- its heading: "Booking TGCG-G-0012", or "No booking · TGCG-0457" for a runner with no booking;
- a line saying how many are ticked, e.g. "2 of 3 ticked";
- **Select all**, when more than one runner in it can be collected. It ticks them up to the 10 limit.
- a **remove (×)** button, which takes the section and its ticks off the card. Removing the last section closes the card.

**Clear** still empties the whole card.

**The 10-runner limit counts across all sections.** At 10, the unticked boxes are disabled and the card says "At most 10 runners per order. The rest stay here for a second order."

**Under the sections:** "5 of 10 ticked · one pigeonhole for all of them", and the main button: **Create order for 5 runners · 3 bookings**. With one booking it reads as today: "Create order for 5 runners".

**The scan field** under the card says "Scan another pass to add its booking".

## 4. Creating

- The desk sends the same `create-order` request with every ticked runner. That makes **one order**, one O-code and one pigeonhole, as today.
- On success the banner says "Order O-0142 → pigeonhole A-7", as today, with "· 3 bookings" when there was more than one.
- **When the order took 10 runners and runners who can still be collected are left on the card,** the card stays:
  - the runners just ordered leave the card, and sections with nobody left who can be collected go;
  - the runners the desk **scanned** (not just listed with their booking) are ticked again, up to 10; the rest of each booking stays unticked;
  - the label reads "NEW ORDER · SAME VISIT", the title says how many are left, and a line says "O-0142 took 10 runners. These stay on the card for the next order.";
  - the button reads "Create 2nd order for 3 runners" (3rd, 4th…).
- Otherwise the card closes, as today.
- A refusal (no free pigeonhole, a runner taken by another desk meanwhile) leaves the card as it was, with the warning banner, as today.

## 5. Handover

- When an order's runners come from **more than one booking**, the handover pop-up lists them under a small heading per booking: "BOOKING TGCG-G-0012 · 2", "NO BOOKING · 1". One booking: no headings, as today.
- The subtitle says "5 runners from 3 bookings" when there is more than one.
- The steps don't change (since 0081): scan the pigeonhole, give the kits by hand (no kit scan), then scan the QR of **any** runner or booking in the order (this already works for mixed orders).
- A BIB not found (0082) holds the order as today: the pop-up names the missing BIB, with Pick again and Cancel.

## 6. Not changing

- **No database or API change.** `kit_create_order` (0055) and `kit_desk_order` (0057) already accept runners from any bookings, up to 10. `create-order` already takes up to 10 ids.
- Pickers (no names), the floor board, the TV board, the Expo page's Orders tab, the order log line.
- Being picked, BIB not found and Pick again (0082), and the kit count given by hand at handover (0081).
- The desk's lookup (`desk-lookup`): one pass, its runner and booking, as today.
- The practice run: its desk script passes its one pretend runner to the new card. No new practice step.
- Volunteers on `/v` and admins on `/admin/kit/desk` get the same card.

## 7. Checks

- `npx tsc --noEmit`, `npx eslint`, `npx next build --webpack`.
- A small Node script checks the card's rules (adding, ticking, removing, the 10 limit, what stays after a full order), run with Node's own TypeScript support. It is not kept in the repo.
- Browser checks on `http://localhost:3000` at 390 px and laptop width. The desk lookups are real reads. `create-order` is answered by a mocked route, so no real order is made. The handover pop-up is checked with a mocked `order-preview` answer holding two bookings.
- The user tries it at the desk.
