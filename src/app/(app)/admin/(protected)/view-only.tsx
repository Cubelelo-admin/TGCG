import type { ReactNode } from "react";
import { StatusPill } from "@/components/ds";

/** A page title with the grey "View only" pill beside it when the level can only read the page (spec 4.3). */
export function ViewTitle({ title, readOnly }: { title: ReactNode; readOnly: boolean }) {
  if (!readOnly) return <>{title}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {title}
      <StatusPill tone="pending">View only</StatusPill>
    </span>
  );
}
