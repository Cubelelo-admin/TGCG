"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banner,
  Button,
  buttonClass,
  DataTable,
  EmptyState,
  FieldLabel,
  FilterChip,
  Icon,
  MenuItem,
  Modal,
  Pagination,
  Popover,
  SearchInput,
  Select,
  StatusPill,
  Tabs,
  TextField,
  type ColumnDef,
  type StatusTone,
} from "@/components/ds";
import InlineConfirm from "@/components/InlineConfirm";
import type { VolunteerRole } from "@/lib/admin-auth";
import type { ExpoKind } from "@/lib/expo";
import { PICKER_ITEMS, PICKER_ITEM_LABEL } from "@/lib/corporate-shared";
import { hasPracticeScript, needsNoPractice, shippedSheetPages, type PracticeRecord } from "@/lib/practice-shared";
import { normalizeUserId, PIN_LENGTH, PIN_PATTERN, USER_ID_PATTERN, USER_ID_RULE } from "@/lib/volunteer-account";

export type { VolunteerRole };
export type Volunteer = {
  /** The allowlist key: a PIN account's internal email, or an old Google email. Never shown for PIN accounts. */
  email: string;
  /** Sign-in user ID; null = an old Google volunteer, who can no longer sign in (re-add with a user ID). */
  userId: string | null;
  /** Still on the PIN an admin set: hasn't signed in and chosen their own yet. */
  pinPending: boolean;
  role: VolunteerRole;
  addedAt: string;
  /** Desk volunteers: the desk assigned to them (0033). */
  desk: string | null;
  /** Pickers: the items assigned to them (0033). */
  items: ExpoKind[];
  /** Also does special tasks (0038), whatever the role. */
  superUser: boolean;
  /** Phones and browsers with alerts on (0053, choice V): their device labels. null = couldn't be read. */
  alertDevices: string[] | null;
  /** Finished practice runs (0059), any role. null = couldn't be read. */
  practice: PracticeRecord[] | null;
};

/** The volunteer app's address and its QR code (an SVG made on the server; null if it failed). */
export type VolunteerApp = { url: string; label: string; qrSvg: string | null };

const ROLE_OPTIONS: { value: VolunteerRole; label: string }[] = [
  { value: "desk", label: "Desk (collection desk)" },
  { value: "picker", label: "Picker (warehouse)" },
  { value: "handover", label: "Handover (corporate boxes)" },
  { value: "restock", label: "Restock (refills bins)" },
  { value: "inbound", label: "Inbound (stock boxes, put away)" },
  { value: "kits", label: "Kits (makes kit boxes)" },
  { value: "print", label: "Print station (laptop)" },
  { value: "tv", label: "TV screen" },
];
const ROLE_LABEL: Record<VolunteerRole, string> = {
  desk: "Desk",
  picker: "Picker",
  handover: "Handover",
  restock: "Restock",
  inbound: "Inbound",
  kits: "Kits",
  print: "Print",
  tv: "TV screen",
};
const ROLE_TONE: Record<VolunteerRole, StatusTone> = {
  desk: "info",
  picker: "warning",
  handover: "active",
  restock: "pending",
  inbound: "active",
  kits: "active",
  print: "pending",
  tv: "pending",
};
/** What each role sees on /v: shown beside the Add form. */
const ROLE_SEES: [string, string][] = [
  ["Desk", "The desk you assign: runner name, BIB and size."],
  ["Picker", "Tasks for ticked items, plus expo tasks waiting over 90 s. Items, sizes, BIBs and crates."],
  ["Handover", "Company groups and box codes."],
  ["Restock", "Empty bins."],
  ["Inbound", "Stock boxes and locations."],
  ["Kits", "Retail stock boxes and kit builds."],
  ["Print station", "Only prints labels."],
  ["TV screen", "The floor TV."],
  ["Special tasks", "On top of their own screen: the admin's special remarks on registrations."],
];
// Picker items (0047): the expo picks BIB and T-shirt; corporate packing has a task for each of the six.
const ITEMS: ExpoKind[] = [...PICKER_ITEMS];
const ITEM_LABEL: Record<ExpoKind, string> = { ...PICKER_ITEM_LABEL, pack: "Pack" };
const PAGE_SIZE = 10;

type Tab = "list" | "add" | "old";
type Assignment = { role: VolunteerRole; desk: string; items: ExpoKind[]; superUser: boolean };

type Body =
  | {
      action: "create";
      userId: string;
      pin: string;
      role: VolunteerRole;
      desk?: string | null;
      items?: ExpoKind[];
      superUser?: boolean;
      replaces?: string;
    }
  | { action: "set"; email: string; role: VolunteerRole; desk?: string | null; items?: ExpoKind[]; superUser?: boolean }
  | { action: "reset_pin"; email: string; pin: string }
  | { action: "remove"; email: string }
  | { action: "practice_reset"; email: string };

/** A random 6-digit PIN for the admin to hand over (the volunteer replaces it at first sign-in). */
function randomPin(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** PIN_LENGTH;
  return String(n).padStart(PIN_LENGTH, "0");
}

const onlyDigits = (v: string) => v.replace(/\D/g, "").slice(0, PIN_LENGTH);

async function post(body: Body): Promise<{ error: string | null; warning: string | null }> {
  try {
    const res = await fetch("/api/admin/volunteers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return { error: null, warning: typeof json.warning === "string" ? json.warning : null };
    return { error: json.error ?? "Save failed", warning: null };
  } catch {
    return { error: "No connection: try again", warning: null };
  }
}

/** Turns one item on or off, keeping the list order (an old "pack" is dropped). */
function toggle(items: ExpoKind[], k: ExpoKind): ExpoKind[] {
  return items.includes(k) ? items.filter((x) => x !== k) : ITEMS.filter((x) => x === k || items.includes(x));
}

/** "Not assigned" plus this event's desks. A stored desk that isn't one of them stays listed, marked. */
function deskOptions(stations: string[], current: string | null) {
  const extra = current && !stations.includes(current) ? [{ value: current, label: `${current} (not set up)` }] : [];
  return [{ value: "", label: "Not assigned" }, ...stations.map((s) => ({ value: s, label: `Desk ${s}` })), ...extra];
}

/** The desk or items as text, and whether something is missing. */
function assignmentText(a: { role: VolunteerRole; desk: string | null; items: ExpoKind[] }): { text: string; missing: boolean } {
  if (a.role === "desk") return a.desk ? { text: `Desk ${a.desk}`, missing: false } : { text: "No desk", missing: true };
  if (a.role === "picker") {
    const on = ITEMS.filter((k) => a.items.includes(k));
    return on.length ? { text: on.map((k) => ITEM_LABEL[k]).join(" · "), missing: false } : { text: "No items", missing: true };
  }
  return { text: "Not needed", missing: false };
}

/** One line for a saved or re-added volunteer: "Picker · BIB · T-shirt · special tasks on". */
function summary(a: Assignment): string {
  const what = a.role === "desk" || a.role === "picker" ? ` · ${assignmentText({ ...a, desk: a.desk || null }).text}` : "";
  return `${ROLE_LABEL[a.role]}${what} · special tasks ${a.superUser ? "on" : "off"}`;
}

const alertsOff = (v: Volunteer) => v.role !== "tv" && v.alertDevices !== null && v.alertDevices.length === 0;

const WHEN = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Kolkata",
});
/** "12 Dec, 14:05" (India time on the server and the phone alike). */
function practiceWhen(iso: string): string {
  const p = Object.fromEntries(WHEN.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day} ${p.month}, ${p.hour}:${p.minute}`;
}
/** The finished practice for the volunteer's current role, if any. */
const practisedNow = (v: Volunteer) => v.practice?.find((p) => p.role === v.role) ?? null;
/** A volunteer whose role has a practice run and who hasn't finished it. */
const notPractised = (v: Volunteer) => hasPracticeScript(v.role) && v.practice !== null && !practisedNow(v);

/** Item toggles: the look of the DS FilterChip, which has no disabled state. */
function ItemChips({
  items,
  disabled,
  onToggle,
}: {
  items: ExpoKind[];
  disabled: boolean;
  onToggle: (k: ExpoKind) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ITEMS.map((k) => {
        const on = items.includes(k);
        return (
          <button
            key={k}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onToggle(k)}
            className={`inline-flex h-8 items-center rounded-full px-3 text-12disabled:cursor-not-allowed disabled:opacity-50 ${
              on ? "bg-dark text-white" : "bg-line-secondary text-ink hover:bg-line"
            }`}
          >
            {on && "✓ "}
            {ITEM_LABEL[k]}
          </button>
        );
      })}
    </div>
  );
}

/** A tick box with a title and a line under it (Special tasks), tinted when on. */
function SpecialTasksBox({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-8 px-3 py-2.5 ${checked ? "bg-tint-blue" : "bg-surface-tertiary"} ${
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-[#0D121C]"
      />
      <span>
        <span className="block text-14 font-medium text-ink">Special tasks (super user)</span>
        <span className="mt-0.5 block text-12 text-ink-tertiary">
          Also gets the admin&apos;s special remarks on registrations, on top of their own screen.
        </span>
      </span>
    </label>
  );
}

/** Role, then the desk or items it needs, then Special tasks: the Add form and the row editor share it. */
function AssignmentFields({
  value,
  stations,
  storedDesk,
  disabled,
  onChange,
}: {
  value: Assignment;
  stations: string[];
  /** The row's stored desk, kept in the list even if it isn't set up any more. */
  storedDesk: string | null;
  disabled: boolean;
  onChange: (next: Assignment) => void;
}) {
  return (
    <>
      <div className="lg:col-span-5">
        <Select
          label="Role"
          options={ROLE_OPTIONS}
          value={value.role}
          disabled={disabled}
          onChange={(r) => onChange({ ...value, role: r as VolunteerRole, desk: "", items: [] })}
        />
      </div>
      <div className="lg:col-span-7">
        {value.role === "picker" ? (
          <fieldset className="min-w-0">
            <legend className="mb-1.5 text-12 font-medium text-ink-secondary">Items they pick</legend>
            <ItemChips
              items={value.items}
              disabled={disabled}
              onToggle={(k) => onChange({ ...value, items: toggle(value.items, k) })}
            />
            <p className="mt-1.5 text-12 text-ink-tertiary">Expo and corporate tasks come only for ticked items.</p>
          </fieldset>
        ) : value.role === "desk" ? (
          <Select
            label="Desk"
            options={deskOptions(stations, storedDesk)}
            value={value.desk}
            disabled={disabled}
            width={220}
            onChange={(d) => onChange({ ...value, desk: d })}
          />
        ) : (
          <div>
            <FieldLabel label="Desk or items" />
            <p className="text-14 text-ink-tertiary">Not needed for this role.</p>
          </div>
        )}
      </div>
      <div className="lg:col-span-12">
        <SpecialTasksBox
          checked={value.superUser}
          disabled={disabled}
          onChange={(superUser) => onChange({ ...value, superUser })}
        />
      </div>
    </>
  );
}

function sameAssignment(a: Assignment, b: Assignment): boolean {
  return (
    a.role === b.role &&
    (a.role !== "desk" || (a.desk || "") === (b.desk || "")) &&
    (a.role !== "picker" || [...a.items].sort().join() === [...b.items].sort().join()) &&
    a.superUser === b.superUser
  );
}

const assignmentOf = (v: Volunteer): Assignment => ({
  role: v.role,
  desk: v.desk ?? "",
  items: ITEMS.filter((k) => v.items.includes(k)),
  superUser: v.superUser,
});

const BLANK: Assignment = { role: "picker", desk: "", items: [], superUser: false };

/**
 * Volunteers: user ID + PIN accounts with a volunteer role, and the desk or items assigned to them.
 * Two tabs: the list (search, filters, pages; Edit opens a row's role, desk or items and special
 * tasks, saved only with Save changes) and Old Google sign-ins (re-add each under a user ID; the old
 * row goes when the new one is added). "+ Add a volunteer" on the list opens the form on its own screen. The admin sets the first PIN; the volunteer
 * chooses their own at first sign-in. A saved change reaches their phone within a few seconds.
 * No runner contact details, no registrations list.
 */
export default function VolunteersCard({
  volunteers,
  stations,
  userCount,
  isAdmin,
  app,
  readOnly = false,
}: {
  volunteers: Volunteer[];
  /** The current event's desks (pigeonhole stations). */
  stations: string[];
  /** Dashboard users (admin, staff): they are on Configuration → Access, not here. */
  userCount: number;
  /** Only admins see the Access tab, so only they get the link. */
  isAdmin: boolean;
  app: VolunteerApp;
  /**
   * View on Configuration (0058): the list, the PIN-pending hint, alert devices and the app QR stay; no Add a volunteer,
   * no row actions (Edit, Reset PIN, Remove, Re-add).
   */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const accounts = volunteers.filter((v) => v.userId);
  const legacy = volunteers.filter((v) => !v.userId);

  const [tab, setTab] = useState<Tab>("list");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // List: search, filters, page; the row being edited and its draft; the row asking to be removed.
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [onlyAlertsOff, setOnlyAlertsOff] = useState(false);
  const [onlyNotPractised, setOnlyNotPractised] = useState(false);
  const [confirmPractice, setConfirmPractice] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Assignment>(BLANK);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<Volunteer | null>(null);
  const [resetPin, setResetPin] = useState("");
  // Add form; `replaces` = the old Google volunteer being re-added.
  const [userId, setUserId] = useState("");
  const [pin, setPin] = useState("");
  const [form, setForm] = useState<Assignment>(BLANK);
  const [replaces, setReplaces] = useState<Volunteer | null>(null);

  const activeTab: Tab = (tab === "old" && legacy.length === 0) || (readOnly && tab === "add") ? "list" : tab;

  async function run(key: string, body: Body, after?: (warning: string | null) => void) {
    setBusy(key);
    setError(null);
    setNotice(null);
    const { error: err, warning } = await post(body);
    setBusy(null);
    if (err) {
      setError(err);
      return;
    }
    after?.(warning);
    router.refresh();
  }

  function switchTab(next: Tab) {
    setTab(next);
    setError(null);
    setConfirmRemove(null);
    setConfirmPractice(null);
  }

  function startEdit(v: Volunteer) {
    setEditing(v.email);
    setDraft(assignmentOf(v));
    setConfirmRemove(null);
    setNotice(null);
    setError(null);
  }

  function startReadd(v: Volunteer) {
    setReplaces(v);
    setForm({
      ...assignmentOf(v),
      desk: v.desk && stations.includes(v.desk) ? v.desk : "",
    });
    setUserId("");
    setPin(randomPin());
    switchTab("add");
    setNotice(null);
  }

  function clearForm() {
    setUserId("");
    setPin("");
    setForm(BLANK);
    setReplaces(null);
  }

  /** "+ Add a volunteer": the form on its own screen, empty. */
  function openAdd() {
    clearForm();
    setEditing(null);
    setNotice(null);
    switchTab("add");
  }

  /** Back (or Cancel re-add): to the list, or to Old Google sign-ins when re-adding. */
  function backFromAdd() {
    const fromOld = replaces !== null;
    clearForm();
    switchTab(fromOld ? "old" : "list");
  }

  const q = query.trim().toLowerCase();
  const filtered = accounts.filter(
    (v) => (!q || (v.userId ?? "").includes(q)) && (!roleFilter || v.role === roleFilter) && (!onlyAlertsOff || alertsOff(v)) && (!onlyNotPractised || notPractised(v))
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const shownPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((shownPage - 1) * PAGE_SIZE, shownPage * PAGE_SIZE);
  const alertsOffCount = accounts.filter(alertsOff).length;
  const practiceKnown = accounts.every((v) => v.practice !== null);
  const practiceTotal = accounts.filter((v) => hasPracticeScript(v.role)).length;
  const practiceDone = accounts.filter((v) => hasPracticeScript(v.role) && practisedNow(v)).length;
  const sheetPages = shippedSheetPages();

  function removeConfirm(v: Volunteer, label: string) {
    return (
      <div className="inline-flex items-center gap-2">
        <span className="text-12 text-ink-secondary">Remove {label}? Access ends in seconds.</span>
        <Button
          size="sm"
          variant="red"
          disabled={busy !== null}
          onClick={() =>
            void run(`rm:${v.email}`, { action: "remove", email: v.email }, () => {
              setConfirmRemove(null);
              setNotice(`Removed ${label}.`);
            })
          }
        >
          {busy === `rm:${v.email}` ? "Removing…" : "Remove"}
        </Button>
        <Button size="sm" disabled={busy !== null} onClick={() => setConfirmRemove(null)}>
          Keep
        </Button>
      </div>
    );
  }

  const allColumns: ColumnDef<Volunteer>[] = [
    {
      key: "user",
      header: "User ID",
      render: (v) => (
        <div>
          <p className="break-all text-14 font-medium">{v.userId}</p>
          {v.pinPending && <p className="mt-0.5 text-12 text-ink-tertiary">First sign-in pending</p>}
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (v) => <StatusPill tone={ROLE_TONE[v.role]}>{ROLE_LABEL[v.role]}</StatusPill>,
    },
    {
      key: "assignment",
      header: "Desk or items",
      render: (v) => {
        const a = assignmentText(v);
        if (a.missing) return <StatusPill tone="warning">{a.text}</StatusPill>;
        return (
          <span className={v.role === "desk" || v.role === "picker" ? "text-14" : "text-12 text-ink-tertiary"}>{a.text}</span>
        );
      },
    },
    {
      key: "alerts",
      header: "Alerts",
      render: (v) =>
        v.alertDevices === null ? (
          <span className="text-12 text-ink-muted">–</span>
        ) : v.role === "tv" ? (
          <span className="text-12 text-ink-muted">Not needed</span>
        ) : v.alertDevices.length > 0 ? (
          <span title={v.alertDevices.join(", ")}>
            <StatusPill tone="active">
              On · {v.alertDevices.length} {v.alertDevices.length === 1 ? "phone" : "phones"}
            </StatusPill>
          </span>
        ) : (
          <StatusPill tone={v.role === "picker" || v.role === "desk" ? "warning" : "pending"}>Off</StatusPill>
        ),
    },
    {
      key: "practised",
      header: "Practised",
      render: (v) => {
        if (needsNoPractice(v.role)) return <span className="text-12 text-ink-muted">Not needed</span>;
        if (!hasPracticeScript(v.role)) return <span className="text-12 text-ink-tertiary">Practice coming</span>;
        if (v.practice === null) return <span className="text-12 text-ink-muted">–</span>;
        const done = practisedNow(v);
        if (done && confirmPractice === v.email) {
          return (
            <InlineConfirm
              confirmLabel="Practise again"
              busy={busy !== null}
              onCancel={() => setConfirmPractice(null)}
              onConfirm={() =>
                void run(`practice:${v.email}`, { action: "practice_reset", email: v.email }, () => {
                  setConfirmPractice(null);
                  setNotice(`Cleared ${v.userId}'s practice. It comes back on their phone within a few seconds.`);
                })
              }
            >
              Clear it? The practice comes back on their phone.
            </InlineConfirm>
          );
        }
        if (done) {
          return (
            <div>
              <p className="text-14">
                {ROLE_LABEL[done.role]} · {practiceWhen(done.finishedAt)}
              </p>
              {!readOnly && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setConfirmPractice(v.email);
                    setConfirmRemove(null);
                  }}
                  className="mt-0.5 text-12 font-medium text-link disabled:opacity-50"
                >
                  Practise again
                </button>
              )}
            </div>
          );
        }
        const other = [...v.practice].sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0];
        if (other) {
          return (
            <div>
              <p className="text-14 text-ink-tertiary">
                {ROLE_LABEL[other.role]} · {practiceWhen(other.finishedAt)}
              </p>
              <p className="mt-0.5 text-12 text-on-tint-orange">Role changed since: {ROLE_LABEL[v.role]} not practised</p>
            </div>
          );
        }
        return <StatusPill tone="warning">Not yet</StatusPill>;
      },
    },
    {
      key: "super",
      header: "Special tasks",
      render: (v) => (v.superUser ? <StatusPill tone="info">Yes</StatusPill> : <span className="text-14 text-ink-tertiary">No</span>),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (v) =>
        confirmRemove === v.email ? (
          removeConfirm(v, v.userId ?? v.email)
        ) : (
          <div className="inline-flex items-center gap-2">
            <Button
              size="sm"
              variant="dark"
              disabled={busy !== null}
              onClick={() => (editing === v.email ? setEditing(null) : startEdit(v))}
            >
              {editing === v.email ? "Close" : "Edit"}
            </Button>
            <Button
              size="sm"
              disabled={busy !== null}
              onClick={() => {
                setResetFor(v);
                setResetPin(randomPin());
              }}
            >
              Reset PIN
            </Button>
            <Button
              size="sm"
              variant="red"
              disabled={busy !== null}
              onClick={() => {
                setConfirmRemove(v.email);
                setEditing(null);
              }}
            >
              Remove
            </Button>
          </div>
        ),
    },
  ];

  const columns = readOnly ? allColumns.filter((c) => c.key !== "actions") : allColumns;

  function editor(v: Volunteer) {
    const current = assignmentOf(v);
    const unchanged = sameAssignment(current, draft);
    const key = `save:${v.email}`;
    return (
      <div className="overflow-hidden rounded-12 border border-line bg-white">
        <div className="grid gap-4 p-4 lg:grid-cols-12">
          <AssignmentFields value={draft} stations={stations} storedDesk={v.desk} disabled={busy !== null} onChange={setDraft} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-secondary px-4 py-2.5">
          <p className="text-12 text-ink-tertiary">
            {unchanged ? "No changes yet." : `Unsaved: ${summary(draft)}. Their phone updates within a few seconds of saving.`}
          </p>
          <div className="flex gap-2">
            <Button disabled={busy !== null} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              variant="dark"
              disabled={busy !== null || unchanged}
              onClick={() =>
                void run(
                  key,
                  {
                    action: "set",
                    email: v.email,
                    role: draft.role,
                    ...(draft.role === "desk" ? { desk: draft.desk || null } : {}),
                    ...(draft.role === "picker" ? { items: draft.items } : {}),
                    superUser: draft.superUser,
                  },
                  () => {
                    setEditing(null);
                    setNotice(`Saved ${v.userId}: ${summary(draft)}.`);
                  }
                )
              }
            >
              {busy === key ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const allLegacyColumns: ColumnDef<Volunteer>[] = [
    { key: "email", header: "Google email", render: (v) => <span className="break-all text-14 text-ink-secondary">{v.email}</span> },
    { key: "was", header: "Was", render: (v) => <span className="text-14 text-ink-tertiary">{summary(assignmentOf(v))}</span> },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (v) =>
        confirmRemove === v.email ? (
          removeConfirm(v, v.email)
        ) : (
          <div className="inline-flex items-center gap-2">
            <Button size="sm" variant="dark" disabled={busy !== null} onClick={() => startReadd(v)}>
              Re-add with a user ID
            </Button>
            <Button size="sm" variant="red" disabled={busy !== null} onClick={() => setConfirmRemove(v.email)}>
              Remove
            </Button>
          </div>
        ),
    },
  ];

  const legacyColumns = readOnly ? allLegacyColumns.filter((c) => c.key !== "actions") : allLegacyColumns;

  const tabs = [
    { key: "list", label: `Volunteers (${accounts.length})` },
    ...(legacy.length > 0 ? [{ key: "old", label: `Old Google sign-ins (${legacy.length})` }] : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch lg:justify-between">
        <div className="flex max-w-3xl flex-col justify-between gap-3">
          <div>
            <h2 className="text-20 font-semibold text-ink">Volunteers</h2>
            <p className="mt-1 text-14 text-ink-tertiary">
              They open <span className="font-medium text-ink">{app.label}</span> on their phone, sign in with the user ID and
              PIN you give them, and choose their own PIN the first time. A change here reaches their phone within a few
              seconds.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusPill tone="pending">
              {accounts.length} {accounts.length === 1 ? "volunteer" : "volunteers"}
            </StatusPill>
            {alertsOffCount > 0 && <StatusPill tone="warning">{alertsOffCount} with alerts off</StatusPill>}
            {practiceKnown && practiceTotal > 0 && (
              <StatusPill tone={practiceDone < practiceTotal ? "warning" : "active"}>
                Practised: {practiceDone} of {practiceTotal} {practiceTotal === 1 ? "volunteer" : "volunteers"}
              </StatusPill>
            )}
            {legacy.length > 0 && <StatusPill tone="warning">{legacy.length} old sign-ins to re-add</StatusPill>}
            <StatusPill tone="pending">
              {userCount} dashboard user{userCount === 1 ? "" : "s"} not shown: see{" "}
              {isAdmin ? (
                <Link href="/admin/assets?tab=access" className="text-link">
                  Access
                </Link>
              ) : (
                "Access"
              )}
            </StatusPill>
          </div>
        </div>
        <aside
          aria-label="Volunteer app QR code"
          className="flex items-center gap-4 self-start rounded-12 border border-line bg-white px-3 py-2.5"
        >
          {app.qrSvg && (
            <div
              role="img"
              aria-label={`QR code for ${app.label}`}
              className="w-[112px] shrink-0 [&_svg]:h-auto [&_svg]:w-full"
              dangerouslySetInnerHTML={{ __html: app.qrSvg }}
            />
          )}
          <div className="w-[220px]">
            <p className="text-14 font-semibold text-ink">Volunteer app</p>
            <p className="mb-2 mt-1 text-12 text-ink-secondary">
              Scan to open <span className="font-medium text-ink">{app.label}</span>, then tap Install (Android) or Share ›
              Add to Home Screen (iPhone).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(app.url)
                    .then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    })
                    .catch(() => setError(`Couldn't copy: the link is ${app.url}`));
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </Button>
              <Link href="/admin/assets/volunteer-app" className={buttonClass({ size: "sm" })}>
                <Icon name="print" size={14} />
                Print
              </Link>
              <Popover
                align="right"
                trigger={({ open, toggle }) => (
                  <button
                    type="button"
                    onClick={toggle}
                    aria-expanded={open}
                    aria-haspopup="menu"
                    className={buttonClass({ size: "sm" })}
                  >
                    <Icon name="print" size={14} />
                    Practice sheet
                    <Icon name="chevronDown" size={14} />
                  </button>
                )}
              >
                {(close) => (
                  <div className="w-56 p-1.5">
                    <MenuItem
                      onClick={() => {
                        close();
                        router.push("/admin/assets/practice-sheet");
                      }}
                    >
                      All pages ({sheetPages.length})
                    </MenuItem>
                    {sheetPages.map((p) => (
                      <MenuItem
                        key={p.page}
                        onClick={() => {
                          close();
                          router.push(`/admin/assets/practice-sheet?role=${p.page}`);
                        }}
                      >
                        {p.label}
                      </MenuItem>
                    ))}
                  </div>
                )}
              </Popover>
            </div>
          </div>
        </aside>
      </div>

      {activeTab === "add" ? (
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={busy !== null} onClick={backFromAdd}>
            <Icon name="chevronLeft" size={14} />
            {replaces ? "Back to old sign-ins" : "Back to volunteers"}
          </Button>
          <h3 className="text-18 font-semibold text-ink">Add a volunteer</h3>
        </div>
      ) : (
        <Tabs variant="segmented" tabs={tabs} activeKey={activeTab} onChange={(k) => switchTab(k as Tab)} />
      )}

      {error && <Banner tone="danger">{error}</Banner>}
      {notice && <Banner tone="info">{notice}</Banner>}

      {activeTab === "list" && (
        <section aria-label="Volunteers" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              width={300}
              placeholder="Search user ID"
              aria-label="Search volunteers by user ID"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
            <Select
              ariaLabel="Filter by role"
              options={[{ value: "", label: "All roles" }, ...ROLE_OPTIONS.map((o) => ({ value: o.value, label: ROLE_LABEL[o.value] }))]}
              value={roleFilter}
              width={170}
              onChange={(r) => {
                setRoleFilter(r);
                setPage(1);
              }}
            />
            <FilterChip
              active={onlyAlertsOff}
              onClick={() => {
                setOnlyAlertsOff((x) => !x);
                setPage(1);
              }}
            >
              Alerts off only
            </FilterChip>
            <FilterChip
              active={onlyNotPractised}
              onClick={() => {
                setOnlyNotPractised((x) => !x);
                setPage(1);
              }}
            >
              Not practised only
            </FilterChip>
            {!readOnly && (
              <div className="flex flex-wrap items-center gap-3 lg:ml-auto">
                <p className="text-12 text-ink-tertiary">Edit a row to change it. Nothing changes until you press Save.</p>
                <Button variant="dark" disabled={busy !== null} onClick={openAdd}>
                  <Icon name="plus" size={16} />
                  Add a volunteer
                </Button>
              </div>
            )}
          </div>
          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(v) => v.email}
            minWidth={1120}
            renderExpanded={readOnly ? undefined : editor}
            expandedKeys={editing && !readOnly ? [editing] : []}
            empty={
              <EmptyState
                title={accounts.length === 0 ? "No volunteers yet" : "No volunteer matches"}
              />
            }
          />
          {filtered.length > PAGE_SIZE && (
            <Pagination
              page={shownPage}
              pageSize={PAGE_SIZE}
              totalItems={filtered.length}
              onPageChange={(p) => {
                setPage(p);
                setEditing(null);
                setConfirmRemove(null);
                setConfirmPractice(null);
              }}
            />
          )}
        </section>
      )}

      {activeTab === "add" && (
        <div className="grid items-start gap-4 lg:grid-cols-12">
          <form
            aria-label="Add a volunteer"
            className="overflow-hidden rounded-12 border border-line bg-white lg:col-span-8"
            onSubmit={(e) => {
              e.preventDefault();
              const id = normalizeUserId(userId);
              if (!USER_ID_PATTERN.test(id)) return setError(`User ID: ${USER_ID_RULE}`);
              const firstPin = pin;
              const old = replaces;
              const added: Assignment = form;
              void run(
                "add",
                {
                  action: "create",
                  userId: id,
                  pin: firstPin,
                  role: form.role,
                  ...(form.role === "desk" ? { desk: form.desk || null } : {}),
                  ...(form.role === "picker" ? { items: form.items } : {}),
                  superUser: form.superUser,
                  ...(old ? { replaces: old.email } : {}),
                },
                (warning) => {
                  setNotice(
                    `Added ${id} (${summary(added)}). Give them user ID ${id} and PIN ${firstPin}; they choose their own PIN when they first sign in.` +
                      (old && !warning ? ` The old Google entry ${old.email} is removed.` : "")
                  );
                  if (warning) setError(warning);
                  clearForm();
                  setTab("list");
                }
              );
            }}
          >
            {replaces && (
              <div className="mx-5 mt-4 rounded-8 bg-tint-blue px-3.5 py-2.5 text-14 text-on-tint-blue">
                Re-adding <span className="font-medium">{replaces.email}</span> as {summary(assignmentOf(replaces))}. Give
                them a user ID and PIN; when you add them, the old Google entry is removed.
              </div>
            )}
            <div className="grid gap-4 p-5 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <TextField
                  label="User ID"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="e.g. rahul.desk1"
                />
                <p className="mt-1 text-12 text-ink-tertiary">{USER_ID_RULE}. They type this to sign in.</p>
              </div>
              <div className="lg:col-span-7">
                <div className="flex items-end gap-2">
                  <TextField
                    className="min-w-0 flex-1"
                    label="First PIN"
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    value={pin}
                    onChange={(e) => setPin(onlyDigits(e.target.value))}
                    placeholder="6 digits"
                  />
                  <Button type="button" onClick={() => setPin(randomPin())}>
                    Generate
                  </Button>
                </div>
                <p className="mt-1 text-12 text-ink-tertiary">They choose their own PIN the first time they sign in.</p>
              </div>
              <AssignmentFields value={form} stations={stations} storedDesk={null} disabled={busy !== null} onChange={setForm} />
            </div>
            <div className="flex justify-end gap-2 border-t border-line bg-surface-secondary px-5 py-3">
              {replaces && (
                <Button type="button" disabled={busy !== null} onClick={backFromAdd}>
                  Cancel re-add
                </Button>
              )}
              <Button type="submit" variant="dark" disabled={busy !== null || !userId.trim() || !PIN_PATTERN.test(pin)}>
                {busy === "add" ? "Adding…" : "Add volunteer"}
              </Button>
            </div>
          </form>
          <aside aria-label="What each role sees" className="rounded-12 border border-line bg-white p-4 lg:col-span-4">
            <p className="mb-2.5 text-14 font-semibold text-ink">What each role sees</p>
            <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 text-12">
              {ROLE_SEES.map(([role, sees]) => (
                <div key={role} className="contents">
                  <dt className="font-medium text-ink">{role}</dt>
                  <dd className="text-ink-secondary">{sees}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-12 text-ink-tertiary">
              Nobody sees phone numbers, emails or the registrations list. Forgotten PIN: Reset PIN on the list and give
              them the new one.
            </p>
          </aside>
        </div>
      )}

      {activeTab === "old" && (
        <section aria-label="Old Google sign-ins" className="flex flex-col gap-3">
          <div className="rounded-12 bg-tint-orange px-4 py-3">
            <p className="text-14 font-semibold text-ink">These can&apos;t sign in any more</p>
            <p className="mt-0.5 text-12 text-ink-secondary">
              {readOnly
                ? "Added before user IDs: they need re-adding with a user ID."
                : "Added before user IDs. Re-add opens Add a volunteer with their role, desk, items and special tasks filled in; the old entry goes when you add them."}
            </p>
          </div>
          <DataTable columns={legacyColumns} rows={legacy} rowKey={(v) => v.email} minWidth={760} />
        </section>
      )}

      <Modal
        open={resetFor !== null}
        title={`Reset PIN for ${resetFor?.userId ?? ""}`}
        icon="lock"
        onClose={() => setResetFor(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={() => setResetFor(null)}>Cancel</Button>
            <Button
              variant="dark"
              disabled={busy !== null || !PIN_PATTERN.test(resetPin)}
              onClick={() => {
                const v = resetFor;
                if (!v?.userId) return;
                const newPin = resetPin;
                void run(`reset:${v.email}`, { action: "reset_pin", email: v.email, pin: newPin }, () => {
                  setResetFor(null);
                  setNotice(`PIN for ${v.userId} reset to ${newPin}. They choose their own PIN when they next sign in.`);
                });
              }}
            >
              {busy?.startsWith("reset:") ? "Resetting…" : "Reset PIN"}
            </Button>
          </div>
        }
      >
        <p className="mb-3 text-14 text-ink-tertiary">
          Their old PIN stops working. Give them this one; they&apos;ll be asked to choose their own when they next sign in.
        </p>
        <TextField
          label="New PIN"
          inputMode="numeric"
          autoComplete="off"
          value={resetPin}
          onChange={(e) => setResetPin(onlyDigits(e.target.value))}
        />
        <button type="button" onClick={() => setResetPin(randomPin())} className="mt-1 text-12 font-medium text-link">
          Generate another
        </button>
      </Modal>
    </div>
  );
}
