import Image from "next/image";
import Link from "next/link";
import Bi from "@/site/components/Bi";
import DaysChip from "@/site/components/DaysChip";
import RevealObserver from "@/site/components/RevealObserver";
import { events } from "@/site/content/events";
import { organiser } from "@/site/content/organiser";
import { closedCta, registrationStatus, SITE_URL, waLink } from "@/site/lib/event";

// Event chooser — the first thing runners see. Each card leads into a fully separate event section.
// All text is shown in English and Hindi together.
// WebSite + Organization structured data: lets Google show "TGCG.run" as the site name and
// tie the site to the organiser's social profiles.
const siteLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "TGCG.run",
      alternateName: ["The Great Chhattisgarh Run", "TGCG"],
      inLanguage: ["en-IN", "hi-IN"],
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SportsOrganization",
      "@id": `${SITE_URL}/#organization`,
      name: organiser.name,
      alternateName: "LetsRun",
      url: SITE_URL,
      logo: `${SITE_URL}/shared/letsrun-logo.png`,
      email: organiser.email,
      telephone: organiser.whatsappNumber.replace(/\s/g, ""),
      address: { "@type": "PostalAddress", addressLocality: "Raipur", addressRegion: "Chhattisgarh", postalCode: "492001", addressCountry: "IN" },
      sameAs: [...new Set(events.flatMap((e) => e.socials.map((s) => s.url)))],
    },
  ],
};

export default function ChooseEvent() {
  return (
    <div className="chooser">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(siteLd) }} />
      <main>
        <header className="chooser-head container reveal">
          <Image src="/shared/letsrun-logo.png" alt="LetsRun" width={72} height={72} className="chooser-logo" priority />
          <p className="eyebrow">
            The Great Chhattisgarh Run <span className="hi-inline" style={{ whiteSpace: "nowrap" }}>· द ग्रेट छत्तीसगढ़ रन</span>
          </p>
          <h1>
            Choose your run
            <span className="hi chooser-h1-hi">अपनी दौड़ चुनें</span>
          </h1>
          <p className="lead">
            Pick the event you want to register for.
            <span className="hi">जिस दौड़ के लिए पंजीकरण करना है, उसे चुनें।</span>
          </p>
        </header>

        {/* Raipur 2026 is run → results, certificates and race photos */}
        <div className="container chooser-ready-wrap reveal">
          <Link href="/raipur/results" className="chooser-ready" data-event="raipur">
            <span className="chooser-ready-icon" aria-hidden="true">
              <Image src="/LR_profile_pic.png" alt="" width={56} height={56} />
            </span>
            <span className="chooser-ready-text">
              <strong>
                TGCG Raipur 2026: provisional results are out
                <span className="hi">TGCG रायपुर 2026: अस्थायी परिणाम आ गए हैं</span>
              </strong>
              <span className="chooser-ready-sub">
                Winners in every category and your time. Official race photos tonight; final results and certificates by 15 January.
                <span className="hi">हर श्रेणी के विजेता और आपका समय। आधिकारिक फ़ोटो आज रात; अंतिम परिणाम और सर्टिफिकेट 15 जनवरी तक।</span>
              </span>
            </span>
            <span className="chooser-ready-go" aria-hidden="true">
              →
            </span>
          </Link>
        </div>

        <div className="container chooser-grid">
          {events.map((e, i) => {
            const next = e.nextEdition; // announced next edition: its date, and registration not open yet
            const status = registrationStatus(e);
            const canRegister = status === "open";
            return (
              <article
                key={e.slug}
                className="event-card reveal"
                data-event={e.slug}
                style={{ "--delay": `${i * 120}ms` } as React.CSSProperties}
              >
                <Link href={e.basePath} className="event-card-media" tabIndex={-1} aria-hidden="true">
                  {e.images?.card ? (
                    <Image src={e.images.card} alt="" fill sizes="(max-width: 700px) 100vw, 500px" className="event-card-img" />
                  ) : (
                    <span className="event-card-art" data-status={status} />
                  )}
                  <span className="event-card-chip">
                    <DaysChip to={next?.date ?? e.date} mode="race" />
                  </span>
                </Link>
                <div className="event-card-top">
                  <span className="event-city">
                    <Bi en={e.city} hi={e.cityHi} />
                  </span>
                  <h2>
                    <Link href={e.basePath} className="stretched">
                      {e.shortName}
                    </Link>
                  </h2>
                  <p className="event-name">{next ? next.name : `${e.name} ${e.edition}`}</p>
                </div>
                <dl className="event-facts">
                  <div>
                    <dt>
                      <Bi en="Date" hi="तारीख" stack />
                    </dt>
                    <dd>
                      <Bi en={next?.dateLabel ?? e.dateLabel} hi={next?.dateLabelHi ?? e.dateLabelHi} stack />
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Bi en="Venue" hi="स्थान" stack />
                    </dt>
                    <dd>
                      <Bi en={e.venue.name} hi={e.venue.nameHi} stack />
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <Bi en="Races" hi="दौड़" stack />
                    </dt>
                    <dd>
                      {e.races.length ? (
                        e.races.map((r) => r.distance.replace(".195", "").replace(".097", "")).join(" · ")
                      ) : (
                        <Bi en="Announcing soon" hi="जल्द घोषणा" stack />
                      )}
                    </dd>
                  </div>
                  {canRegister && e.registrationLimit && (
                    <div className="event-fact-limit">
                      <dt>
                        <Bi en="Registration" hi="पंजीकरण" stack />
                      </dt>
                      <dd>
                        <Bi en="Open for 21 KM and 42 KM" hi="21 KM और 42 KM के लिए खुला" stack />
                        <small>
                          <Bi en="10 KM and 6 KM are full." hi="10 KM और 6 KM भर चुकी हैं।" stack />
                        </small>
                      </dd>
                    </div>
                  )}
                  {next && (
                    <div>
                      <dt>
                        <Bi en="Registration" hi="पंजीकरण" stack />
                      </dt>
                      <dd>
                        <Bi en={next.registrationOpens} hi={next.registrationOpensHi} stack />
                      </dd>
                    </div>
                  )}
                  {!next && e.registrationHalt && (
                    <div className="event-fact-paused">
                      <dt>
                        <Bi en="Registration" hi="पंजीकरण" stack />
                      </dt>
                      <dd>
                        <Bi en={e.registrationHalt.title} hi={e.registrationHalt.titleHi} stack />
                        <small>
                          <Bi en={e.registrationHalt.short} hi={e.registrationHalt.shortHi} stack />
                        </small>
                      </dd>
                    </div>
                  )}
                </dl>
                <div className="event-actions">
                  {canRegister ? (
                    <Link href={`${e.basePath}/register`} className="btn btn-primary">
                      <Bi en={e.registrationLimit ? "Register for 21K / 42K" : `Register for ${e.city}`} hi="पंजीकरण करें" stack />
                    </Link>
                  ) : status === "paused" && e.registrationHalt ? (
                    <a href={e.registrationHalt.waitlistHref} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
                      <Bi en="Paused · Join the waitlist" hi="पंजीकरण रुका · वेटलिस्ट से जुड़ें" stack />
                    </a>
                  ) : status === "closed" ? (
                    <Link href={closedCta(e).href} className="btn btn-primary">
                      <Bi en={closedCta(e).en} hi={closedCta(e).hi} stack />
                    </Link>
                  ) : (
                    <a
                      href={waLink(e, `Hi, please notify me when registration for ${e.shortName} ${e.edition} opens.`, { spot: "Main page, Notify me", page: "tgcg.run" })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary"
                    >
                      <Bi en="Notify me" hi="सूचना पाएँ" stack />
                    </a>
                  )}
                  <Link href={e.basePath} className="btn btn-ghost">
                    <Bi en="Explore event →" hi="इवेंट देखें" stack />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </main>

      <footer className="chooser-foot container">
        <Bi en={`Organised by ${organiser.name}`} hi="आयोजक: लेट्सरन टीम" /> ·{" "}
        <a href={organiser.whatsappUrl}>WhatsApp {organiser.whatsappNumber}</a> ·{" "}
        <a href={`mailto:${organiser.email}`}>{organiser.email}</a> ·{" "}
        <Link href="/policies">
          <Bi en="Terms, privacy & refunds" hi="नियम व नीतियाँ" />
        </Link>
      </footer>
      <RevealObserver />
    </div>
  );
}
