import Link from "next/link";
import type { EventConfig } from "@/site/content/types";
import { closedCta, registrationStatus } from "@/site/lib/event";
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
            {e.registrationHalt ? (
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
        ) : status === "closed" ? (
          <Link href={closedCta(e).href} className="btn btn-light btn-lg">
            <Bi en={closedCta(e).en} hi={closedCta(e).hi} />
          </Link>
        ) : (
          <Link href={`${e.basePath}/contact`} className="btn btn-light btn-lg">
            <Bi en="Contact us" hi="संपर्क करें" />
          </Link>
        )}
      </div>
    </section>
  );
}
