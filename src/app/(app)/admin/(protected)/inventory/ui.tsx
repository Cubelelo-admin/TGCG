import type { ReactNode } from "react";
import { Card, EmptyState } from "@/components/ds";

export const NEED_0046 = "Run migration 0046 first: the inventory tables aren't in the database yet.";
export const NEED_0050 = "Run migration 0050 first: the Retail need isn't in the database yet.";

/** A tab whose tables aren't in the database yet. */
export function NotReady({ title = NEED_0046 }: { title?: string }) {
  return (
    <Card>
      <EmptyState title={title} />
    </Card>
  );
}

/** A body cell's padding (PlainTable rows). */
export const TD = "py-2.5 pr-3 align-middle last:pr-0";

/**
 * A plain table: the head cells, then the rows (each <tr> with TD cells). Columns in `right` are right-aligned.
 * `scroll`: a long list scrolls inside the card, the head stays put. `min`: the width below which it scrolls sideways.
 */
export function PlainTable({
  head,
  right = [],
  scroll = false,
  min = 480,
  children,
}: {
  head: string[];
  right?: number[];
  scroll?: boolean;
  min?: number;
  children: ReactNode;
}) {
  return (
    <div className={`overflow-x-auto ${scroll ? "max-h-[560px] overflow-y-auto" : ""}`}>
      <table className="w-full text-left text-14" style={{ minWidth: min }}>
        <thead className="sticky top-0 bg-white">
          <tr className="border-b border-line text-12 text-ink-tertiary">
            {head.map((h, i) => (
              <th key={`${i}-${h}`} className={`py-2 pr-3 font-medium last:pr-0 ${right.includes(i) ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-secondary">{children}</tbody>
      </table>
    </div>
  );
}
