import Link from "next/link";
import AddToCalendar from "@/site/components/AddToCalendar";
import PageHero from "@/site/components/PageHero";
import RegisterCta from "@/site/components/RegisterCta";
import VenueMap, { directionsUrl, hasVenueMap } from "@/site/components/VenueMap";
import BibVenue from "@/site/components/BibVenue";
import Weather from "@/site/components/Weather";
import YouTube from "@/site/components/YouTube";
import {
  EventTimeline,
  hasEventTimeline,
  hasNotes,
  LeaveHomeChecklist,
  MorningTimeline,
  NotePoints,
  WearBring,
} from "@/site/components/RaceMorning";
import type { EventConfig } from "@/site/content/types";
import { waLink } from "@/site/lib/event";

export default function RaceDayView({ e }: { e: EventConfig }) {
  const hasMap = hasVenueMap(e);

  return (
    <>
      <PageHero eyebrow={e.dateLabel} title="Race-day guide" subtitle={`Everything for race morning at ${e.venue.name}. रेस के दिन की पूरी जानकारी।`}>
        <AddToCalendar e={e} className="hero-cal hero-cal-dark" />
      </PageHero>

      {/* Timeline */}
      <section className="section">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Your morning</p>
            <h2>When to be where</h2>
          </div>
          <MorningTimeline e={e} />
        </div>
      </section>

      {/* The whole morning: all races and the stage programme, by time */}
      {hasEventTimeline(e) && (
        <section className="section section-tight" id="timeline">
          <div className="container">
            <div className="section-head reveal">
              <p className="eyebrow">Event timeline · पूरी सुबह का कार्यक्रम</p>
              <h2>The whole morning, in order</h2>
            </div>
            <EventTimeline e={e} />
          </div>
        </section>
      )}

      {/* Please note (start, punctuality, tracks, rules) */}
      {hasNotes(e) && (
        <section className="section section-tight" id="note">
          <div className="container narrow">
            <div className="section-head reveal">
              <p className="eyebrow">Please note · ध्यान दें</p>
              <h2>Pay attention to the following points</h2>
            </div>
            <NotePoints e={e} />
          </div>
        </section>
      )}

      {/* Course guide video */}
      {e.raceDay?.courseVideo && (
        <section className="section section-tight" id="course-video">
          <div className="container narrow">
            <div className="section-head reveal">
              <p className="eyebrow">Course guide · कोर्स गाइड</p>
              <h2>Watch the course before you run it</h2>
            </div>
            <YouTube id={e.raceDay.courseVideo} title={`${e.shortName} course guide`} />
          </div>
        </section>
      )}

      {/* Checklist + logistics */}
      <section className="section section-sand">
        <div className="container split split-top">
          <div className="reveal">
            <p className="eyebrow">Checklist</p>
            <h2>Before you leave home</h2>
            <LeaveHomeChecklist />
          </div>
          <div className="info-stack">
            <article className="info-card reveal">
              <h3>BIB collection</h3>
              {e.bibCollection ? (
                <>
                  <ul className="plain">
                    {e.bibCollection.slots.map((s) => (
                      <li key={s.day}>
                        <strong>{s.day}</strong> · {s.time}
                      </li>
                    ))}
                  </ul>
                  <BibVenue bib={e.bibCollection} />
                  {e.links.bibVenueMap && (
                    <a href={e.links.bibVenueMap} target="_blank" rel="noopener noreferrer" className="link">
                      Open in Google Maps ↗
                    </a>
                  )}
                </>
              ) : (
                <p className="muted">Dates and venue will be announced closer to race day.</p>
              )}
            </article>
            <article className="info-card reveal">
              <h3>Parking &amp; bag drop</h3>
              {e.raceDay?.parking?.length || e.raceDay?.bagDrop ? (
                <ul className="plain">
                  {e.raceDay?.parking?.map((p) => <li key={p}>🅿️ {p}</li>)}
                  {e.raceDay?.bagDrop && <li>🎒 {e.raceDay.bagDrop}</li>}
                </ul>
              ) : null}
              {e.raceDay?.parkingMap && (
                <p>
                  <a href={e.raceDay.parkingMap} target="_blank" rel="noopener noreferrer" className="link">
                    Parking on Google Maps ↗
                  </a>
                  {e.courseMap && (
                    <>
                      {" · "}
                      <Link href={`${e.basePath}/course-map`} className="link">
                        Course map →
                      </Link>
                    </>
                  )}
                </p>
              )}
              {e.raceDay?.baggageCounter && (
                <p>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${e.raceDay.baggageCounter.lat},${e.raceDay.baggageCounter.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link"
                  >
                    Baggage counter directions ↗
                  </a>
                  {e.rules?.sections.some((s) => s.id === "baggage-lost-found") && (
                    <>
                      {" · "}
                      <Link href={`${e.basePath}/rules#baggage-lost-found`} className="link">
                        Baggage &amp; lost and found rules →
                      </Link>
                    </>
                  )}
                </p>
              )}
              {e.raceDay?.parking?.length || e.raceDay?.bagDrop ? null : (
                <p className="muted">Parking and bag-drop details will be shared on WhatsApp before race day.</p>
              )}
              {e.raceDay?.notes?.map((n) => (
                <p key={n} className="note">
                  {n}
                </p>
              ))}
            </article>
          </div>
        </div>
      </section>

      {/* What to wear and bring */}
      {e.raceDay?.wearBring && (
        <section className="section" id="wear">
          <div className="container">
            <div className="section-head reveal">
              <p className="eyebrow">Wear &amp; bring · क्या पहनें, क्या लाएँ</p>
              <h2>What to wear and bring</h2>
            </div>
            <WearBring e={e} />
          </div>
        </section>
      )}

      {/* Venue + weather */}
      <section className={`section ${e.raceDay?.wearBring ? "section-sand" : ""}`}>
        <div className={`container ${hasMap ? "split split-top" : ""}`}>
          <div className="reveal">
            <p className="eyebrow">Venue</p>
            <h2>{e.venue.name}</h2>
            <p className="lead">{e.venue.detail}</p>
            {hasMap && (
              <a href={directionsUrl(e)} target="_blank" rel="noopener noreferrer" className="btn btn-dark">
                Get directions ↗
              </a>
            )}
            <div className="weather-box">
              <h3>Morning weather</h3>
              {hasMap ? (
                <Weather lat={e.venue.lat!} lng={e.venue.lng!} date={e.date} />
              ) : (
                <p className="muted">The forecast appears here once the venue is announced.</p>
              )}
            </div>
          </div>
          <VenueMap e={e} />
        </div>
      </section>

      {/* Help (not on Raipur: its race is run; the user removed it 21 Dec 2026) */}
      {e.slug !== "raipur" && (
      <section className="section section-navy">
        <div className="container center reveal">
          <p className="eyebrow">Race-day help</p>
          <h2>Stuck? Message us.</h2>
          <p className="lead">The LetsRun team is on WhatsApp all race weekend.</p>
          <div className="hero-actions center-actions">
            <a href={waLink(e, `Hi, I need help on race day for ${e.shortName} ${e.edition}.`, { spot: "Race day page, Stuck? Message us", path: "/race-day" })} target="_blank" rel="noopener noreferrer" className="btn btn-accent btn-lg">
              WhatsApp {e.contact.whatsappNumber}
            </a>
            <Link href={`${e.basePath}/pace-calculator`} className="btn btn-ghost btn-lg">
              Plan your pace
            </Link>
          </div>
        </div>
      </section>
      )}

      <RegisterCta e={e} />
    </>
  );
}