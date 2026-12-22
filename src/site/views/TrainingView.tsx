import Link from "next/link";
import PageHero from "@/site/components/PageHero";
import RegisterCta from "@/site/components/RegisterCta";
import YouTube from "@/site/components/YouTube";
import type { EventConfig } from "@/site/content/types";

export default function TrainingView({ e }: { e: EventConfig }) {
  const t = e.training;
  const contact = `${e.basePath}/contact`;

  return (
    <>
      <PageHero
        eyebrow="Free and effective"
        title={`Join the ${e.shortName} training program`}
        subtitle={t?.intro ?? `Training sessions for ${e.city} runners will be announced soon. Contact us to get the schedule.`}
      >
        <div className="hero-actions">
          <Link href={contact} className="btn btn-primary">
            Contact us to join
          </Link>
          <Link href={`${e.basePath}/pace-calculator`} className="btn btn-ghost">
            Pace calculator
          </Link>
        </div>
      </PageHero>

      <section className="section">
        <div className={`container ${t?.video ? "split" : "narrow"}`}>
          {t?.video && <YouTube id={t.video} title={`${e.shortName} training program`} vertical />}
          <div className="reveal">
            {t?.points?.length ? (
              <>
                <h2>What you get</h2>
                <ul className="check-list check-list-dark">
                  {t.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <h2>Get race-ready with us</h2>
                <p className="lead">
                  Contact the LetsRun team to get the training schedule and join the group.
                  <span className="hi">ट्रेनिंग शेड्यूल के लिए हमसे संपर्क करें।</span>
                </p>
              </>
            )}
            <Link href={contact} className="btn btn-dark">
              Ask about the next session
            </Link>
          </div>
        </div>
      </section>

      <RegisterCta e={e} />
    </>
  );
}
