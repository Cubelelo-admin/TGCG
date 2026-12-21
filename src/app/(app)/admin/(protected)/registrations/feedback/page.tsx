import Link from "next/link";
import { requirePage } from "@/lib/admin-auth";
import { getAdminEvent } from "@/lib/admin-event";
import { loadFeedback, type FeedbackRow } from "@/lib/feedback";
import { FEEDBACK_RACES, FEEDBACK_RATINGS, type FeedbackRatingKey } from "@/lib/feedback-shared";
import { buttonClass, Card, EmptyState, Icon, KpiCard, KpiRow, PageHeader } from "@/components/ds";
import { ViewTitle } from "../../view-only";

/** A file download (CSV), not a page, so a plain <a>. */
const EXPORT_HREF = "/api/admin/feedback/export";
const TH = "bg-surface-tertiary px-3 py-2.5 text-left text-12 font-normal text-ink-tertiary shadow-[inset_0_-1px_0_#E5E7EB]";
const TD = "bg-white px-3 py-2.5 align-top text-ink";
const RACE_LABEL: Record<string, string> = Object.fromEntries(FEEDBACK_RACES.map((r) => [r.value, r.en]));
const SHORT: Record<FeedbackRatingKey, string> = {
  rate_overall: "Overall",
  rate_venue: "Venue",
  rate_breakfast: "Breakfast",
  rate_route: "Route",
  rate_bib_collection: "BIB collection",
  rate_water: "Water",
  rate_timing: "Timing",
};

function avg(rows: FeedbackRow[], key: FeedbackRatingKey) {
  const v = rows.map((r) => r[key]).filter((n): n is number => typeof n === "number");
  return v.length ? { mean: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null;
}

/**
 * Race feedback (0087) from the public Results and Gallery pages: average ratings, then every response, newest first.
 * Read only. Follows Registrations; with contact details off, names and mobiles are not even read.
 */
export default async function FeedbackPage() {
  const { readOnly, contact } = await requirePage("registrations");
  const { event } = await getAdminEvent();
  const header = (count?: number) => (
    <PageHeader
      title={<ViewTitle title={count === undefined ? "Race feedback" : `Race feedback (${count})`} readOnly={readOnly} />}
      subtitle="From the feedback form on the public Results and Gallery pages. One response per mobile number; a resend replaces it."
      actions={
        <>
          {count ? (
            <a href={EXPORT_HREF} className={buttonClass()}>
              <Icon name="download" size={16} />
              Download CSV
            </a>
          ) : null}
          <Link href="/admin/registrations" className={buttonClass()}>
            <Icon name="arrowLeft" size={16} />
            Registrations
          </Link>
        </>
      }
    />
  );
  if (!event) {
    return (
      <div>
        {header()}
        <Card>
          <EmptyState title="No active event found." />
        </Card>
      </div>
    );
  }

  const { rows, error } = await loadFeedback(event.id, contact);
  const ran = rows.filter((r) => r.race !== "did_not_run");

  return (
    <div>
      {header(rows.length)}
      {error ? (
        <Card>
          <EmptyState title="Couldn't load feedback. Has migration 0087 been applied?" />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState title="No feedback yet." />
        </Card>
      ) : (
        <>
          <KpiRow>
            <KpiCard label="Responses" value={String(rows.length)} />
            <KpiCard label="Couldn't run" value={String(rows.length - ran.length)} />
            {FEEDBACK_RATINGS.map((r) => {
              const a = avg(ran, r.key);
              return <KpiCard key={r.key} label={`${SHORT[r.key]} (of 5)`} value={a ? `${a.mean.toFixed(1)} · ${a.n}` : "—"} />;
            })}
          </KpiRow>

          <div className="relative mt-4 max-h-[75vh] overflow-auto rounded-8 border border-line">
            <table className="w-full border-collapse text-12" style={{ minWidth: 1300 }}>
              <thead className="sticky top-0 z-[2]">
                <tr>
                  <th className={TH}>Sent</th>
                  <th className={TH}>Runner</th>
                  <th className={TH}>Race</th>
                  {FEEDBACK_RATINGS.map((r) => (
                    <th key={r.key} className={TH}>
                      {SHORT[r.key]}
                    </th>
                  ))}
                  <th className={TH}>Best thing</th>
                  <th className={TH}>Next time</th>
                  <th className={TH}>Couldn&apos;t run because</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className={`${TD} whitespace-nowrap text-ink-secondary`}>
                      {new Date(r.updated_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className={TD}>
                      {contact && <span className="block text-14 font-medium">{r.name}</span>}
                      <span className="block text-ink-tertiary">
                        {[contact ? r.phone : null, r.bib ? `BIB ${r.bib}` : null].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>{RACE_LABEL[r.race] ?? r.race}</td>
                    {FEEDBACK_RATINGS.map((x) => (
                      <td key={x.key} className={`${TD} text-center font-mono text-14`}>
                        {r[x.key] ?? "—"}
                      </td>
                    ))}
                    <td className={`${TD} max-w-[240px] whitespace-pre-wrap break-words`}>{r.best_thing ?? "—"}</td>
                    <td className={`${TD} max-w-[240px] whitespace-pre-wrap break-words`}>{r.next_time ?? "—"}</td>
                    <td className={`${TD} max-w-[240px] whitespace-pre-wrap break-words`}>{r.could_not_attend ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
