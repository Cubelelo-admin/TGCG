import Link from "next/link";
import type { RegistrationLimit } from "@/lib/registration-halt";

// "Registration reopened for 21 KM and 42 KM only" card with the Register button (English + Hindi).
// showButton={false} on the register page, where the form sits right below it.
export default function RegistrationLimitNotice({
  limit,
  registerHref,
  showButton = true,
}: {
  limit: RegistrationLimit;
  registerHref: string;
  showButton?: boolean;
}) {
  return (
    <div className="coming-soon">
      <span className="coming-soon-icon" aria-hidden="true">
        🏃
      </span>
      <strong>{limit.title}</strong>
      <span className="hi">{limit.titleHi}</span>
      <p>{limit.message}</p>
      <p className="hi" lang="hi">
        {limit.messageHi}
      </p>
      {showButton && (
        <Link href={registerHref} className="btn btn-primary">
          Register for 21 KM / 42 KM · पंजीकरण करें
        </Link>
      )}
    </div>
  );
}
