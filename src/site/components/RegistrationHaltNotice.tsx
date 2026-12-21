import Link from "next/link";
import type { RegistrationHalt } from "@/lib/registration-halt";

// "Registration is paused" card with the WhatsApp waitlist button, or (closed halt) "full and closed" with the
// Results & photos (or race-day guide) button (English + Hindi). cta comes from closedCta().
export default function RegistrationHaltNotice({ halt, cta }: { halt: RegistrationHalt; cta: { href: string; en: string; hi: string } }) {
  if (halt.closed) {
    return (
      <div className="coming-soon">
        <span className="coming-soon-icon" aria-hidden="true">
          🏁
        </span>
        <strong>{halt.title}</strong>
        <span className="hi">{halt.titleHi}</span>
        <p>{halt.message}</p>
        <p className="hi" lang="hi">
          {halt.messageHi}
        </p>
        <Link href={cta.href} className="btn btn-primary">
          {cta.en} / {cta.hi}
        </Link>
        <p>
          Already registered? Your ticket and BIB details are in your WhatsApp and email.
          <span className="hi"> पहले से पंजीकृत हैं? आपका टिकट और BIB की जानकारी WhatsApp और ईमेल पर है।</span>
        </p>
      </div>
    );
  }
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
      <Link href={cta.href} className="link">
        Already registered? {cta.en} / पहले से पंजीकृत? {cta.hi}
      </Link>
    </div>
  );
}
