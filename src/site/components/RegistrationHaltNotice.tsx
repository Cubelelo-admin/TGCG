import Link from "next/link";
import type { RegistrationHalt } from "@/lib/registration-halt";

// "Registration is paused" card with the WhatsApp waitlist button (English + Hindi).
export default function RegistrationHaltNotice({ halt, raceDayHref }: { halt: RegistrationHalt; raceDayHref: string }) {
  return (
    <div className="coming-soon">
      <span className="coming-soon-icon" aria-hidden="true">
        ⏸️
      </span>
      <strong>{halt.title}</strong>
      <span className="hi">{halt.titleHi}</span>
      <p>{halt.message}</p>
      <p className="hi" lang="hi">
        {halt.messageHi}
      </p>
      <a href={halt.waitlistHref} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
        Join the waitlist on WhatsApp / वेटलिस्ट से जुड़ें
      </a>
      <Link href={raceDayHref} className="link">
        Already registered? Race day guide / पहले से पंजीकृत? रेस डे गाइड
      </Link>
    </div>
  );
}
