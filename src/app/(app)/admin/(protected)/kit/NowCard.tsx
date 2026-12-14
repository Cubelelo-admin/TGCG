import type { InputHTMLAttributes, ReactNode } from "react";

/**
 * The volunteer screens' Now card (docs/volunteer-now-card-design.md section 2): the first thing under the header,
 * holding the one next step: a label line, the step in large type, and its control (the scan field or one full-width
 * button). No request: the station views and the practice scripts both draw it.
 */
export type NowTone = "wait" | "ring" | "urgent" | "done";

const TONES: Record<NowTone, { box: string; label: string }> = {
  wait: { box: "border-dark bg-white", label: "text-ink-tertiary" },
  ring: { box: "border-[#F7B27A] bg-tint-orange", label: "text-on-tint-orange" },
  urgent: { box: "border-[#FDA29B] bg-tint-red", label: "text-on-tint-red" },
  done: { box: "border-[#75E0A7] bg-tint-green", label: "text-on-tint-green" },
};

/** The main button in a Now card or a StickyActions bar: full width, 56 px, 18 px type. */
export const NOW_BUTTON = "h-14! w-full text-18!";

export default function NowCard({
  tone = "wait",
  label,
  title,
  aside,
  children,
  className = "",
}: {
  tone?: NowTone;
  /** The short line on top (14 px, upper case): "You're paused", "Step 1 · Boxes". */
  label: ReactNode;
  /** The step, in large type. */
  title?: ReactNode;
  /** Top right: a waiting time, Clear. */
  aside?: ReactNode;
  /** The control and any short lines under the title. */
  children?: ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <section className={`rounded-12 border-2 px-4 py-4 ${t.box} ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className={`text-14 font-semibold uppercase tracking-wide ${t.label}`}>{label}</p>
          {title !== undefined && <div className="mt-1 break-words text-28 font-semibold text-ink">{title}</div>}
        </div>
        {aside && <div className="shrink-0 text-right">{aside}</div>}
      </div>
      {children && <div className="mt-3 flex flex-col gap-3">{children}</div>}
    </section>
  );
}

/**
 * A long screen's main button, stuck to the bottom of the screen (an open handover order, Inbound Create on a phone).
 * The volunteer app's main column has px-3: -mx-3 takes the bar to the screen's edges.
 */
export function StickyActions({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-3 flex flex-col gap-2 border-t border-line-secondary bg-white px-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-2.5">
      {children}
    </div>
  );
}

/** One choice of a few, as 44 px buttons that wrap onto more lines (no sideways scrolling). */
export function ChoiceChips<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  /** For screen readers: what is being chosen. */
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`h-11 rounded-8 border px-3.5 text-16 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${
              on ? "border-dark bg-dark text-white" : "border-line bg-white text-ink hover:bg-surface-tertiary"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A volunteer-sized text field: a 14 px label and a 44 px input with 16 px type (the Dock TextField is 36 px, sized
 * for the admin pages). className goes on the wrapper, as on TextField; the id is made from the label the same way.
 */
export function NowField({
  label,
  id,
  className = "",
  ...props
}: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & { className?: string }) {
  const fieldId = id ?? label.toLowerCase().replace(/\W+/g, "-");
  return (
    <div className={className}>
      <label htmlFor={fieldId} className="mb-1 block text-14 font-medium text-ink-secondary">
        {label}
      </label>
      <input
        id={fieldId}
        {...props}
        className="h-11 w-full rounded-6 border border-line bg-white px-3 text-16 tabular-nums text-ink outline-hidden placeholder:text-ink-muted focus:border-accent focus:ring-2 focus:ring-accent-soft disabled:cursor-not-allowed disabled:bg-surface-tertiary disabled:text-ink-muted"
      />
    </div>
  );
}
