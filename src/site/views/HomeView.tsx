import Image from "next/image";
import Link from "next/link";
import AddToCalendar from "@/site/components/AddToCalendar";
import Bi from "@/site/components/Bi";
import Countdown from "@/site/components/Countdown";
import DaysChip from "@/site/components/DaysChip";
import InstagramSection from "@/site/components/InstagramSection";
import RaceCards from "@/site/components/RaceCards";
import RegisterCta from "@/site/components/RegisterCta";
import Sponsors from "@/site/components/Sponsors";
import StatNumber from "@/site/components/StatNumber";
import Testimonials from "@/site/components/Testimonials";
import YouTube from "@/site/components/YouTube";
import type { EventConfig } from "@/site/content/types";
import { closedCta, raceWindow, racePrices, racesHref, registrationStatus } from "@/site/lib/event";
import CoursePreview from "@/site/components/CoursePreview";
import EventJsonLd from "@/site/components/EventJsonLd";
import ResultsTeaser from "@/site/components/ResultsTeaser";
import RegistrationHaltNotice from "@/site/components/RegistrationHaltNotice";
import RegistrationLimitNotice from "@/site/components/RegistrationLimitNotice";

export default function HomeView({ e }: { e: EventConfig }) {
  const gallery = e.galleryImages ?? [];
  const heroPhoto = e.images?.hero;
  const status = registrationStatus(e);
  const canRegister = status === "open";
  const raceEnd = new Date(raceWindow(e).end).toISOString();

  return (
    <>
      <EventJsonLd e={e} />
      {/* ---------- Hero ---------- */}
      <section className={`hero ${heroPhoto ? "hero-photo" : "hero-art"}`}>
        {heroPhoto && (
          <Image src={heroPhoto} alt="" fill priority sizes="100vw" className="hero-bg" />
        )}
        <div className={`container hero-grid ${e.videos?.hero ? "" : e.videos?.heroWide ? "hero-wide" : "hero-single"}`}>
          <div className="hero-copy">
            <p className="eyebrow hero-eyebrow">
              Edition {e.edition}
              {e.cause ? ` · ${e.cause}` : ""}
            </p>
            {e.logo ? (
              <>
                <h1 className="sr-only">{e.name}</h1>
                <Image src={e.logo.src} alt={e.name} width={e.logo.width} height={e.logo.height} priority className="hero-logo" />
              </>
            ) : (
              <h1 className="hero-title">
                The Great Chhattisgarh Run
                <span>{e.city}</span>
              </h1>
            )}
            {e.tagline && <p className="hero-tagline">{e.tagline}</p>}
            <div className="hero-meta">
              <div>
                <span className="meta-label">{e.nextEdition ? "Next race day" : "Race day"}</span>
                <strong>{e.nextEdition?.dateLabel ?? e.dateLabel}</strong>
                {(e.nextEdition?.dateLabelHi ?? e.dateLabelHi) && <span className="hi">{e.nextEdition?.dateLabelHi ?? e.dateLabelHi}</span>}
              </div>
              <div>
                <span className="meta-label">Venue</span>
                <strong>{e.venue.name}</strong>
                <span>{e.venue.detail}</span>
              </div>
            </div>
            <Countdown
              to={e.nextEdition?.date ?? e.date}
              end={e.nextEdition ? new Date(new Date(e.nextEdition.date).getTime() + (e.durationHours ?? 6) * 3_600_000).toISOString() : raceEnd}
              resultsHref={`${e.basePath}/results`}
            />
            {e.registrationHalt && (
              <p className="reg-closes">
                <span aria-hidden="true">{e.registrationHalt.closed ? "🏁" : "⏸️"}</span>
                <span>
                  <strong>{e.registrationHalt.title}.</strong> {e.registrationHalt.short}
                  <span className="hi">
                    {e.registrationHalt.titleHi}। {e.registrationHalt.shortHi}
                  </span>
                </span>
              </p>
            )}
            {canRegister && e.registrationLimit && (
              <p className="reg-closes">
                <span aria-hidden="true">🏃</span>
                <span>
                  <strong>{e.registrationLimit.title}.</strong> {e.registrationLimit.short}
                  <span className="hi">
                    {e.registrationLimit.titleHi}। {e.registrationLimit.shortHi}
                  </span>
                </span>
              </p>
            )}
            {canRegister && e.registrationDeadline && (
              <p className="reg-closes">
                <span aria-hidden="true">📅</span>
                <span>
                  Registration closes <strong>{e.registrationDeadline}</strong>
                  {e.registrationDeadlineHi && <span className="hi">{e.registrationDeadlineHi}</span>}
                </span>
              </p>
            )}
            {canRegister && e.registrationDeadlineDate && (
              <div className="hero-chip">
                <DaysChip to={e.registrationDeadlineDate} mode="deadline" />
              </div>
            )}
            <div className="hero-actions">
              {canRegister ? (
                <Link href={`${e.basePath}/register`} className="btn btn-primary btn-lg">
                  {e.registrationLimit ? <Bi en="Register for 21K / 42K" hi="पंजीकरण" /> : <Bi en="Register now" hi="पंजीकरण" />}
                </Link>
              ) : status === "closed" ? (
                <Link href={closedCta(e).href} className="btn btn-primary btn-lg">
                  <Bi en={closedCta(e).en} hi={closedCta(e).hi} />
                </Link>
              ) : (
                <Link href={`${e.basePath}/contact`} className="btn btn-primary btn-lg">
                  <Bi en="Contact us" hi="संपर्क करें" />
                </Link>
              )}
              <Link href={`${e.basePath}/race-info`} className="btn btn-ghost btn-lg">
                <Bi en="Race information" hi="जानकारी" />
              </Link>
            </div>
            <AddToCalendar e={e} className="hero-cal" />
          </div>
          {e.videos?.hero && (
            <div className="hero-video">
              <YouTube id={e.videos.hero} title={e.shortName} vertical />
            </div>
          )}
          {!e.videos?.hero && e.videos?.heroWide && (
            <figure className="hero-video">
              <YouTube id={e.videos.heroWide.id} title={e.videos.heroWide.title} hd />
              <figcaption>
                <Bi en={e.videos.heroWide.title} hi={e.videos.heroWide.titleHi} />
              </figcaption>
            </figure>
          )}
        </div>
        <div className="waves waves-bottom" aria-hidden="true" />
      </section>

      {/* ---------- Trailer ---------- */}
      {e.videos?.trailer && (
        <section className="section trailer-section">
          <div className="container">
            <div className="section-head reveal">
              <p className="eyebrow">{e.videos.trailer.eyebrow}</p>
              <h2>{e.videos.trailer.title}</h2>
              <span className="hi">{e.videos.trailer.titleHi}</span>
            </div>
            <figure className="video-feature reveal">
              <YouTube id={e.videos.trailer.id} title={e.videos.trailer.title} hd />
              {e.videos.trailer.note && (
                <figcaption>
                  <span className="muted">
                    <Bi en={e.videos.trailer.note} hi={e.videos.trailer.noteHi} stack />
                  </span>
                </figcaption>
              )}
            </figure>
          </div>
        </section>
      )}

      {e.registrationHalt && (
        <section className="section section-sand">
          <div className="container narrow center">
            <RegistrationHaltNotice halt={e.registrationHalt} cta={closedCta(e)} />
          </div>
        </section>
      )}

      {canRegister && e.registrationLimit && (
        <section className="section section-sand">
          <div className="container narrow center">
            <RegistrationLimitNotice limit={e.registrationLimit} registerHref={`${e.basePath}/register`} />
          </div>
        </section>
      )}

      {e.slug === "raipur" && <ResultsTeaser e={e} />}

      {/* ---------- Races ---------- */}
      <section className="section">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Choose your distance</p>
            <h2>{e.races.length ? `${e.races.length} races. One river of runners.` : "Race categories"}</h2>
            {e.races.length > 0 && (
              <p className="muted">
                {canRegister
                  ? "Tap a race to register. दौड़ चुनें और पंजीकरण करें।"
                  : "Tap a race for its timings, fees and route. समय, शुल्क और रूट के लिए दौड़ चुनें।"}
              </p>
            )}
          </div>
          <RaceCards races={e.races} basePath={e.basePath} detailsHref={racesHref(e)} canRegister={canRegister} prices={racePrices(e)} openRaceSlugs={e.registrationLimit?.openRaceSlugs} allFull={!!e.registrationHalt?.closed} />
          {e.races.length > 0 && (
            <div className="center mt">
              <Link href={racesHref(e)} className="btn btn-dark">
                Schedule, fees{e.prizes ? ", prizes" : ""} &amp; routes →
              </Link>
            </div>
          )}
        </div>
      </section>

      <CoursePreview e={e} />

      {/* ---------- Highlight + stats ---------- */}
      {(e.highlight || (e.stats && e.stats.length > 0)) && (
        <section className="section section-navy section-texture">
          <div className={`container ${e.highlight ? "split" : ""}`}>
            {e.highlight && (
              <div className="reveal">
                <p className="eyebrow">{e.highlight.eyebrow}</p>
                <h2>{e.highlight.title}</h2>
                <ul className="check-list">
                  {e.highlight.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
                <Link href={`${e.basePath}${e.highlight.href}`} className="btn btn-accent">
                  {e.highlight.cta}
                </Link>
              </div>
            )}
            {e.stats && e.stats.length > 0 && (
              <div className="stat-grid">
                {e.stats.map((s, i) => (
                  <div key={s.label} className="stat reveal" style={{ "--delay": `${i * 80}ms` } as React.CSSProperties}>
                    <StatNumber stat={s} />
                    <span>
                      <Bi en={s.label} hi={s.labelHi} stack />
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ---------- Training program (same spot as on tgcg.run); only for events with a Training page in the menu ---------- */}
      {e.nav.some((n) => n.href === "/training") && (
      <section className="section">
        <div className={`container ${e.training?.video ? "split" : "narrow center"}`}>
          {e.training?.video && <YouTube id={e.training.video} title={`${e.shortName} training program`} vertical />}
          <div className="reveal">
            <p className="eyebrow">Free and effective</p>
            <h2>Join the {e.shortName} training program</h2>
            <p className="lead">
              {e.training?.intro ?? `Training sessions for ${e.city} runners will be announced soon.`}
              <span className="hi">मुफ़्त ट्रेनिंग प्रोग्राम से जुड़ें।</span>
            </p>
            <Link href={`${e.basePath}/training`} className="btn btn-dark">
              <Bi en="Join training" hi="ट्रेनिंग" />
            </Link>
          </div>
        </div>
      </section>
      )}

      {/* "Previous editions / Memories from the road" photo strip removed on request; the gallery page is still in the menu. */}

      {/* Photos from another event must not look like this account's posts */}
      <InstagramSection e={e} photos={e.galleryFrom ? [] : gallery} />

      {/* ---------- Medal (real medal photo) ---------- */}
      {e.images?.medal && (
        <section className="section medal-section">
          <div className="container split">
            <div className="medal-stage reveal">
              <Image src={e.images.medal} alt="Finisher medal" width={768} height={960} className="medal-img" />
            </div>
            <div className="reveal">
              <p className="eyebrow">Earn it</p>
              <h2>Your {e.edition} finisher medal</h2>
              <p className="lead">Every finisher, every distance. Cross the line and it&apos;s yours.</p>
              {canRegister && (
                <Link href={`${e.basePath}/register`} className="btn btn-primary">
                  Run for it
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ---------- Facilities ---------- */}
      {(e.images?.facilities || e.images?.facilitiesPhoto) && (
        <section className="section">
          <div className="container split">
            {e.images.facilities ? (
              <Image
                src={e.images.facilities}
                alt="Facilities for all participants"
                width={768}
                height={1152}
                className="rounded shadow reveal"
              />
            ) : (
              <figure className="photo-figure reveal">
                <Image
                  src={e.images.facilitiesPhoto!}
                  alt="Runners celebrating with their finisher medals"
                  width={1600}
                  height={1067}
                  sizes="(max-width: 900px) 100vw, 560px"
                  className="rounded shadow"
                />
                {e.galleryFrom && (
                  <figcaption className="muted">
                    <Bi en={e.galleryFrom.en} hi={e.galleryFrom.hi} stack />
                  </figcaption>
                )}
              </figure>
            )}
            <div className="reveal">
              <p className="eyebrow">Every runner gets</p>
              <h2>Medal, chip timing, dry&#8209;fit tee &amp; hot breakfast</h2>
              <p className="lead">
                Every category includes a finisher medal, a chip-timed BIB, a dry-fit T-shirt, a bag, a bottle, warm-up
                Zumba, physio support and a globally recognised online timing certificate.
              </p>
              <Link href={`${e.basePath}/race-info#facilities`} className="btn btn-dark">
                See all facilities
              </Link>
            </div>
          </div>
        </section>
      )}

      <Testimonials items={e.testimonials} />

      {/* ---------- Coming soon ---------- */}
      {status === "soon" && (
        <section className="section section-sand">
          <div className="container narrow center reveal">
            <p className="eyebrow">Be the first to know</p>
            <h2>Registration for {e.city} opens soon</h2>
            <p className="lead">
              Questions before then? Contact the LetsRun team.
              <span className="hi">पंजीकरण जल्द ही शुरू होगा। सवाल हो तो हमसे संपर्क करें।</span>
            </p>
            <Link href={`${e.basePath}/contact`} className="btn btn-primary btn-lg">
              Contact us
            </Link>
          </div>
        </section>
      )}

      <Sponsors e={e} />

      {/* ---------- Contacts (closes the page, as on tgcg.run) ---------- */}
      <section className="section">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Contacts · संपर्क</p>
            <h2>Questions? Talk to the LetsRun team</h2>
          </div>
          <div className="info-grid">
            <Link href={`${e.basePath}/contact`} className="info-card contact-card reveal">
              <h3>Contact us</h3>
              <p className="big">Helpline, email and social</p>
              <span className="link">Open the contact page →</span>
            </Link>
            <a href={`mailto:${e.contact.email}`} className="info-card contact-card reveal">
              <h3>Email</h3>
              <p className="big">{e.contact.email}</p>
              <span className="link">Write to us ↗</span>
            </a>
          </div>
        </div>
      </section>

      <RegisterCta e={e} />
    </>
  );
}
