import type { DeskLookup, DeskRunner } from "@/lib/expo";

/*
 * The desk's New order card for one visit (docs/desk-multi-booking-order-design.md): the runners of every booking
 * scanned since the card opened, who is ticked, and the orders already made in this visit. All ticked runners go into
 * one order and one pigeonhole. Pure (no request, no React): DeskStation, the practice run and a check script use it.
 */

/** At most this many runners in one order (kit_create_order and the create-order request say the same). */
export const MAX_RUNNERS = 10;

/** One booking on the card, one POC group, or one runner with no booking. */
export interface VisitSection {
  /**
   * "poc:ZUBBI" for a POC group (lookup.poc), "booking:TGCG-G-0012", or "runner:<registration id>" for a runner whose
   * booking has no code (or who has none).
   */
  key: string;
  bookingCode: string | null;
  /** The POC name when the section is a POC group: every expo runner with that POC, whatever their booking. */
  poc?: string;
  /** The scanned runner first, then the rest of their booking (deskLookup's order). */
  runners: DeskRunner[];
}

export interface Visit {
  sections: VisitSection[];
  /** Ticked registration ids, in tick order. */
  selected: string[];
  /** Runners whose own pass or BIB was scanned: ticked again for the next order after a full one (plan choice C). */
  scanned: string[];
  /** Order codes already made in this visit: the next button says "2nd order". */
  orders: string[];
  /** The codes scanned or typed in this visit (pass, BIB, booking), as scanned: kept in the order's log line (2026-12-19). */
  codes: string[];
}

export const EMPTY_VISIT: Visit = { sections: [], selected: [], scanned: [], orders: [], codes: [] };

/** Remember one code that was found (upper case, each once, at most 20). */
export function withCode(v: Visit, code: string): Visit {
  const c = code.trim().toUpperCase();
  if (!c || v.codes.includes(c) || v.codes.length >= 20) return v;
  return { ...v, codes: [...v.codes, c] };
}

/** Can't go in an order now: a blocker (kit_order_blocker) or an open desk remark (0051, choice H). */
export const held = (r: DeskRunner) => r.blocker !== null || r.deskRemarkOpen;

const onCard = (v: Visit, id: string) => v.sections.some((s) => s.runners.some((r) => r.registrationId === id));

/** The section a lookup belongs to: its POC group first, then its booking, else the runner alone. */
const sectionKey = (l: DeskLookup) =>
  l.poc
    ? `poc:${l.poc.toUpperCase()}`
    : l.bookingCode
      ? `booking:${l.bookingCode.toUpperCase()}`
      : `runner:${l.scanned.registrationId}`;

const newSection = (l: DeskLookup): VisitSection => ({
  key: sectionKey(l),
  bookingCode: l.bookingCode,
  ...(l.poc ? { poc: l.poc } : {}),
  runners: [l.scanned, ...l.group],
});

export interface ScanResult {
  visit: Visit;
  /** The scanned runner was already on the card (in any section). */
  wasOnCard: boolean;
  /** The scanned runner is ticked now. */
  ticked: boolean;
  /** Not ticked because the order already has MAX_RUNNERS. */
  full: boolean;
}

/** One pass or BIB scanned at the desk: a new section for a new booking, else the runner is ticked where they are. */
export function addScan(v: Visit, l: DeskLookup): ScanResult {
  const r = l.scanned;
  const id = r.registrationId;
  const wasOnCard = onCard(v, id);
  let sections = v.sections;
  if (!wasOnCard) {
    const key = sectionKey(l);
    const same = v.sections.find((s) => s.key === key);
    sections = same
      ? v.sections.map((s) => (s === same ? { ...s, runners: [...s.runners, r] } : s))
      : [...v.sections, newSection(l)];
  }
  const scanned = v.scanned.includes(id) ? v.scanned : [...v.scanned, id];
  const already = v.selected.includes(id);
  const full = !already && !held(r) && v.selected.length >= MAX_RUNNERS;
  const ticked = already || (!held(r) && !full);
  const selected = ticked && !already ? [...v.selected, id] : v.selected;
  return { visit: { ...v, sections, scanned, selected }, wasOnCard, ticked, full };
}

/**
 * A booking code scanned at the desk (lookup.viaBooking): the whole booking as a new section with nobody ticked
 * (user's choice, 2026-12-19). A booking already on the card stays as it is.
 */
export function addBooking(v: Visit, l: DeskLookup): { visit: Visit; wasOnCard: boolean } {
  const key = sectionKey(l);
  if (v.sections.some((s) => s.key === key)) return { visit: v, wasOnCard: true };
  return { visit: { ...v, sections: [...v.sections, newSection(l)] }, wasOnCard: false };
}

/** Tick or untick one runner. Ticking stops at MAX_RUNNERS (the same visit comes back unchanged). */
export function toggle(v: Visit, id: string, on: boolean): Visit {
  if (!on) return { ...v, selected: v.selected.filter((x) => x !== id) };
  if (v.selected.includes(id) || v.selected.length >= MAX_RUNNERS) return v;
  return { ...v, selected: [...v.selected, id] };
}

/** Tick every runner of one section who can be collected, keeping the ticks already made, up to MAX_RUNNERS. */
export function selectAll(v: Visit, key: string): Visit {
  const s = v.sections.find((x) => x.key === key);
  if (!s) return v;
  const add = s.runners.filter((r) => !held(r) && !v.selected.includes(r.registrationId)).map((r) => r.registrationId);
  return { ...v, selected: [...v.selected, ...add].slice(0, MAX_RUNNERS) };
}

/** Take one section, and its ticks, off the card. */
export function removeSection(v: Visit, key: string): Visit {
  const s = v.sections.find((x) => x.key === key);
  if (!s) return v;
  const gone = new Set(s.runners.map((r) => r.registrationId));
  return {
    ...v,
    sections: v.sections.filter((x) => x !== s),
    selected: v.selected.filter((id) => !gone.has(id)),
    scanned: v.scanned.filter((id) => !gone.has(id)),
  };
}

/**
 * After an order is made from `ordered`: the card for this visit's next order, or null to close the card. It stays only
 * when the order was full and runners who can be collected are left; the scanned ones among them are ticked again.
 */
export function afterCreate(v: Visit, code: string, ordered: string[]): Visit | null {
  if (ordered.length < MAX_RUNNERS) return null;
  const done = new Set(ordered);
  const sections = v.sections
    .map((s) => ({ ...s, runners: s.runners.filter((r) => !done.has(r.registrationId)) }))
    .filter((s) => s.runners.some((r) => !held(r)));
  if (sections.length === 0) return null;
  const left = new Set(sections.flatMap((s) => s.runners.filter((r) => !held(r)).map((r) => r.registrationId)));
  const scanned = v.scanned.filter((id) => !done.has(id));
  return {
    sections,
    scanned,
    selected: scanned.filter((id) => left.has(id)).slice(0, MAX_RUNNERS),
    orders: [...v.orders, code],
    codes: v.codes,
  };
}

const tickedSections = (v: Visit) => v.sections.filter((s) => s.runners.some((r) => v.selected.includes(r.registrationId)));

/** How many sections have a ticked runner. */
export const bookingsTicked = (v: Visit) => tickedSections(v).length;

/** "bookings", or "groups" once a POC group is among them (a POC group is many bookings of one). */
export const groupWord = (n: number, poc: boolean) => (poc ? (n === 1 ? "group" : "groups") : n === 1 ? "booking" : "bookings");

/** A POC group has a ticked runner. */
export const pocTicked = (v: Visit) => tickedSections(v).some((s) => s.poc);

/** Runners on the card who can still be collected. */
export const leftToOrder = (v: Visit) => v.sections.reduce((n, s) => n + s.runners.filter((r) => !held(r)).length, 0);

/** "Booking TGCG-G-0012", "Same booking" (a booking with no code), or "No booking · TGCG-0457". */
export function sectionTitle(s: VisitSection) {
  if (s.poc) return `POC ${s.poc}`;
  if (s.bookingCode) return `Booking ${s.bookingCode}`;
  if (s.runners.length > 1) return "Same booking";
  const r = s.runners[0];
  return `No booking · ${r.registrationCode ?? r.name}`;
}

const ordinal = (n: number) => (n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`);

/** "Create order for 5 runners · 3 bookings", "Create 2nd order for 3 runners". */
export function createLabel(v: Visit) {
  const n = v.selected.length;
  const b = bookingsTicked(v);
  if (n === 0) return "Tick who is collecting now";
  const head = v.orders.length > 0 ? `Create ${ordinal(v.orders.length + 1)} order for` : "Create order for";
  return `${head} ${n} runner${n === 1 ? "" : "s"}${b > 1 ? ` · ${b} ${groupWord(b, pocTicked(v))}` : ""}`;
}

/**
 * An order's runners under their POC (when they have one) or else their booking, in first-seen order; every runner with
 * neither in one "No booking" group.
 */
export function bookingGroups<T extends { bookingCode: string | null; pocName?: string | null }>(runners: T[]) {
  const groups = new Map<string, { key: string; title: string; poc: boolean; runners: T[] }>();
  for (const r of runners) {
    const k = r.pocName ? `poc:${r.pocName.toUpperCase()}` : (r.bookingCode?.toUpperCase() ?? "");
    const title = r.pocName ? `POC ${r.pocName}` : r.bookingCode ? `Booking ${r.bookingCode}` : "No booking";
    const g = groups.get(k) ?? { key: k || "none", title, poc: Boolean(r.pocName), runners: [] };
    g.runners.push(r);
    groups.set(k, g);
  }
  return [...groups.values()];
}
