"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ds";

/**
 * An "are you sure?" shown in place, instead of window.confirm (which a phone browser can block, and which
 * looks nothing like the app): the question, then a confirm and a cancel button. The caller shows it in place
 * of the button that asked, and hides it again on either answer. Focus moves to the cancel button, so a
 * keyboard user lands on the safe choice.
 */
export default function InlineConfirm({
  children,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  busy = false,
  danger = false,
  size = "sm",
  buttonClassName = "",
  className = "",
}: {
  /** The question. */
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  /** Red confirm button and a red-tinted box, for something that removes or discards. */
  danger?: boolean;
  size?: "sm" | "md";
  buttonClassName?: string;
  className?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boxRef.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={boxRef}
      role="group"
      aria-label="Confirm"
      className={`flex flex-wrap items-center gap-2 rounded-8 border px-3 py-2.5 ${
        danger ? "border-[#FDA29B] bg-[#FEF3F2]" : "border-line bg-surface-tertiary"
      } ${className}`}
    >
      <div className="min-w-0 flex-[1_1_12rem] text-14 text-ink">{children}</div>
      <div className="flex shrink-0 gap-2">
        <Button size={size} variant={danger ? "red" : "dark"} disabled={busy} onClick={onConfirm} className={buttonClassName}>
          {confirmLabel}
        </Button>
        <Button data-cancel size={size} disabled={busy} onClick={onCancel} className={buttonClassName}>
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}
