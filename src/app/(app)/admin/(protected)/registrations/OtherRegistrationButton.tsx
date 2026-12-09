"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { GENDERS, TSHIRT_SIZES } from "@/lib/registration-schema";
import type { TicketCategory } from "@/lib/types";
import { Banner, Button, Checkbox, Drawer, FieldLabel, Icon, TextArea, TextField, inputClass } from "@/components/ds";

type Person = {
  fullName: string;
  phone: string;
  email: string;
  gender: string;
  tshirtSize: string;
  /** "" = None (the hidden Other category). */
  ticketCategoryId: string;
  kitBib: boolean;
  kitTshirt: boolean;
  kitBag: boolean;
  specialRemark: string;
  deskRemark: string;
};

const emptyPerson = (): Person => ({
  fullName: "",
  phone: "",
  email: "",
  gender: "",
  tshirtSize: "",
  ticketCategoryId: "",
  kitBib: true,
  kitTshirt: true,
  kitBag: true,
  specialRemark: "",
  deskRemark: "",
});

type Result = { bookingCode: string | null; people: { name: string; bib: string | null; registrationCode: string | null }[]; warnings: string[] };

/**
 * "Other Registration" (0038): guests, crew, pacers registered straight from the backend. Every field
 * is optional; everyone on the form is one group (one booking code). They get BIBs from 30001 up
 * (0054; 70001 up before), use no race seat and count as no sale. The ticks decide what they collect at the expo.
 * 0049 (choice M): the event's child category (fixed BIB label SUPERHERO, hidden from the online picker) can be
 * chosen. A child's card asks only for the name, email, remarks and the BIB tick (a SUPERHERO BIB); phone, gender,
 * T-shirt size and the T-shirt and bag ticks are hidden and sent as none.
 */
export default function OtherRegistrationButton({ eventId, categories }: { eventId: string; categories: TicketCategory[] }) {
  const router = useRouter();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Person[]>([emptyPerson()]);
  const [sendWhatsApp, setSendWhatsApp] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const races = categories.filter((c) => !c.hidden_from_picker || c.bib_fixed_label === "SUPERHERO");
  const childIds = new Set(categories.filter((c) => c.bib_fixed_label === "SUPERHERO").map((c) => c.id));
  const isChild = (p: Person) => childIds.has(p.ticketCategoryId);

  function reset() {
    setPeople([emptyPerson()]);
    setSendWhatsApp(true);
    setError(null);
    setResult(null);
  }

  function update(i: number, patch: Partial<Person>) {
    setPeople((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/registrations/other", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        eventId,
        sendWhatsApp,
        people: people.map((p) => ({
          ...p,
          ticketCategoryId: p.ticketCategoryId || null,
          // A child gets a SUPERHERO BIB only: no phone, gender, size, T-shirt or bag (the route ignores them too).
          ...(isChild(p) ? { phone: "", gender: "", tshirtSize: "", kitTshirt: false, kitBag: false } : {}),
        })),
      }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    setSaving(false);
    if (!res || !res.ok) {
      setError(body.error ?? "Save failed: try again");
      return;
    }
    setResult(body as Result);
    router.refresh();
  }

  return (
    <>
      <Button
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        <Icon name="userPlus" size={16} />
        Other Registration
      </Button>

      <Drawer
        open={open}
        title="Other Registration"
        onClose={() => !saving && setOpen(false)}
        footer={
          result ? (
            <>
              <Button size="sm" onClick={reset} className="mr-auto">
                Register more
              </Button>
              <Button size="sm" variant="dark" onClick={() => setOpen(false)}>
                Done
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" onClick={() => setOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" form={formId} size="sm" variant="dark" disabled={saving}>
                {saving ? "Saving…" : `Register ${people.length} ${people.length === 1 ? "person" : "people"}`}
              </Button>
            </>
          )
        }
      >
        {result ? (
          <div className="flex flex-col gap-4">
            <Banner tone="info" title={`Registered ${result.people.length}`}>
              Booking {result.bookingCode ?? "—"}. {sendWhatsApp ? "Anyone with a phone gets the WhatsApp confirmation." : "No WhatsApp sent."}
            </Banner>
            {result.warnings.map((w) => (
              <Banner key={w} tone="note">
                {w}
              </Banner>
            ))}
            <ul className="divide-y divide-line-secondary text-14">
              {result.people.map((p, i) => (
                <li key={i} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{p.name}</span>
                  <span className="font-mono text-ink-secondary">{p.registrationCode ?? "—"}</span>
                  <span className="w-16 text-right font-mono font-semibold text-ink">{p.bib ?? "No BIB"}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <form id={formId} onSubmit={onSubmit} className="flex flex-col gap-4">
            <p className="text-14 text-ink-tertiary">
              For guests, crew and pacers. Every field is optional. Everyone on this form is one group with one booking code, gets a BIB from
              30001 up (when BIB is ticked; a child runner gets SUPERHERO), uses no race seat and is not a sale.
            </p>
            {error && <Banner tone="danger">{error}</Banner>}

            {people.map((p, i) => {
              const child = isChild(p);
              return (
                <fieldset key={i} className="grid grid-cols-1 gap-3 rounded-8 border border-line-secondary p-4">
                  <legend className="flex items-center gap-2 px-1 text-12 font-medium text-ink-secondary">
                    Person {i + 1}
                    {people.length > 1 && (
                      <button
                        type="button"
                        className="text-12 font-medium text-[#D92D20]"
                        onClick={() => setPeople((ps) => ps.filter((_, j) => j !== i))}
                      >
                        Remove
                      </button>
                    )}
                  </legend>
                  <TextField id={`${formId}-${i}-name`} label="Name" value={p.fullName} onChange={(e) => update(i, { fullName: e.target.value })} placeholder={`Guest ${i + 1}`} />
                  {child ? (
                    <TextField id={`${formId}-${i}-email`} label="Email" type="email" value={p.email} onChange={(e) => update(i, { email: e.target.value })} />
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <TextField
                        id={`${formId}-${i}-phone`}
                        label="Phone"
                        inputMode="numeric"
                        className="min-w-0"
                        value={p.phone}
                        onChange={(e) => update(i, { phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                        placeholder="10 digits"
                      />
                      <TextField id={`${formId}-${i}-email`} label="Email" type="email" className="min-w-0" value={p.email} onChange={(e) => update(i, { email: e.target.value })} />
                    </div>
                  )}
                  <div className={`grid grid-cols-1 gap-3 ${child ? "" : "sm:grid-cols-3"}`}>
                    <Native
                      id={`${formId}-${i}-cat`}
                      label="Race"
                      value={p.ticketCategoryId}
                      onChange={(v) => update(i, { ticketCategoryId: v })}
                      options={[{ value: "", label: "None (Other)" }, ...races.map((c) => ({ value: c.id, label: c.name }))]}
                    />
                    {!child && (
                      <>
                        <Native
                          id={`${formId}-${i}-gender`}
                          label="Gender"
                          value={p.gender}
                          onChange={(v) => update(i, { gender: v })}
                          options={[{ value: "", label: "—" }, ...GENDERS.map((g) => ({ value: g, label: g }))]}
                        />
                        <Native
                          id={`${formId}-${i}-size`}
                          label="T-shirt size"
                          value={p.tshirtSize}
                          onChange={(v) => update(i, { tshirtSize: v })}
                          options={[{ value: "", label: "No size" }, ...TSHIRT_SIZES.map((s) => ({ value: s, label: s }))]}
                        />
                      </>
                    )}
                  </div>
                  <div>
                    <FieldLabel label="Gets at the expo" />
                    <div className="flex flex-wrap gap-x-5 gap-y-2">
                      <Checkbox checked={p.kitBib} onChange={(v) => update(i, { kitBib: v })} label={child ? "SUPERHERO BIB" : "BIB"} />
                      {!child && (
                        <>
                          <Checkbox checked={p.kitTshirt} onChange={(v) => update(i, { kitTshirt: v })} label="T-shirt" />
                          <Checkbox checked={p.kitBag} onChange={(v) => update(i, { kitBag: v })} label="Kit bag" />
                        </>
                      )}
                    </div>
                    {child && <p className="mt-1 text-12 text-ink-tertiary">A child runner gets a SUPERHERO BIB only: no T-shirt, no kit bag.</p>}
                    {!child && p.kitTshirt && !p.tshirtSize && (
                      <p className="mt-1 text-12 text-on-tint-orange">No size: no T-shirt in the kit order.</p>
                    )}
                    {(child ? !p.kitBib : !p.kitBib && !p.kitTshirt && !p.kitBag) && (
                      <p className="mt-1 text-12 text-ink-tertiary">Nothing to collect: the desk can&apos;t make an order for them.</p>
                    )}
                  </div>
                  <TextArea
                    id={`${formId}-${i}-special`}
                    label="Special remark (for a super user)"
                    rows={2}
                    maxLength={500}
                    value={p.specialRemark}
                    onChange={(e) => update(i, { specialRemark: e.target.value })}
                    placeholder="Optional"
                  />
                  <TextArea
                    id={`${formId}-${i}-desk`}
                    label="Desk remark"
                    rows={2}
                    maxLength={500}
                    value={p.deskRemark}
                    onChange={(e) => update(i, { deskRemark: e.target.value })}
                    placeholder="Optional"
                  />
                </fieldset>
              );
            })}

            {people.length < 20 && (
              <Button type="button" size="sm" onClick={() => setPeople((ps) => [...ps, emptyPerson()])} className="self-start">
                <Icon name="plus" size={14} />
                Add another person
              </Button>
            )}
            <Checkbox checked={sendWhatsApp} onChange={setSendWhatsApp} label="Send WhatsApp confirmation (skipped for anyone without a phone)" />
          </form>
        )}
      </Drawer>
    </>
  );
}

/** Native select in the Dock input style (inside the drawer's scroll area, like the edit dialog). */
function Native({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="min-w-0">
      <FieldLabel label={label} htmlFor={id} />
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
