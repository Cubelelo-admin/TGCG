import Link from "next/link";
import { BarChart, Card, CHART_CATEGORICAL, EmptyState, Icon, KpiCard, StatusPill, type BarDatum } from "@/components/ds";
import type { ExpoDeskRow, ExpoOverview } from "@/lib/expo-page";
import { PlainTable, TD } from "../inventory/ui";

const BAR = CHART_CATEGORICAL[0];
/** The current hour's bar: the same blue, lighter (still filling). */
const BAR_NOW = "#9EC5F8";

const n = (v: number) => v.toLocaleString("en-IN");
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
/** 6.8 → "6.8 min", 14.2 → "14 min"; null → "—". */
const mins = (m: number | null) => (m === null ? "—" : `${m < 10 ? m : Math.round(m)} min`);
const hh = (h: number) => String(h).padStart(2, "0");

/**
 * Overview (spec 4.1): today's figures, collections per hour, what is still open before the expo, the desks and the
 * race categories. Server-rendered, links only. Counts, codes and categories: no runner names or mobiles.
 */
export default function OverviewTab({ o }: { o: ExpoOverview }) {
  const toCollect = Math.max(0, o.runners - o.collected);
  const bars: BarDatum[] = o.perHour.map((p) => ({
    label: `${hh(p.hour)}:00`,
    value: p.runners,
    caption: p.hour === o.nowHour ? "This hour so far" : undefined,
    color: p.hour === o.nowHour ? BAR_NOW : BAR,
  }));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone="bordered" label="Expo runners (paid)" value={n(o.runners)} caption={`${n(o.heroes)} SUPERHERO runners included`} />
        <KpiCard
          tone="green"
          label="Collected"
          value={n(o.collected)}
          caption={`${pct(o.collected, o.runners)}% · ${n(o.collectedLastHour)} in the last hour`}
        />
        <KpiCard tone="bordered" label="Still to collect" value={n(toCollect)} caption={`${pct(toCollect, o.runners)}% of expo runners`} />
        <KpiCard
          tone="orange"
          label="Open orders"
          value={n(o.picking + o.ready)}
          caption={`${n(o.picking)} being picked · ${n(o.ready)} ready at desks`}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card title="Collections per hour" className="lg:col-span-8">
          <p className="-mt-3 mb-3 text-12 text-ink-tertiary">
            Runners handed a kit today, India time.{" "}
            {o.avgToHandoverMin === null
              ? "No handovers yet today."
              : `Average pass to handover today: ${mins(o.avgToHandoverMin)}.`}
          </p>
          <BarChart data={bars} ariaLabel="Runners handed a kit per hour today" />
          {o.nowHour !== null && (
            <p className="mt-3 text-12 text-ink-tertiary">
              <span aria-hidden="true" className="mr-1.5 inline-block size-2.5 rounded-[2px] align-[-1px]" style={{ background: BAR_NOW }} />
              This hour so far
            </p>
          )}
        </Card>

        <Card
          title="Ready for the expo"
          className="lg:col-span-4"
          actions={
            o.checks.length > 0 ? (
              <span className="rounded-full bg-tint-orange px-[7px] py-px text-[11px] font-semibold text-on-tint-orange">
                {o.checks.length} open
              </span>
            ) : undefined
          }
        >
          {o.checks.length > 0 ? (
            <>
              <p className="-mt-3 mb-2 text-12 text-ink-tertiary">Only what is still open. Each line opens where it is fixed.</p>
              <ul className="flex flex-col">
                {o.checks.map((c) => (
                  <li key={c.key} className="border-t border-line-secondary">
                    <Link href={c.href} className="group flex items-start gap-2.5 py-2.5 text-ink">
                      <span
                        aria-hidden="true"
                        className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-tint-orange text-12 font-semibold text-on-tint-orange"
                      >
                        !
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-14 font-medium group-hover:underline group-hover:underline-offset-2">{c.title}</span>
                        <span className="block text-12 text-on-tint-orange">{c.text}</span>
                      </span>
                      <Icon name="chevronRight" size={16} className="mt-0.5 shrink-0 text-ink-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
              <span aria-hidden="true" className="flex size-10 items-center justify-center rounded-full bg-tint-green text-on-tint-green">
                <Icon name="check" size={20} />
              </span>
              <p className="text-16 font-semibold text-ink">All set up</p>
              <p className="text-12 text-ink-tertiary">
                Stock, kits, desks, volunteers, floor stock, remarks and special tasks are all ready.
              </p>
            </div>
          )}
        </Card>
      </div>

      <Desks desks={o.desks} holesPerDesk={o.holesPerDesk} avg={o.avgToHandoverMin} />

      <Card
        title="By race category"
        actions={<span className="text-12 text-ink-tertiary">Expo runners only · corporate runners are on Corporate</span>}
      >
        {o.categories.length === 0 ? (
          <EmptyState title="No paid expo runners yet." />
        ) : (
          <PlainTable head={["Category", "Expo runners", "Collected", "To collect", "Progress"]} right={[1, 2, 3]} min={560}>
            {o.categories.map((c) => {
              const p = pct(c.collected, c.runners);
              return (
                <tr key={c.name}>
                  <th scope="row" className={`${TD} text-left font-medium`}>
                    {c.name}
                  </th>
                  <td className={`${TD} text-right tabular-nums`}>{n(c.runners)}</td>
                  <td className={`${TD} text-right tabular-nums`}>{n(c.collected)}</td>
                  <td className={`${TD} text-right tabular-nums`}>{n(Math.max(0, c.runners - c.collected))}</td>
                  <td className={`${TD} w-[28%]`}>
                    <div className="flex items-center gap-2">
                      <span className="h-2 flex-1 overflow-hidden rounded-4 bg-surface-tertiary">
                        <span className="block h-full bg-[#079455]" style={{ width: `${p}%` }} />
                      </span>
                      <span className="w-9 text-right text-12 tabular-nums text-ink-tertiary">{p}%</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </PlainTable>
        )}
      </Card>
    </div>
  );
}

function Desks({ desks, holesPerDesk, avg }: { desks: ExpoDeskRow[]; holesPerDesk: number | null; avg: number | null }) {
  const setUp = (
    <Link href="/admin/inventory?tab=desks" className="text-12 text-link hover:underline">
      Set up on Inventory → Desks{holesPerDesk !== null ? ` · ${holesPerDesk} pigeonholes each` : ""}
    </Link>
  );
  if (desks.length === 0) {
    return (
      <Card title="Desks" actions={setUp}>
        <EmptyState title="No desks set up." />
      </Card>
    );
  }
  const sum = (f: (d: ExpoDeskRow) => number) => desks.reduce((a, d) => a + f(d), 0);
  const total = {
    on: sum((d) => d.volunteersOn),
    used: sum((d) => d.holesUsed),
    holes: sum((d) => d.holesTotal),
    picking: sum((d) => d.picking),
    ready: sum((d) => d.ready),
    handed: sum((d) => d.handedToday),
  };
  const R = `${TD} text-right tabular-nums`;
  return (
    <Card title="Desks" actions={setUp}>
      <PlainTable
        head={["Desk", "Volunteers on", "Pigeonholes in use", "Being picked", "Ready", "Handed over today", "Pass to handover", "Kit stack"]}
        right={[2, 3, 4, 5, 6]}
        min={820}
      >
        {desks.map((d) => {
          const full = d.holesTotal > 0 && d.holesUsed >= d.holesTotal;
          return (
            <tr key={d.station}>
              <th scope="row" className={`${TD} text-left font-semibold`}>
                {d.station}
              </th>
              <td className={`${TD} tabular-nums`}>{d.volunteersOn}</td>
              <td className={R}>
                {full ? (
                  <span className="font-medium text-on-tint-orange">
                    {d.holesUsed} of {d.holesTotal} · full
                  </span>
                ) : (
                  `${d.holesUsed} of ${d.holesTotal}`
                )}
              </td>
              <td className={R}>{n(d.picking)}</td>
              <td className={R}>{n(d.ready)}</td>
              <td className={R}>{n(d.handedToday)}</td>
              <td className={R}>{mins(d.avgToHandoverMin)}</td>
              <td className={TD}>
                {d.bagBox === null ? (
                  <span className="text-ink-muted">—</span>
                ) : d.bagBox.low ? (
                  <StatusPill tone="warning">
                    {d.bagBox.code} · {d.bagBox.count} of {d.bagBox.cap} · low
                  </StatusPill>
                ) : (
                  `${d.bagBox.code} · ${d.bagBox.count} of ${d.bagBox.cap}`
                )}
              </td>
            </tr>
          );
        })}
        <tr className="border-t border-line">
          <th scope="row" className={`${TD} text-left font-medium`}>
            All
          </th>
          <td className={`${TD} tabular-nums`}>{total.on}</td>
          <td className={R}>
            {total.used} of {total.holes}
          </td>
          <td className={R}>{n(total.picking)}</td>
          <td className={R}>{n(total.ready)}</td>
          <td className={`${R} font-semibold`}>{n(total.handed)}</td>
          <td className={R}>{mins(avg)}</td>
          <td className={TD} />
        </tr>
      </PlainTable>
    </Card>
  );
}
