import type { DeskRunner } from "@/lib/kit";
import type { RunnerItems } from "@/lib/expo";

/*
 * The support desk (0051, docs/expo-for-18-dec-plan.md choices I, K, M, P): types and words shared by the server
 * (lib/support.ts) and the screens. Client-safe: no server imports, types only from the server modules.
 */

const SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];
const rank = (s: string) => {
  const i = SIZES.indexOf(s);
  return i < 0 ? 99 : i;
};

/** Same words as kit_kit_text (0051): "BIB · T-shirt M × 2 · T-shirt L · Kit × 2 · 2 SUPERHERO BIBs", "Nothing". */
export function kitText(items: RunnerItems): string {
  const parts: string[] = [];
  if (items.bib) parts.push("BIB");
  for (const [size, n] of Object.entries(items.tshirt)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => rank(a) - rank(b))) {
    parts.push(`T-shirt ${size}${n > 1 ? ` × ${n}` : ""}`);
  }
  if (items.bags > 0) parts.push(`Kit${items.bags > 1 ? ` × ${items.bags}` : ""}`);
  if (items.superhero > 0) parts.push(items.superhero === 1 ? "SUPERHERO BIB" : `${items.superhero} SUPERHERO BIBs`);
  return parts.length ? parts.join(" · ") : "Nothing";
}

/** A super user sees a mobile as its last 4 digits (the user's answer 2): "······1234". */
export function maskPhone(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? `······${digits.slice(-4)}` : "······";
}

/** A runner's desk remark and how it was resolved (0051, choice K). */
export interface DeskRemark {
  text: string;
  setBy: string | null;
  setAt: string | null;
  open: boolean;
  doneBy: string | null;
  doneAt: string | null;
  /** How it was closed: the kit change ("T-shirt M → L"), or the note typed at Close remark. */
  note: string | null;
}

/** An open order holding the runner (expo; for a corporate runner, their company's order). */
export interface SupportOrder {
  id: string;
  code: string;
  status: "picking" | "ready";
  station: string;
}

/** The support desk's runner card: the exceptions desk's runner, plus the remark, the kit and an open expo order. */
export interface SupportRunner extends DeskRunner {
  deskRemark: DeskRemark | null;
  /** An open special remark: done as a special task at the order (read only here). */
  specialRemark: { text: string; done: boolean } | null;
  /** What the runner collects (kit_default_items). */
  kit: RunnerItems;
  /** The support desk saved this kit (registrations.kit_items). */
  savedKit: boolean;
  openOrder: SupportOrder | null;
  /** The usual kit's BIB (kit_bib, a BIB number, not a child): Change kit keeps it as it is (0057, spec 5.2). */
  usualBib: 0 | 1;
}

/** One row of the remarks list (kit_support_remarks, choice P). No mobiles. */
export interface RemarkRow {
  id: string;
  code: string | null;
  name: string;
  bib: string | null;
  category: string | null;
  channel: "expo" | "corporate";
  company: string | null;
  desk: DeskRemark | null;
  special: { text: string; done: boolean } | null;
  kit: RunnerItems;
  savedKit: boolean;
  collected: boolean;
  order: (SupportOrder & { status: string }) | null;
}

export type RemarkState = "open" | "closed" | "all";

export interface RemarkList {
  open: number;
  closed: number;
  rows: RemarkRow[];
}

/**
 * One item's numbers for the kit editor (kit_expo_stock): floor + boxes that may refill − open expo orders − held by
 * saved kits = free.
 */
export interface StockNumbers {
  floor: number;
  boxes: number;
  open: number;
  /** Held by saved Change kits (0057); missing before 0057 = 0. */
  held?: number;
  free: number;
}

/** kit_support_stock: T-shirt sizes, kits, SUPERHERO BIBs; corporateBoxes = Corporate boxes count (none packing). */
export interface SupportStock {
  tshirt: Record<string, StockNumbers>;
  kit: StockNumbers;
  superhero: StockNumbers;
  corporateBoxes: boolean;
}

/** Print QR's sheet (support-print-qr): no name, no mobile (spec section 8). */
export interface QrSheet {
  qr: string; // data URL of the pass code
  passCode: string;
  bib: string | null;
  category: string | null;
  event: string;
  eventDate: string; // "20 Dec 2026"
  printedAt: string; // "18 Dec, 13:42"
}

/** "asha" from "asha@…": who set or closed a remark. */
export const who = (email: string | null) => (email ? email.split("@")[0] : "someone");

/** "12 Dec" (withTime: "17 Dec 16:05"), India time. */
export function stamp(iso: string | null, withTime = false): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });
}

/** "In order O-0123 · picking at desk A". */
export function orderText(o: SupportOrder): string {
  return `In order ${o.code} · ${o.status === "ready" ? "ready" : "picking"} at desk ${o.station}`;
}
