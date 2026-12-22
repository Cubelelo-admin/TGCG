"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Sticky register bar (phones). No WhatsApp here: the only WhatsApp button is on the Contact page.
export default function StickyActions({
  basePath,
  priceLabel,
  dateLabel,
  status,
  limitLabel,
  full = false,
  closedCta,
}: {
  basePath: string;
  priceLabel?: string;
  dateLabel: string;
  status: "soon" | "open" | "paused" | "closed";
  /** Open for some races only: shown under the price instead of the date. */
  limitLabel?: string;
  /** Full and closed (a closed halt). */
  full?: boolean;
  /** The closed-state button (Race ready, or the race-day guide). */
  closedCta?: { href: string; en: string };
}) {
  const pathname = usePathname();
  const onRegister = pathname.startsWith(`${basePath}/register`);
  const subLabel =
    status === "paused"
      ? "Registration paused · पंजीकरण रुका"
      : status === "closed"
        ? full
          ? "Full · Registration closed"
          : "Registration closed"
        : priceLabel
          ? status === "open" && limitLabel
            ? limitLabel
            : dateLabel
          : "Registration opening soon";

  if (onRegister) return null;

  return (
    <div className="mobile-bar" role="region" aria-label="Quick actions">
      <div className="mobile-bar-info">
        <strong>{status === "closed" || status === "paused" ? dateLabel : (priceLabel ?? dateLabel)}</strong>
        <span>{subLabel}</span>
      </div>
      {status === "open" ? (
        <Link href={`${basePath}/register`} className="btn btn-primary">
          Register
        </Link>
      ) : status === "closed" ? (
        <Link href={closedCta?.href ?? `${basePath}/race-day`} className="btn btn-primary">
          {closedCta?.en ?? "Race day"}
        </Link>
      ) : (
        <Link href={`${basePath}/contact`} className="btn btn-primary">
          Contact us
        </Link>
      )}
    </div>
  );
}
