"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, EmptyState, Icon, SearchInput, SegmentedControl, StatusPill, type SegmentOption } from "@/components/ds";
import { orderText, type SupportRunner } from "@/lib/support-shared";
import { ResultBanner, type Banner as ResultBannerState } from "../../kit/ScanInput";
import { postExpo } from "../../kit/expo-client";
import SpecialTasksPanel from "../../kit/SpecialTasksPanel";
import { expoHref, type ViewKey } from "../tabs";
import ExceptionLog, { type ExceptionLogRow } from "./ExceptionLog";
import RemarksList from "./RemarksList";
import SupportRunnerCard from "./SupportRunnerCard";
import { splitClasses, useRevealCard } from "./split";

export type SupportView = ViewKey;

/**
 * The support desk (0051; Expo → Support since 10 Dec, docs/expo-page-design.md section 4.3). Search first: a runner by
 * name, mobile or BIB number (a pass code still finds them), the card on the right. Remarks: the desk remarks, set by
 * admins in Registrations and closed here. On the admin page also Special tasks and Recent changes, the view in the URL
 * (?tab=support&view=…); on /v (super users) Search and Remarks only, in state, the card under the list.
 * isAdmin false: mobiles masked by the server, no Registrations link. The support desk never hands a kit over: every
 * runner goes through a desk (Resend QR link, Print QR instead).
 */
export default function SupportDesk({
  eventId,
  isAdmin = true,
  surface = "admin",
  view,
  counts,
  log,
  me = "",
  readOnly = false,
  registrationsLink = true,
}: {
  eventId: string;
  isAdmin?: boolean;
  /** View on the Support desk (0058): every view without its writes. */
  readOnly?: boolean;
  /** The runner card's "Open in Registrations" (the level opens Registrations). */
  registrationsLink?: boolean;
  /** "admin": four views, the view in the URL (?tab=support&view=…). "volunteer" (/v): Search and Remarks, in state. */
  surface?: "admin" | "volunteer";
  /** Admin: the view from the URL. */
  view?: SupportView;
  counts?: { remarks: number; special: number };
  /** Admin: Recent changes. */
  log?: ExceptionLogRow[];
  /** Admin: SpecialTasksPanel's `me`. */
  me?: string;
}) {
  const router = useRouter();
  const admin = surface === "admin";
  // The view shows at once on a click; the URL follows (router.replace), and a link that changes the URL's view wins.
  const [current, setCurrent] = useState<SupportView>(view ?? "search");
  const [urlView, setUrlView] = useState(view);
  if (view !== urlView) {
    setUrlView(view);
    if (view) setCurrent(view);
  }
  const [banner, setBanner] = useState<ResultBannerState>(null);

  function show(ok: boolean, text: string) {
    setBanner({ ok, text });
    // The switch's counts and Recent changes come from the server.
    if (ok && admin) router.refresh();
  }

  function pick(v: SupportView) {
    setCurrent(v);
    setBanner(null);
    if (admin) router.replace(expoHref("support", { view: v }), { scroll: false });
  }

  const n = (k: number | undefined) => (k ? ` · ${k}` : "");
  const options: SegmentOption<SupportView>[] = admin
    ? [
        { value: "search", label: "Search" },
        { value: "remarks", label: `Remarks${n(counts?.remarks)}` },
        { value: "special", label: `Special tasks${n(counts?.special)}` },
        { value: "log", label: "Recent changes" },
      ]
    : [
        { value: "search", label: "Search" },
        { value: "remarks", label: "Remarks" },
      ];
  const shown: SupportView = admin || current === "search" || current === "remarks" ? current : "search";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl ariaLabel="Support desk" size="md" options={options} value={shown} onChange={pick} />
        </div>
        {admin && (
          <p className="text-14 text-ink-tertiary">
            Admins and super users. Super users see mobiles masked. Every change is logged with who made it.
          </p>
        )}
      </div>

      <ResultBanner banner={banner} />

      {shown === "search" && (
        <SearchView
          eventId={eventId}
          isAdmin={isAdmin}
          stacked={!admin}
          onBanner={show}
          readOnly={readOnly}
          registrationsLink={registrationsLink}
        />
      )}
      {shown === "remarks" && (
        <RemarksList
          eventId={eventId}
          isAdmin={isAdmin}
          stacked={!admin}
          onBanner={show}
          readOnly={readOnly}
          registrationsLink={registrationsLink}
        />
      )}
      {shown === "special" && <SpecialTasksPanel eventId={eventId} me={me} isAdmin={isAdmin} readOnly={readOnly} />}
      {shown === "log" && (
        <Card title="Recent changes and rejected scans">
          <ExceptionLog rows={log ?? []} />
        </Card>
      )}
    </div>
  );
}

/** Search: rows on the left, the picked runner's card on the right (stacked under the list on /v and phones). */
function SearchView({
  eventId,
  isAdmin,
  stacked,
  onBanner,
  readOnly,
  registrationsLink,
}: {
  eventId: string;
  isAdmin: boolean;
  stacked: boolean;
  onBanner: (ok: boolean, message: string) => void;
  readOnly: boolean;
  registrationsLink: boolean;
}) {
  const [term, setTerm] = useState("");
  // The term the shown results answer: after a change, the same search runs again.
  const [asked, setAsked] = useState("");
  const [runners, setRunners] = useState<SupportRunner[] | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cardRef = useRevealCard<HTMLDivElement>(pickedId, stacked);
  const cls = splitClasses(stacked);

  /** keep: the runner picked before stays picked (after a change); a new search picks its only result, if one. */
  async function search(t: string, keep: boolean) {
    const q = t.trim();
    if (q.length < 2) return;
    setBusy(true);
    const res = await postExpo<{ runners?: SupportRunner[] }>({ action: "support-search", eventId, term: q });
    setBusy(false);
    if (!res.ok) return onBanner(false, res.message ?? "Search failed");
    const list = res.runners ?? [];
    setAsked(q);
    setRunners(list);
    if (!keep) setPickedId(list.length === 1 ? list[0].registrationId : null);
  }

  const picked = runners?.find((r) => r.registrationId === pickedId) ?? null;

  return (
    <div className={cls.grid}>
      <div className={cls.list}>
        <Card>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void search(term, false);
            }}
            className="flex flex-wrap gap-2"
          >
            <SearchInput
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              autoFocus
              placeholder="Name, mobile or BIB number"
              aria-label="Search runners"
              className="min-w-[220px] flex-1"
            />
            <Button variant="dark" disabled={busy || term.trim().length < 2}>
              <Icon name="search" size={16} />
              Search
            </Button>
          </form>
        </Card>

        {runners === null && (
          <Card>
            <EmptyState title="Search by name, mobile or BIB number: a lost pass, an unpaid runner, a kit to change." />
          </Card>
        )}
        {runners?.length === 0 && (
          <Card>
            <EmptyState title="No runner found." />
          </Card>
        )}
        {runners && runners.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label="Runners found">
            {runners.map((r) => (
              <li key={r.registrationId}>
                <button
                  type="button"
                  onClick={() => setPickedId(r.registrationId)}
                  aria-pressed={r.registrationId === pickedId}
                  className={`w-full rounded-12 border bg-white p-3.5 text-left hover:bg-surface-tertiary ${
                    r.registrationId === pickedId ? "border-dark" : "border-line-secondary"
                  }`}
                >
                  <ResultRow r={r} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div ref={cardRef} className={cls.card}>
        {picked ? (
          <SupportRunnerCard
            key={picked.registrationId}
            eventId={eventId}
            runner={picked}
            isAdmin={isAdmin}
            readOnly={readOnly}
            registrationsLink={registrationsLink}
            onDone={(ok, message) => {
              onBanner(ok, message);
              void search(asked, true);
            }}
          />
        ) : (
          runners &&
          runners.length > 1 &&
          !stacked && (
            <div className="hidden lg:block">
              <Card>
                <EmptyState title="Pick a runner to see their card." />
              </Card>
            </div>
          )
        )}
      </div>
    </div>
  );
}

function ResultRow({ r }: { r: SupportRunner }) {
  const paid = r.paymentStatus === "paid";
  const corporate = r.channel === "corporate";
  const order = !corporate ? r.openOrder : null;
  return (
    <>
      <span className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-16 font-semibold text-ink">{r.name}</span>
        <span className="text-14 text-ink-tertiary">{r.bib ? `BIB ${r.bib}` : "no BIB"}</span>
      </span>
      <span className="mt-1 flex flex-wrap items-center gap-2 text-14 text-ink-tertiary">
        {r.category}
        <StatusPill tone={paid ? "active" : "expired"}>{paid ? "Paid" : r.paymentStatus}</StatusPill>
        <StatusPill tone={corporate ? "warning" : "pending"}>{corporate ? "Corporate" : "Expo"}</StatusPill>
        {order && <StatusPill tone="info">{orderText(order)}</StatusPill>}
      </span>
    </>
  );
}
