# Volunteer screens, the Now card: design

Status: agreed design, 14 Dec 2026. The user asked on 13 Dec to "improve the UI for volunteers - actionables should be clearly visible". On 14 Dec they chose the "Now card on top" approach for all four roles, approved Part 1 (the shared rules) and Part 2 (each screen), and approved the mockup (https://claude.ai/artifact/8rM7soR4BVuZ26iFNvmmCi). Not built yet. Plan: `docs/volunteer-now-card-plan.md`.

## 1. Why

At phone width (390 px) the next thing a volunteer must do is often not the first or the biggest thing on the screen:

- **Every screen:** "Special tasks (0)" sits at the top, even when empty (admins previewing see it; volunteers don't).
- **Picker:**
  - When paused, Start is a small pale-green button at the side.
  - A ringing task's card is third, under the status card.
  - During a task, the camera (55 % of the screen) comes before "Take 2 × size M from bin TS-M".
- **Handover:** an open order starts with a wide "What to count" table that scrolls sideways. "Scan every box out" and Sign off are below the fold.
- **Restock:**
  - The alert saying which box to fetch comes after the scan field.
  - "How many" and Refill are small.
- **Inbound Create:** the item and size pickers scroll sideways ("Bag, Bo…" is cut off), and Make is below the fold.
- **Everywhere:** much of the help text is 12 px, and many buttons are 28–36 px tall.

## 2. The shared rules (all roles)

**The Now card** is the first thing under the header. It holds the one next step:

- a label line, 14 px uppercase (NOW, NEW TASK, REFILL, READY TO HAND OVER…);
- the step itself in large type (28–40 px);
- that step's control: the scan field (with its camera button) or one full-width button, 56 px tall (Start, Accept, Create order, Refill, Make, Sign off).

Its colour says the state:

| Tone | When | Look |
|---|---|---|
| Waiting for you | the default | white, 2 px dark border |
| Ringing | a task offer, a low bin, a special task | orange tint, orange border |
| Urgent | a bin waiting over the urgent time, or at 0 | red tint, red border |
| Done / ready | a kit ready at the desk, a handover ready to sign | green tint, green border |

**Below the Now card**, quieter, in this order: status (You're active, This desk…), then lists (Being picked, Stock, Recently…), then settings.

**Only these may sit above it:** the battery warning, the practice offer and a one-off result banner. They are rare, and each is a warning about the phone or the practice itself.

**Special tasks** (super users and admins):

- At 0 the card is not shown in the volunteer app, for admins too. The Support desk keeps its "No special tasks" list.
- When one waits it is the Now card, orange, with its chime, above the role's screen.
- Exception: on the picker screen, a task offer or a task underway comes first and special tasks go under it, because an offer moves to someone else if it isn't answered.

**Long screens** (an open handover order, Inbound Create on a phone) keep their main button stuck to the bottom of the screen.

**Sizes:**
- help text at least 14 px (was 12);
- tappable buttons at least 44 px tall;
- the main button 56 px tall;
- scan fields 56 px tall inside a Now card.

**No sideways scrolling:** choice pickers wrap onto more lines, and tables become one line per row.

**Not changing:**
- no data, API or migration changes;
- every station keeps its loading, polling, sounds, scans, confirmations and practice behaviour;
- the practice runs draw the same views, so they show the new look by themselves (the picker and desk practices share two new pieces with their stations, see 4);
- the Print station and the TV screen are unchanged.

## 3. Each screen

### Picker

| State | Now card | Below |
|---|---|---|
| Paused | "You're paused" / "Tap Start to get tasks", the items in one line, a full-width dark **Start**. With no items: "Ask the supervisor for your items" and Start greyed. | The items card (admins: the I pick boxes) |
| Active, no task | "You're active" / "Waiting for a task", "N in the queue". | Pause (full width, outline, 48 px), the items |
| Task ringing | The orange offer card as today ("2 T-shirts", "From TS-M", the ringing clock, **Accept** / Decline). | The status card with Pause |
| Picking | The step in large type ("Take 2 × size M from bin TS-M", "0 of 2 picked"). The camera (shorter: 36 % of the screen) and the type box sit inside the same card, under the step. | Bin is empty / Give task back (48 px); the progress bar stays stuck to the bottom |
| Drop | The green "Drop everything in pigeonhole B4" with its 56 px code, as today. | Can't finish: give back |
| Corporate packing | The current step (start a box, stick the label, take from…, count, drop) with the scan field inside the same card. | The company and its due table, the print station, where to take from |

### Desk

| State | Now card |
|---|---|
| A kit is ready | Green, "Ready to hand over": the pigeonhole in 56 px (B4), the runners, the order and how long ago, "Take the kit, then scan pigeonhole B4", the scan field. Other ready orders are a row of buttons under it ("Also ready: B7 Rahul S"). Tapping the pigeonhole or a button opens the handover, as the Ready list does today. |
| Nothing ready | White: "Scan the next runner's pass or BIB", the scan field. |
| After a pass scan | The New order card is the Now card: "Check the runners", the ticks (the same booking's runners are listed to tick, as today), a full-width 56 px **Create order for N runners**. The scan card sits under it and works as today: another pass replaces the runner, a pigeonhole opens its handover. (The mockup's "Scan their pass to add them" was wrong: family come from the booking list.) A kit that turns ready meanwhile shows under the order, without its own scan field. |
| Handover open | The handover pop-up with its three steps, unchanged. |

- Desk alerts (AlertCards) sit right under the Now card.
- "This desk", the free pigeonholes and the restock chips become one quiet line under that.
- Then Being picked and Recently handed over.
- The separate "Ready to hand over" card goes: the Now card holds the ready orders.
- On a laptop the Now card spans the full width over the two columns.

### Handover (corporate)

| State | Now card |
|---|---|
| Order list | Unchanged: the order cards are already big and tappable. |
| Order open, boxes to scan | "Step 1 · Boxes": "Scan box N of M", the zones to fetch from, the scan field, the progress bar. |
| All boxes out, receiver not checked | "Step 2 · Receiver": "Check who's collecting". The receiver card (pick, code, photo) comes right under it. |
| All checked | Green "Ready to sign off": the ticks (boxes, receiver with code, photo). |

- "What to count" moves under the Now card. Each item is one line: "BIB · 60 due · 0 before · **60 now**", plus "· N to come" when some are still being packed.
- The list of boxes moves to its own card ("Boxes in this part"), under What to count.
- **Sign off handover** (or the part question's Cancel / Hand over) is stuck to the bottom of the screen, greyed until boxes and receiver are done. Report short sits in the same bottom bar as a small outline button. Tapping it opens the form in the Report short card further down (where any shorts already recorded are listed) and scrolls to it.

### Restock

| State | Now card |
|---|---|
| A box scanned | White, "Refill · from SB-000417": "Put T-shirts into TS-M" (a kit or SUPERHERO box first asks for the desk stack), a 64 px number box "How many?", a full-width **Refill N**, "Whole box (40)" (48 px), and "Wrong box? Clear SB-000417". |
| Something low | Orange (red when urgent) for the oldest alert. A stock count: "Fetch box SB-000417 from Rack A", "T-shirt M · 40 left · TS-M has 3", then the scan field. With no box to take from: "No box to refill from: tell the supervisor". A BIB folder: "Refill BIB folder BF-…", a 56 px **Refilled**, and the scan field for folders with labels. |
| Nothing low | Quiet white: "All bins stocked: a chime tells you when one runs low", and the scan field. |

The other alerts are under it as today's rows ("Also low"), then Undo, Stock and Recently refilled.

### Inbound

- The four tabs stay as they are.
- **Create:**
  - a Now card reads back what will be made ("3 boxes of 50 T-shirts M", or "Pick the item, size and box size");
  - Item, Size and "Each box holds" are wrapping 44 px choice buttons, with no sideways scrolling;
  - Make is stuck to the bottom of the screen on a phone. On the Inventory page (wide) it stays in the form.
- **Put away:** a Now card, "Scan the box or BIB folder", then "Now scan the location for SB-…", with the scan field inside.
- **Make kits:**
  - Start: "Kits: 120 made of 400 needed", a 56 px How many and Start.
  - Open build: a Now card naming the next step ("Scan a Retail box", "Take from SB-…: how many?", "All parts in: pick the kit box size"), with its 48 px buttons.
- **Stock:** unchanged.

## 4. How it is built

- **One shared piece,** `kit/NowCard.tsx`:
  - `NowCard` (tone, label, title, an aside, the content);
  - `StickyActions` (the bottom bar);
  - `NOW_BUTTON` (the 56 px full-width class);
  - `ChoiceChips` (wrapping single choice).
  - It imports no API client, so the views and the practice scripts may use it.
- **The scan field** gains a `big` size (56 px) for use inside a Now card.
- **The picker's home** (Now card plus status card) becomes one exported piece, used by the station and its practice. The practice keeps its own copy only of the items text.
- **The desk's Now card** becomes `DeskNow`, exported from `DeskStation.tsx` next to `NewOrderCard`, and used by the station and the practice.
- **The other views** (handover, restock, inbound) change in place. The practice runs already draw them.

## 5. Testing

- `tsc`, `eslint` and `next build`.
- Read-only browser checks at 390 px and on a laptop width:
  - every role's idle screen (admin preview, nothing pressed);
  - every practice run end to end, which shows each role's states with made-up data and never saves for an admin.
  - Never press Start or Pause on the real picker station.
- The user tries it on a phone before the event.
