import Link from "next/link";
import type { EventConfig } from "@/site/content/types";
import { registrationStatus, waLink } from "@/site/lib/event";
import Bi from "./Bi";

export default function RegisterCta({ e }: { e: EventConfig }) {
  const status = registrationStatus(e);
  const canRegister = status === "open";
  return (
    <section className="cta-band">
      <div className="container cta-inner">
        <div>
          <h2>See you at the start line in {e.city}.</h2>
          <p>
            {status === "paused" && e.registrationHalt ? (
              <>
                <strong>{e.registrationHalt.title}.</strong> {e.registrationHalt.short}{" "}
                <span className="hi">
                  {e.registrationHalt.titleHi}। {e.registrationHalt.shortHi}
                </span>
              </>
            ) : canRegister && e.registrationLimit ? (
              <>
                <strong>{e.registrationLimit.short}</strong>{" "}
                {e.registrationDeadline && <>Last day: {e.registrationDeadline}. </>}
                <span className="hi">{e.registrationLimit.shortHi}</span>
              </>
            ) : status === "closed" ? (
              <>
                Registration is closed. {e.shortName} · {e.dateLabel}
              </>
            ) : e.registrationDeadline ? (
              <>
                Registration closes <strong>{e.registrationDeadline}</strong>.{" "}
                {e.registrationDeadlineHi && <span className="hi">{e.registrationDeadlineHi}</span>}
              </>
            ) : (
              <>
                {e.shortName} · {e.dateLabel}
              </>
            )}
          </p>
        </div>
        {canRegister ? (
          <Link href={`${e.basePath}/register`} className="btn btn-light btn-lg">
            {e.registrationLimit ? <Bi en="Register for 21K / 42K" hi="पंजीकरण" /> : <Bi en="Register now" hi="पंजीकरण" />}
          </Link>
        ) : status === "paused" && e.registrationHalt ? (
          <a href={e.registrationHalt.waitlistHref} target="_blank" rel="noopener noreferrer" className="btn btn-light btn-lg">
            <Bi en="Join the waitlist" hi="वेटलिस्ट से जुड़ें" />
          </a>
        ) : status === "closed" ? (
          <Link href={`${e.basePath}/race-day`} className="btn btn-light btn-lg">
            <Bi en="Race day guide" hi="रेस डे गाइड" />
          </Link>
        ) : (
          <a
            href={waLink(e, `Hi, please notify me when registration for ${e.shortName} ${e.edition} opens.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-light btn-lg"
          >
            <Bi en="Notify me" hi="सूचना पाएँ" />
          </a>
        )}
      </div>
    </section>
  );
}
