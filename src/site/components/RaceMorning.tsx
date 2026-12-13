// Race-morning blocks shared by the Race day page (as sections) and the Race ready page (inside pop-ups):
// When to be where, Pay attention to the following points, Before you leave home, What to wear and bring.

import Link from "next/link";
import Bi from "@/site/components/Bi";
import { directionsUrl, hasVenueMap } from "@/site/components/VenueMap";
import type { EventConfig } from "@/site/content/types";
import { routeLink } from "@/site/lib/event";

const checklist: { en: string; hi: string }[] = [
  { en: "Pin your BIB on the front of your T-shirt, fully visible", hi: "BIB को टी-शर्ट के सामने साफ़ दिखने वाली जगह पर लगाएँ" },
  { en: "Don't fold or bend the timing chip on the BIB", hi: "BIB पर लगी टाइमिंग चिप को मोड़ें नहीं" },
  { en: "Write your emergency contact on the back of the BIB", hi: "BIB के पीछे आपातकालीन संपर्क नंबर लिखें" },
  { en: "Reach the venue before your assembly time", hi: "असेंबली समय से पहले स्थल पर पहुँचें" },
  { en: "Light breakfast 1.5–2 hours before your start", hi: "शुरू होने से 1.5–2 घंटे पहले हल्का नाश्ता करें" },
  { en: "Wear shoes and clothes you've already trained in", hi: "वही जूते और कपड़े पहनें जिनमें आपने अभ्यास किया है" },
  { en: "Drink water at the aid stations, even if you aren't thirsty", hi: "प्यास न लगे तब भी पानी स्टेशन पर पानी पिएँ" },
  { en: "Feeling unwell? Stop and tell the nearest volunteer or medic", hi: "तबीयत ठीक न लगे तो रुकें और नज़दीकी वॉलंटियर/मेडिकल टीम को बताएँ" },
];

export const hasTimings = (e: EventConfig) => e.races.some((r) => r.assemble || r.start);
export const hasNotes = (e: EventConfig) => !!e.raceDay?.points?.length || e.races.some((r) => r.courseNote);

/** When to be where: one timeline card per race. */
export function MorningTimeline({ e }: { e: EventConfig }) {
  const timed = e.races.filter((r) => r.assemble || r.start);
  if (!timed.length) {
    return (
      <div className="coming-soon">
        <strong>Race-day timings will be published soon.</strong>
        <span className="hi">रेस डे का समय जल्द ही घोषित होगा।</span>
      </div>
    );
  }
  return (
    <div className="timeline-grid">
      {timed.map((r) => (
        <article key={r.slug} className="timeline-card reveal" style={{ "--race": r.color } as React.CSSProperties}>
          <header>
            <span className="th-dist">{r.distance}</span>
            <h3>{r.name}</h3>
          </header>
          <ol className="timeline">
            {r.assemble && (
              <li>
                <time>{r.assemble}</time> Assemble at the start area
              </li>
            )}
            {r.warmup && (
              <li>
                <time>{r.warmup}</time> Warm-up Zumba
              </li>
            )}
            {r.start && (
              <li className="timeline-start">
                <time>{r.start}</time> Flag off 🏁
              </li>
            )}
            {r.endBy && (
              <li>
                <time>{r.endBy}</time> Course closes{r.cutoff ? ` (cut-off ${r.cutoff})` : ""}
              </li>
            )}
          </ol>
        </article>
      ))}
    </div>
  );
}

/** Pay attention to the following points: start, punctuality, rules, and the tracks. */
export function NotePoints({ e }: { e: EventConfig }) {
  const hasMap = hasVenueMap(e);
  const coursed = e.races.filter((r) => r.courseNote);
  return (
    <>
      <ul className="note-list reveal">
        <li>
          <span>
            All {e.races.length} category runs start from <strong>{e.venue.name}</strong>
            {e.venue.detail ? `, ${e.venue.detail.split(",")[0]}` : ""}
            {hasMap && (
              <>
                {" · "}
                <a href={directionsUrl(e)} target="_blank" rel="noopener noreferrer" className="link">
                  Google Maps ↗
                </a>
              </>
            )}
          </span>
          <span className="hi">
            सभी {e.races.length} श्रेणियों की दौड़ {e.venue.nameHi ?? e.venue.name} से शुरू होंगी
          </span>
        </li>
        {e.raceDay?.points?.map((p) => (
          <li key={p.en} className={p.strong ? "note-strong" : undefined}>
            <span>{p.strong ? <strong>{p.en}</strong> : p.en}</span>
            {p.hi && <span className="hi">{p.hi}</span>}
          </li>
        ))}
      </ul>

      {coursed.length > 0 && (
        <div className="note-tracks reveal">
          <h3>Tracks · ट्रैक</h3>
          {e.raceDay?.tracksIntro?.map((t) => (
            <p key={t.en}>
              {t.en}
              {t.hi && <span className="hi">{t.hi}</span>}
            </p>
          ))}
          <ul className="note-courses">
            {coursed.map((r) => {
              const link = routeLink(e, r);
              return (
                <li key={r.slug} style={{ "--race": r.color } as React.CSSProperties}>
                  <span className="race-dot" aria-hidden="true" />
                  <div>
                    <span>{r.courseNote}</span>
                    {r.courseNoteHi && <span className="hi">{r.courseNoteHi}</span>}
                  </div>
                  {link &&
                    (link.external ? (
                      <a href={link.href} target="_blank" rel="noopener noreferrer" className="link">
                        Course ↗
                      </a>
                    ) : (
                      <Link href={link.href} className="link">
                        Course map →
                      </Link>
                    ))}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {e.rules && (
        <p className="center mt">
          <Link href={`${e.basePath}/rules`} className="link">
            Read all rules &amp; FAQ →
          </Link>
        </p>
      )}
    </>
  );
}

/** Before you leave home: the checklist. */
export function LeaveHomeChecklist() {
  return (
    <ul className="check-list check-list-dark">
      {checklist.map((c) => (
        <li key={c.en}>
          <Bi en={c.en} hi={c.hi} stack />
        </li>
      ))}
    </ul>
  );
}

/** What to wear and bring: one card per group (raceDay.wearBring). */
export function WearBring({ e }: { e: EventConfig }) {
  if (!e.raceDay?.wearBring) return null;
  return (
    <>
      <div className="info-grid">
        {e.raceDay.wearBring.map((g) => (
          <article key={g.title} className="info-card reveal">
            <h3>
              {g.icon} {g.title}
            </h3>
            {g.titleHi && <p className="hi">{g.titleHi}</p>}
            <ul className="plain">
              {g.items.map((it) => (
                <li key={it.en}>{it.hi ? <Bi en={it.en} hi={it.hi} stack /> : it.en}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      {e.bibCollection?.clipsVideo && (
        <p className="center mt">
          <Link href={`${e.basePath}/race-info#bib`} className="link">
            📌 Watch: how to pin your BIB with the clips →
          </Link>
        </p>
      )}
    </>
  );
}
