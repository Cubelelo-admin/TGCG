import type { ReactNode } from "react";
import Link from "next/link";
import Form from "next/form";
import { Icon, SearchInput, buttonClass } from "@/components/ds";
import { fmt, type CorpOrder } from "@/lib/corporate-shared";
import type { OpenShort } from "@/lib/corporate-page";

/*
 * Small pieces the Corporate page's tabs share (server and client safe: no hooks). The bar, the status words and the
 * boxes words are the old Kit page's, moved.
 */

export const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** "Packing", "Ready in ZA-3, ZA-4", "Handed over", "Cancelled". */
export function orderStatusText(o: Pick<CorpOrder, "status" | "zones">) {
  if (o.status === "ready") return o.zones.length ? `Ready in ${o.zones.join(", ")}` : "Ready";
  if (o.status === "picking") return "Packing";
  return o.status === "fulfilled" ? "Handed over" : "Cancelled";
}

/** "No box yet", "3 of 5 boxes dropped", "… · 3 of 5 handed over", "5 boxes handed over". */
export function boxesText(b: CorpOrder["boxes"]) {
  if (b.total === 0) return "No box yet";
  if (b.handedOver >= b.total) return `${plural(b.total, "box", "boxes")} handed over`;
  const out = `${fmt(b.dropped)} of ${plural(b.total, "box", "boxes")} dropped`;
  return b.handedOver > 0 ? `${out} · ${fmt(b.handedOver)} of ${fmt(b.total)} handed over` : out;
}

export const IST = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

/** Packed (grey) with dropped (green) inside it, out of due. */
export function Bar({ due, packed, dropped }: { due: number; packed: number; dropped: number }) {
  const pct = (n: number) => `${due > 0 ? Math.min(100, Math.round((n / due) * 100)) : 0}%`;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={due}
      aria-valuenow={packed}
      className="relative h-2 w-full overflow-hidden rounded-full bg-surface-tertiary"
    >
      <div className="absolute inset-y-0 left-0 rounded-full bg-[#98A2B3]" style={{ width: pct(packed) }} />
      <div className="absolute inset-y-0 left-0 rounded-full bg-[#079455]" style={{ width: pct(dropped) }} />
    </div>
  );
}

/** The orange open-shorts banner, with an optional link to Orders. */
export function ShortsBanner({ shorts, href }: { shorts: OpenShort[]; href?: string }) {
  if (shorts.length === 0) return null;
  return (
    <div role="alert" className="flex flex-wrap items-start gap-3 rounded-8 bg-tint-orange px-4 py-3 text-14 font-medium text-on-tint-orange">
      <Icon name="warning" size={20} className="mt-px shrink-0" />
      <p className="min-w-0 flex-1">
        {plural(shorts.length, "open short")}: {shorts.map((s) => `${s.company} ${s.what}`).join(" · ")}
      </p>
      {href && (
        <Link href={href} className="underline underline-offset-2">
          Open in Orders
        </Link>
      )}
    </div>
  );
}

/** The look of Dock's SegmentedControl (md), as links: the value lives in the URL (as Expo's Orders filters). */
export function SegmentLinks({
  label,
  items,
}: {
  label: string;
  items: { key: string; label: string; count: number; href: string; on: boolean }[];
}) {
  return (
    <nav aria-label={label} className="inline-flex flex-wrap items-center gap-0.5 rounded-6 border border-line bg-white p-0.5">
      {items.map((s) => (
        <Link
          key={s.key}
          href={s.href}
          scroll={false}
          aria-current={s.on ? "true" : undefined}
          className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-4 px-3 text-14 font-medium ${
            s.on ? "bg-line-secondary text-ink" : "text-ink-muted hover:bg-surface-secondary hover:text-ink"
          }`}
        >
          {s.label}
          <span className="tabular-nums text-ink-tertiary">{fmt(s.count)}</span>
        </Link>
      ))}
    </nav>
  );
}

/** A GET search on /admin/corporate: the tab and the kept params as hidden fields; Enter submits. */
export function SearchForm({ q, placeholder, keep }: { q: string; placeholder: string; keep: Record<string, string | null | undefined> }) {
  return (
    <Form action="/admin/corporate" className="min-w-[220px] flex-[1_1_260px]" role="search">
      {Object.entries(keep).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      {/* Keyed on the search, so a link that changes it (or clears it) shows the new one. */}
      <SearchInput key={q} name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} />
    </Form>
  );
}

export function PageLink({ href, children }: { href: string | null; children: string }) {
  if (!href) {
    return (
      <span aria-disabled="true" className={buttonClass({ size: "sm", className: "pointer-events-none opacity-50" })}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} scroll={false} className={buttonClass({ size: "sm" })}>
      {children}
    </Link>
  );
}

/** The row link that opens a panel (a code, a company, a time). */
export function OpenLink({ href, selected, children }: { href: string; selected: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={selected ? "true" : undefined}
      className="text-left font-semibold text-link underline decoration-dashed underline-offset-4 hover:text-ink"
    >
      {children}
    </Link>
  );
}

/** A panel's section: a hairline above, a small grey heading. */
export function Section({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-line-secondary pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-12 font-medium text-ink-tertiary">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

/** The panel's close (×) link. */
export function CloseLink({ href }: { href: string }) {
  return (
    <Link href={href} scroll={false} aria-label="Close" className="flex size-8 items-center justify-center rounded-6 text-ink-muted hover:bg-surface-secondary hover:text-ink">
      <Icon name="close" size={16} />
    </Link>
  );
}

/** The order's handover summary PDF (17 Dec): open it, or download it. The link needs no sign-in (it is signed). */
export function SummaryLink({ url }: { url: string }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-14">
      <Icon name="file" size={16} className="text-ink-tertiary" />
      <a href={url} target="_blank" rel="noreferrer" className="text-link underline decoration-dashed underline-offset-4">
        Handover summary (PDF)
      </a>
      <a href={`${url}?download=1`} className={buttonClass({ size: "sm", className: "ml-auto" })}>
        <Icon name="download" size={14} />
        Download
      </a>
    </p>
  );
}
