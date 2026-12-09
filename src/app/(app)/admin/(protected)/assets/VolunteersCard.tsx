"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banner,
  Button,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  FieldLabel,
  Modal,
  Select,
  StatusPill,
  TextField,
  type ColumnDef,
  type StatusTone,
} from "@/components/ds";
import type { VolunteerRole } from "@/lib/admin-auth";
import type { ExpoKind } from "@/lib/expo";
import { PICKER_ITEMS, PICKER_ITEM_LABEL } from "@/lib/corporate-shared";
import { normalizeUserId, PIN_LENGTH, PIN_PATTERN, USER_ID_PATTERN, USER_ID_RULE } from "@/lib/volunteer-account";

export type { VolunteerRole };
export type Volunteer = {
  /** The allowlist key: a PIN account's internal email, or an old Google email. Never shown for PIN accounts. */
  email: string;
  /** Sign-in user ID; null = an old Google volunteer, who can no longer sign in (remove and re-add). */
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
};

const ROLE_OPTIONS: { value: VolunteerRole; label: string }[] = [
  { value: "desk", label: "Desk (collection desk)" },
  { value: "picker", label: "Picker (warehouse)" },
  { value: "handover", label: "Handover (corporate boxes)" },
  { value: "restock", label: "Restock (refills bins)" },
  { value: "inbound", label: "Inbound (stock boxes, put away)" },
  { value: "print", label: "Print station (laptop)" },
  { value: "tv", label: "TV screen" },
];
const ROLE_LABEL: Record<VolunteerRole, string> = {
  desk: "Desk",
  picker: "Picker",
  handover: "Handover",
  restock: "Restock",
  inbound: "Inbound",
  print: "Print",
  tv: "TV screen",
};
const ROLE_TONE: Record<VolunteerRole, StatusTone> = {
  desk: "info",
  picker: "warning",
  handover: "active",
  restock: "pending",
  inbound: "active",
  print: "pending",
  tv: "pending",
};
// Picker items (0047): the expo picks BIB and T-shirt; corporate packing has a task for each of the six.
const ITEMS: ExpoKind[] = [...PICKER_ITEMS];
const ITEM_LABEL: Record<ExpoKind, string> = { ...PICKER_ITEM_LABEL, pack: "Pack" };

type Body =
  | { action: "create"; userId: string; pin: string; role: VolunteerRole; desk?: string | null; items?: ExpoKind[]; superUser?: boolean }
  | { action: "set"; email: string; role: VolunteerRole; desk?: string | null; items?: ExpoKind[]; superUser?: boolean }
  | { action: "reset_pin"; email: string; pin: string }
  | { action: "remove"; email: string };

/** A random 6-digit PIN for the admin to hand over (the volunteer replaces it at first sign-in). */
function randomPin(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** PIN_LENGTH;
  return String(n).padStart(PIN_LENGTH, "0");
}

const onlyDigits = (v: string) => v.replace(/\D/g, "").slice(0, PIN_LENGTH);

async function post(body: Body): Promise<string | null> {
  try {
    const res = await fetch("/api/admin/volunteers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const json = await res.json().catch(() => ({}));
    return json.error ?? "Save failed";
  } catch {
    return "No connection: try again";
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
            className={`inline-flex h-7 items-center rounded-full px-3 text-12 disabled:cursor-not-allowed disabled:opacity-50 ${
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

/**
 * Volunteers: user ID + PIN accounts with a volunteer role, and the desk or items assigned to them.
 * The admin sets the first PIN; the volunteer chooses their own at first sign-in, and the admin can
 * reset it. They use the volunteer app (/v), which shows the screen for their role; a change here
 * reaches their phone within a few seconds. No runner contact details, no registrations list.
 */
export default function VolunteersCard({
  volunteers,
  stations,
  adminCount,
}: {
  volunteers: Volunteer[];
  /** The current event's desks (pigeonhole stations). */
  stations: string[];
  adminCount: number;
}) {
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [pin, setPin] = useState("");
  const [role, setRole] = useState<VolunteerRole>("picker");
  const [desk, setDesk] = useState("");
  const [items, setItems] = useState<ExpoKind[]>([]);
  const [superUser, setSuperUser] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<Volunteer | null>(null);
  const [resetPin, setResetPin] = useState("");

  async function run(key: string, body: Body, after?: () => void) {
    setBusy(key);
    setError(null);
    setNotice(null);
    const err = await post(body);
    setBusy(null);
    if (err) {
      setError(err);
      return;
    }
    after?.();
    router.refresh();
  }

  function assignment(v: Volunteer) {
    if (v.role === "desk") {
      return (
        <Select
          ariaLabel={`Desk for ${v.email}`}
          options={deskOptions(stations, v.desk)}
          value={v.desk ?? ""}
          disabled={busy !== null}
          width={150}
          onChange={(next) => {
            if (next !== (v.desk ?? "")) {
              void run(`desk:${v.email}`, { action: "set", email: v.email, role: "desk", desk: next || null });
            }
          }}
        />
      );
    }
    if (v.role === "picker") {
      return (
        <div className="flex flex-wrap items-center gap-2">
          <ItemChips
            items={v.items}
            disabled={busy !== null}
            onToggle={(k) =>
              void run(`items:${v.email}`, { action: "set", email: v.email, role: "picker", items: toggle(v.items, k) })
            }
          />
          {!v.items.some((k) => ITEMS.includes(k)) && <StatusPill tone="warning">Not assigned</StatusPill>}
        </div>
      );
    }
    return <span className="text-12 text-ink-muted">Not needed</span>;
  }

  const columns: ColumnDef<Volunteer>[] = [
    {
      key: "user",
      header: "User ID",
      render: (v) =>
        v.userId ? (
          <div className="flex flex-col items-start gap-1">
            <span className="break-all font-medium">{v.userId}</span>
            {v.pinPending && <StatusPill tone="pending">First sign-in pending</StatusPill>}
          </div>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <span className="break-all text-ink-tertiary">{v.email}</span>
            <StatusPill tone="warning">Google sign-in removed: re-add with a user ID</StatusPill>
          </div>
        ),
    },
    {
      key: "role",
      header: "Role",
      render: (v) => <StatusPill tone={ROLE_TONE[v.role]}>{ROLE_LABEL[v.role]}</StatusPill>,
    },
    { key: "assignment", header: "Desk or items", render: assignment },
    {
      key: "alerts",
      header: "Alerts",
      render: (v) =>
        v.alertDevices === null ? (
          <span className="text-12 text-ink-muted">–</span>
        ) : v.alertDevices.length > 0 ? (
          <span title={v.alertDevices.join(", ")}>
            <StatusPill tone="active">
              Alerts on: {v.alertDevices.length} {v.alertDevices.length === 1 ? "phone" : "phones"}
            </StatusPill>
          </span>
        ) : v.role === "tv" ? (
          <span className="text-12 text-ink-muted">Not needed</span>
        ) : (
          <StatusPill tone={v.role === "picker" || v.role === "desk" ? "warning" : "pending"}>Alerts off</StatusPill>
        ),
    },
    {
      key: "super",
      header: "Super user",
      render: (v) => (
        <button
          type="button"
          aria-pressed={v.superUser}
          disabled={busy !== null}
          onClick={() => void run(`super:${v.email}`, { action: "set", email: v.email, role: v.role, superUser: !v.superUser })}
          className={`inline-flex h-7 items-center rounded-full px-3 text-12 disabled:cursor-not-allowed disabled:opacity-50 ${
            v.superUser ? "bg-dark text-white" : "bg-line-secondary text-ink hover:bg-line"
          }`}
        >
          {v.superUser ? "✓ Special tasks" : "Off"}
        </button>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (v) => {
        return (
          <div className="flex items-center justify-end gap-2">
            <Select
              ariaLabel={`Role for ${v.email}`}
              options={ROLE_OPTIONS.map((o) => ({ value: o.value, label: ROLE_LABEL[o.value] }))}
              value={v.role}
              disabled={busy !== null}
              width={140}
              onChange={(next) => {
                if (next !== v.role) void run(`role:${v.email}`, { action: "set", email: v.email, role: next as VolunteerRole });
              }}
            />
            {v.userId && (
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
            )}
            <Button
              size="sm"
              variant="red"
              disabled={busy !== null}
              onClick={() => {
                if (window.confirm(`Remove ${v.userId ?? v.email}? They lose access within a few seconds.`)) {
                  void run(`rm:${v.email}`, { action: "remove", email: v.email });
                }
              }}
            >
              Remove
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <Card title="Volunteers" className="max-w-4xl">
      <p className="-mt-2 mb-4 text-14 text-ink-tertiary">
        Volunteers open <span className="font-medium text-ink">/v</span> on their phone (installable as an app), sign in
        with the user ID and PIN you give them, choose their own PIN the first time, and see the screen for their role.
        Forgotten PIN: use Reset PIN and give them the new one. Desk volunteers work at the desk you assign; pickers get tasks for the items you
        assign, plus expo tasks waiting over 90 s. Corporate tasks go only to pickers with that item. Desk sees runner name, BIB and size; pickers see items, sizes, BIBs
        and crates; handover sees company groups and box codes; restock sees empty bins; inbound sees stock boxes and locations; print
        station only prints labels. Nobody sees phone numbers,
        emails or the registrations list. A Super user also gets special tasks (the admin&apos;s special remark on a registration),
        on top of their own screen. {adminCount} admin{adminCount === 1 ? "" : "s"} not shown (admins are managed
        in the database).
      </p>

      <form
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          const id = normalizeUserId(userId);
          if (!USER_ID_PATTERN.test(id)) return setError(`User ID: ${USER_ID_RULE}`);
          const firstPin = pin;
          void run(
            "add",
            {
              action: "create",
              userId: id,
              pin: firstPin,
              role,
              ...(role === "desk" ? { desk: desk || null } : {}),
              ...(role === "picker" ? { items } : {}),
              superUser,
            },
            () => {
              setNotice(`Added ${id}. Give them user ID ${id} and PIN ${firstPin}; they choose their own PIN when they first sign in.`);
              setUserId("");
              setPin("");
              setDesk("");
              setItems([]);
              setSuperUser(false);
            }
          );
        }}
      >
        <div className="min-w-0 flex-1">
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
        </div>
        <div className="w-[150px]">
          <TextField
            label="First PIN"
            required
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(onlyDigits(e.target.value))}
            placeholder="6 digits"
          />
          <button type="button" onClick={() => setPin(randomPin())} className="mt-1 text-12 font-medium text-link">
            Generate
          </button>
        </div>
        <Select
          label="Role"
          options={ROLE_OPTIONS}
          value={role}
          onChange={(v) => {
            setRole(v as VolunteerRole);
            setDesk("");
            setItems([]);
          }}
          width={240}
        />
        {role === "desk" && (
          <Select label="Desk" options={deskOptions(stations, null)} value={desk} onChange={setDesk} width={150} />
        )}
        {role === "picker" && (
          <div>
            <FieldLabel label="Items" />
            <div className="flex h-9 items-center">
              <ItemChips items={items} disabled={busy !== null} onToggle={(k) => setItems((cur) => toggle(cur, k))} />
            </div>
          </div>
        )}
        <div>
          <FieldLabel label="Super user" />
          <div className="flex h-9 items-center">
            <Checkbox checked={superUser} onChange={setSuperUser} label="Special tasks" />
          </div>
        </div>
        <Button type="submit" variant="dark" disabled={busy !== null || !userId.trim() || !PIN_PATTERN.test(pin)}>
          {busy === "add" ? "Adding…" : "Add volunteer"}
        </Button>
      </form>

      {error && (
        <div className="mb-4">
          <Banner tone="danger">{error}</Banner>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <Banner tone="info">{notice}</Banner>
        </div>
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

      <DataTable
        columns={columns}
        rows={volunteers}
        rowKey={(v) => v.email}
        minWidth={0}
        empty={<EmptyState title="No volunteers yet" />}
      />
    </Card>
  );
}
