import Image from "next/image";
import PageHero from "@/site/components/PageHero";
import RaceCards from "@/site/components/RaceCards";
import { FeesSection, PrizesSection, RaceSchedule } from "@/site/components/RaceSections";
import RegisterCta from "@/site/components/RegisterCta";
import type { EventConfig } from "@/site/content/types";

export default function RacesView({ e }: { e: EventConfig }) {
  return (
    <>
      <PageHero
        eyebrow={e.dateLabel}
        title={e.prizes ? "Races, schedule, fees & prizes" : "Races, schedule & fees"}
        subtitle={`${e.shortName} ${e.edition} · ${e.venue.name}`}
      >
        {(e.fees.length > 0 || e.prizes) && (
          <nav className="jump-links" aria-label="On this page">
            <a href="#schedule">Schedule</a>
            {e.fees.length > 0 && <a href="#fees">Fees</a>}
            {e.prizes && <a href="#prizes">Prize money</a>}
          </nav>
        )}
      </PageHero>

      <section className="section" id="schedule">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Race day schedule</p>
            <h2>Be ready. Run your distance.</h2>
          </div>
          {e.races.length ? (
            <RaceSchedule e={e} />
          ) : (
            <RaceCards races={[]} basePath={e.basePath} />
          )}
        </div>
      </section>

      <FeesSection e={e} />

      <PrizesSection e={e} />

      {(e.images?.schedule || e.images?.ageEligibility) && (
        <section className={`section ${e.prizes ? "section-sand" : ""}`}>
          <div className="container split">
            {e.images.schedule && (
              <Image src={e.images.schedule} alt="Race day schedule poster" width={768} height={805} className="rounded shadow reveal" />
            )}
            {e.images.ageEligibility && (
              <Image src={e.images.ageEligibility} alt="Age eligibility poster" width={1080} height={540} className="rounded shadow reveal" />
            )}
          </div>
        </section>
      )}

      <RegisterCta e={e} />
    </>
  );
}
