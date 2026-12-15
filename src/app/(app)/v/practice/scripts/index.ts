import type { PracticeRole } from "@/lib/practice-shared";
import type { Script } from "../script";
import { DESK_SCRIPT } from "./desk";
import { HANDOVER_SCRIPT } from "./handover";
import { INBOUND_SCRIPT } from "./inbound";
import { KITS_SCRIPT } from "./kits";
import { PICKER_SCRIPT } from "./picker";
import { RESTOCK_SCRIPT } from "./restock";

/** A script with its state type hidden: the runner never looks inside the state. */
const run = <S>(script: Script<S>) => script as unknown as Script<unknown>;

/**
 * Every role's practice script (docs/v-practice-run-part2-design.md 7.3). A role joins PRACTICE_ROLES
 * (src/lib/practice-shared.ts) in the same push as its script here: this Record makes tsc fail when one is missing.
 */
export const SCRIPTS: Record<PracticeRole, Script<unknown>> = {
  desk: run(DESK_SCRIPT),
  picker: run(PICKER_SCRIPT),
  handover: run(HANDOVER_SCRIPT),
  restock: run(RESTOCK_SCRIPT),
  inbound: run(INBOUND_SCRIPT),
  kits: run(KITS_SCRIPT),
};
