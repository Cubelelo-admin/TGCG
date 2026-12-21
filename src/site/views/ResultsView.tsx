import Link from "next/link";
import PageHero from "@/site/components/PageHero";
import CourseRecords from "@/site/components/CourseRecords";
import PastResults from "@/site/components/PastResults";
import RacePhotos from "@/site/components/RacePhotos";
import ResultsLookup from "@/site/components/ResultsLookup";
import FeedbackForm from "@/site/components/FeedbackForm";
import type { EventConfig } from "@/site/content/types";
import { waLink } from "@/site/lib/event";

export default function ResultsView({ e }: { e: EventConfig }) {
  const template = e.links.results;
  // This year's results, once the timing partner publishes them, sit at the top; earlier editions go below.
  const current = e.pastResults?.find((x) => x.year === e.edition);
  const past = (e.pastResults ?? []).filter((x) => x !== current);
  const allEditions = e.pastResults ?? [];
  const finalBy = current ? e.links.finalResultsBy : undefined;

  return (
    <>
      <PageHero
        eyebrow={`${e.shortName} ${e.edition}`}
        title="Results & certificates"
        subtitle={`Find your finish time and download your timing certificate, for this year and every past edition${e.links.photos ? ", and find your race-day photos" : ""}. परिणाम और सर्टिफिकेट।`}
      >
        {allEditions.length > 0 && (
          <nav className="jump-links" aria-label="On this page">
            <a href="#this-year">{e.edition} results</a>
            <a href="#records">Track records</a>
            {e.feedbackOpen && <a href="#feedback">Give feedback</a>}
            {current && e.links.photos && <a href="#photos">Race photos</a>}
            {past.length > 0 && <a href="#past">Past editions &amp; certificates</a>}
          </nav>
        )}
      </PageHero>

      <section className="section" id="this-year">
        <div className={current ? "container" : "container narrow"}>
          {current ? (
            <div className="reveal">
              <div className="section-head">
                <p className="eyebrow">{finalBy ? "Provisional results · अस्थायी परिणाम" : "Results are out · परिणाम घोषित"}</p>
                <h2>{finalBy ? `${e.edition} winners & your time` : `${e.edition} winners & your certificate`}</h2>
                {finalBy ? (
                  <p className="muted">Top 3 in every category. Look up your provisional time with your BIB number below.</p>
                ) : (
                  <p className="muted">
                    Top 3 in every category, and your timing certificate with your BIB number. अपने BIB नंबर से सर्टिफिकेट डाउनलोड करें।
                  </p>
                )}
              </div>
              {finalBy && (
                <div className="provisional-note" role="note">
                  <span className="provisional-note-icon" aria-hidden="true">
                    ⏳
                  </span>
                  <div>
                    <strong>
                      These are provisional results: the final results come by {finalBy.en}, and timing certificates can be downloaded
                      from then.
                    </strong>
                    <span className="hi">
                      ये अस्थायी परिणाम हैं। अंतिम परिणाम {finalBy.hi} तक आएँगे, और सर्टिफिकेट तभी से डाउनलोड होंगे।
                    </span>
                  </div>
                </div>
              )}
              <PastResults editions={[current]} certificatesFrom={finalBy?.en} />
            </div>
          ) : template ? (
            <div className="info-card results-card reveal">
              <h2>Look up your {e.edition} result</h2>
              <p className="muted">Enter the number printed on your BIB. Your result opens on the timing partner&apos;s site.</p>
              <ResultsLookup template={template} />
            </div>
          ) : (
            <div className="coming-soon">
              <span className="coming-soon-icon" aria-hidden="true">⏱️</span>
              <strong>{e.edition} results and timing certificates will be published here after race day.</strong>
              <span className="hi">रेस के बाद परिणाम और सर्टिफिकेट यहाँ उपलब्ध होंगे।</span>
              <a
                href={waLink(e, `Hi, I'd like to know when ${e.shortName} ${e.edition} results are out.`, { spot: "Results page, Notify me", path: "/results" })}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary"
              >
                Tell me when results are out
              </a>
            </div>
          )}
          {e.feedbackOpen && (
            <div className="mt">
              <FeedbackForm event={e.slug} eventName={`${e.shortName} ${e.edition}`} />
            </div>
          )}
          {e.links.photos && (
            <div className="mt">
              <RacePhotos e={e} />
            </div>
          )}
        </div>
      </section>

      {allEditions.length > 0 && (
        <section className="section section-navy section-texture" id="records">
          <div className="container">
            <div className="section-head reveal">
              <p className="eyebrow">TGCG track records · कोर्स रिकॉर्ड</p>
              <h2>The fastest ever at TGCG</h2>
              <p>
                {current ? `Updated with the ${e.edition} results. ` : ""}
                Can you beat them on {(e.nextEdition?.dateLabel ?? e.dateLabel).replace(/^\w+, /, "")}?
              </p>
            </div>
            <CourseRecords editions={allEditions} />
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="section section-sand" id="past">
          <div className="container">
            <div className="section-head reveal">
              <p className="eyebrow">Hall of fame · पिछले परिणाम</p>
              <h2>Past editions: winners &amp; certificates</h2>
              <p className="muted">
                Pick a year to see the podium in every category, and download your old timing certificate with your BIB
                number. पुराने सर्टिफिकेट के लिए साल चुनें।
              </p>
              {e.pastResultsGaps?.map((g) => (
                <p key={g.label} className="muted pr-gapline">
                  {g.label}: non-timed, invite-only runs due to COVID, so no results.
                </p>
              ))}
            </div>
            <PastResults editions={past} gaps={e.pastResultsGaps} />
          </div>
        </section>
      )}

      <section className="section">
        <div className="container narrow center">
          <Link href={`${e.basePath}/pace-calculator`} className="link">
            Planning your next run? Try the pace calculator →
          </Link>
        </div>
      </section>
    </>
  );
}
