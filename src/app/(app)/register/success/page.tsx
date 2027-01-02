import { cache } from "react";
import type { Metadata } from "next";
import QRCode from "qrcode";
import { createServiceClient } from "@/lib/supabase/server";
import { getWaGroupLinks } from "@/lib/app-settings";
import { DEFAULT_EVENT_SLUG, getEventProfile, type EventProfile } from "@/lib/event-profiles";
import TicketView, { type TicketData } from "./TicketView";
import ActionButtons from "./ActionButtons";

/**
 * The booking's own event in the title and description; the (app) layout's are TGCG 2026's, which that event keeps
 * (as does a link with no booking behind it). Worded for every state of the page: paid, processing or cancelled.
 */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ group?: string }> }): Promise<Metadata> {
  const { group: groupId } = await searchParams;
  const slug = groupId ? (await getGroupSummary(groupId))?.event_slug : null;
  if (!slug || slug === DEFAULT_EVENT_SLUG) return {};

  const { fullName, dateTimeLine, venueShort } = getEventProfile(slug);
  return {
    title: `Your booking | ${fullName}`,
    description: `Your booking for ${fullName}: ${dateTimeLine}, ${venueShort}.`,
  };
}

export default async function RegisterSuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string }>;
}) {
  const { group: groupId } = await searchParams;
  const group = groupId ? await getGroupSummary(groupId) : null;

  // Refunded / cancelled attendees and deleted ones (registrations_deleted, 0036) show a
  // "Registration cancelled" card instead of a ticket; everyone else as before.
  const live = group ? group.attendees.filter((a) => !CANCELLED_STATUSES.includes(a.payment_status)) : [];
  const cancelled: CancelledAttendee[] = group
    ? [
        ...group.attendees
          .filter((a) => CANCELLED_STATUSES.includes(a.payment_status))
          .map((a) => ({ fullName: a.full_name, categoryName: a.ticket_categories?.name ?? null, cancelledAt: null })),
        ...group.deleted,
      ]
    : [];
  const allPaid = live.length > 0 && live.every((a) => a.payment_status === "paid");

  return (
    <main className="bg-white px-6 py-16">
      <div className="mx-auto max-w-lg">
        {group && live.length === 0 && cancelled.length > 0 ? (
          <div className="text-center">
            <h1 className="text-2xl font-bold text-[#111827]">Registration cancelled</h1>
            <p className="mt-2 text-[#6b7280]">
              {cancelled.length === 1 ? "This registration has" : "These registrations have"} been cancelled, so there is no ticket to show.
            </p>
          </div>
        ) : group && allPaid ? (
          <GroupTicket group={{ ...group, attendees: live }} />
        ) : group && live.length > 0 ? (
          <div className="text-center">
            <h1 className="text-2xl font-bold text-[#111827]">Payment processing</h1>
            <p className="mt-2 text-[#6b7280]">
              We&apos;re confirming your payment for {live.length} attendee
              {live.length === 1 ? "" : "s"} — this can take a minute. If your
              payment was deducted, your spot is secured; refresh this page shortly
              or check your email.
            </p>
          </div>
        ) : (
          <div className="text-center">
            <h1 className="text-2xl font-bold text-[#111827]">Registration not found</h1>
            <p className="mt-2 text-[#6b7280]">
              If you completed a payment, check your email for confirmation.
            </p>
          </div>
        )}
        {cancelled.length > 0 && <CancelledCards people={cancelled} />}
      </div>
    </main>
  );
}

const CANCELLED_STATUSES = ["refunded", "cancelled"];

type CancelledAttendee = { fullName: string; categoryName: string | null; cancelledAt: string | null };

/** One grey card per cancelled attendee: who, which race, when (known for deleted registrations). */
function CancelledCards({ people }: { people: CancelledAttendee[] }) {
  return (
    <ul className="mt-6 flex flex-col gap-3">
      {people.map((p, i) => (
        <li key={i} className="rounded-xl border border-[#e5e7eb] bg-[#f9fafb] px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#6b7280]">Registration cancelled</p>
          <p className="mt-1 text-lg font-semibold text-[#111827]">{p.fullName}</p>
          <p className="text-sm text-[#4b5563]">
            {[
              p.categoryName,
              p.cancelledAt
                ? `cancelled on ${new Date(p.cancelledAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="mt-2 text-sm text-[#6b7280]">This ticket is no longer valid. If you think this is a mistake, contact the LetsRun team.</p>
        </li>
      ))}
    </ul>
  );
}

async function GroupTicket({ group }: { group: GroupSummary }) {
  const profile: EventProfile = getEventProfile(group.event_slug);
  const tickets: TicketData[] = await Promise.all(
    group.attendees
      .filter((a): a is AttendeeSummary & { registration_code: string } => Boolean(a.registration_code))
      .map(async (attendee) => ({
        fullName: attendee.full_name,
        categoryName: attendee.ticket_categories?.name ?? profile.shortName,
        registrationCode: attendee.registration_code,
        bibNumber: attendee.bib_number,
        tshirtSize: attendee.tshirt_size,
        qrDataUrl: await QRCode.toDataURL(attendee.registration_code, {
          margin: 1,
          width: 320,
          color: { dark: "#111827", light: "#ffffff" },
        }),
        venueText: profile.venueShort,
        logo: profile.ticketLogo,
        eventDate: profile.ticketDate,
      }))
  );

  // WhatsApp groups are configured once, for TGCG 2026, under Admin →
  // Configuration — other events hide them until they get their own. The race
  // booklet link is per event (profile.raceBookletHref).
  const waGroupLinks = profile.showWaGroups
    ? await getWaGroupLinks()
    : { group4221: null, group10: null, group6: null };

  return (
    <div>
      <ActionButtons
        waGroupLinks={waGroupLinks}
        raceBookletHref={profile.raceBookletHref}
        raceReadyHref={profile.raceReadyHref}
        bibCollection={profile.bibCollection}
      />

      <div className="mt-6">
        <TicketView tickets={tickets} />
      </div>

      <p className="mt-6 text-center text-xs text-[#9ca3af]">
        *T-Shirt allotment subject to size availability.
      </p>
    </div>
  );
}

type AttendeeSummary = {
  full_name: string;
  amount_inr: number;
  payment_status: string;
  registration_code: string | null;
  bib_number: string | null;
  tshirt_size: string | null;
  ticket_categories: { name: string } | null;
};

type GroupSummary = {
  event_slug: string | null;
  organizer_email: string | null;
  attendees: AttendeeSummary[];
  /** Attendees an admin deleted (registrations_deleted, 0036), found by the booking code. */
  deleted: CancelledAttendee[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** cache(): generateMetadata and the page share one lookup per request. */
const getGroupSummary = cache(async (groupParam: string): Promise<GroupSummary | null> => {
  const supabase = createServiceClient();

  // The link in this URL comes from two sources: the browser redirects here
  // right after payment using the raw registration_groups.id (a uuid, known
  // before payment completes); the WhatsApp/email confirmations link here
  // using the friendlier booking_code (e.g. "TGCG-G-0007") assigned once
  // payment is confirmed. Match whichever shape was given rather than
  // querying a uuid column with a non-uuid literal (which Postgres rejects).
  const column = UUID_RE.test(groupParam) ? "id" : "booking_code";

  const { data: group } = await supabase
    .from("registration_groups")
    .select("id, organizer_email, booking_code, events(slug)")
    .eq(column, groupParam)
    .maybeSingle();

  // The group row can be gone (removed after its last runner was deleted): the archive still knows them, by
  // the booking code or by the group id kept in the snapshot.
  if (!group) {
    const deleted = await findDeleted(column === "id" ? { groupId: groupParam } : { bookingCode: groupParam });
    return deleted.length ? { event_slug: null, organizer_email: null, attendees: [], deleted } : null;
  }

  const { data: attendees } = await supabase
    .from("registrations")
    .select(
      "full_name, amount_inr, payment_status, registration_code, bib_number, tshirt_size, ticket_categories(name)"
    )
    .eq("group_id", group.id)
    .order("created_at", { ascending: true });

  const eventJoin = group.events as unknown as { slug: string } | null;

  return {
    event_slug: eventJoin?.slug ?? null,
    organizer_email: group.organizer_email,
    attendees: (attendees ?? []) as unknown as AttendeeSummary[],
    // An unpaid booking has no booking code yet, so also match the group id kept in the snapshot.
    deleted: await findDeleted({ groupId: group.id, bookingCode: group.booking_code }),
  };
});

/** Deleted attendees (registrations_deleted, 0036) of one booking, matched by booking code and/or group id. */
async function findDeleted({ groupId, bookingCode }: { groupId?: string; bookingCode?: string | null }): Promise<CancelledAttendee[]> {
  const supabase = createServiceClient();
  const query = () => supabase.from("registrations_deleted").select("id, full_name, category_name, deleted_at");
  type Row = { id: string; full_name: string; category_name: string | null; deleted_at: string };
  const [byGroup, byCode] = await Promise.all([
    groupId ? query().eq("snapshot->registration->>group_id", groupId) : null,
    bookingCode ? query().eq("booking_code", bookingCode) : null,
  ]);
  const rows = new Map<string, Row>();
  for (const r of [...((byGroup?.data ?? []) as Row[]), ...((byCode?.data ?? []) as Row[])]) rows.set(r.id, r);
  return [...rows.values()]
    .sort((a, b) => a.deleted_at.localeCompare(b.deleted_at))
    .map((d) => ({ fullName: d.full_name, categoryName: d.category_name, cancelledAt: d.deleted_at }));
}
