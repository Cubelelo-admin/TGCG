// Race-morning blocks shared by the Race day page (as sections) and the Race ready page (inside pop-ups):
// When to be where, Pay attention to the following points, Before you leave home, What to wear and bring.

import Link from "next/link";
import Bi from "@/site/components/Bi";
import { directionsUrl, hasVenueMap } from "@/site/components/VenueMap";
import type { EventConfig, ProgrammeItem } from "@/site/content/types";
import { routeLink } from "@/site/lib/event";
import { leaveHomeChecklist as checklist } from "@/site/content/checklist";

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

// "3:30 AM" → minutes after midnight, for ordering the whole-morning timeline
const toMin = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(t.trim());
  if (!m) return Number.MAX_SAFE_INTEGER;
  return ((+m[1] % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + +m[2];
};

export const hasEventTimeline = (e: EventConfig) => !!e.raceDay?.programme?.length && hasTimings(e);

// "8:15 AM" → "– 8:15 AM"; a word ("onwards") is shown as is
const endText = (end: string) => (/^\d/.test(end) ? `– ${end}` : end);

/** One programme item that has a picture: a card with the image, kicker, title, presenter, place and sponsor. */
function ProgrammeCard({ it }: { it: ProgrammeItem }) {
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={it.thumb} alt={`${it.title}${it.by ? ` by ${it.by}` : ""}`} loading="lazy" decoding="async" />
  );
  return (
    <article className="stage-show">
      {it.video ? (
        <a
          href={`https://www.youtube.com/watch?v=${it.video}`}
          target="_blank"
          rel="noopener noreferrer"
          className="stage-show-thumb"
          aria-label={`Watch: ${it.title}`}
        >
          {img}
          <span className="stage-show-play">▶ Watch on YouTube</span>
        </a>
      ) : (
        <div className="stage-show-thumb">{img}</div>
      )}
      <div className="stage-show-body">
        {it.kicker && <p className="stage-show-kicker">{it.kicker}</p>}
        <h3>{it.titleHi ? `${it.titleHi} (${it.title})` : it.title}</h3>
        {it.tagline && <p className="stage-show-tagline">{it.tagline}</p>}
        {it.by && <p className="stage-show-by">by {it.by}</p>}
        {it.place && <p className="stage-show-by">📍 {it.place}</p>}
        {it.text && (
          <p>
            {it.text}
            {it.textHi && <span className="hi"> {it.textHi}</span>}
          </p>
        )}
        {it.supportedBy && (
          <p className="stage-show-support">
            <span>
              Supported by <strong>{it.supportedBy}</strong>
            </span>
            {it.supportedByLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={it.supportedByLogo} alt={`${it.supportedBy} logo`} loading="lazy" decoding="async" />
            )}
          </p>
        )}
      </div>
    </article>
  );
}

/** The whole morning in one list: every race's assembly, warm-up, flag off and course close, plus the event programme. */
export function EventTimeline({ e }: { e: EventConfig }) {
  type Row = { time: string; race?: (typeof e.races)[number]; text: string; start?: boolean };
  const rows: Row[] = [];
  for (const r of e.races) {
    if (r.assemble) rows.push({ time: r.assemble, race: r, text: "assemble at the start area" });
    if (r.warmup) rows.push({ time: r.warmup, race: r, text: "warm-up Zumba" });
    if (r.start) rows.push({ time: r.start, race: r, text: "flag off 🏁", start: true });
    if (r.endBy) rows.push({ time: r.endBy, race: r, text: "course closes" });
  }
  const prog = (e.raceDay?.programme ?? []).map((p) => ({ time: p.time, prog: p }));
  // Stable sort: at the same time, races come first, then the programme in the order it is written
  const items = [...rows, ...prog].sort((a, b) => toMin(a.time) - toMin(b.time));

  return (
    <ol className="event-timeline reveal">
      {items.map((it, i) => {
        if (!("prog" in it)) {
          return (
            <li
              key={`${it.race?.slug}-${it.text}`}
              className={it.start ? "event-timeline-start" : undefined}
              style={{ "--race": it.race?.color } as React.CSSProperties}
            >
              <time>{it.time}</time>
              <span>
                <b className="event-timeline-race">{it.race?.distance}</b> {it.race?.name}: {it.text}
                {it.text === "course closes" && it.race?.cutoff ? ` (cut-off ${it.race.cutoff})` : ""}
              </span>
            </li>
          );
        }
        const p = it.prog;
        const time = (
          <time>
            {p.time}
            {p.end && <span>{endText(p.end)}</span>}
          </time>
        );
        if (p.thumb) {
          return (
            <li key={`prog-${i}`} className="event-timeline-show">
              {time}
              <ProgrammeCard it={p} />
            </li>
          );
        }
        return (
          <li key={`prog-${i}`} className="event-timeline-prog">
            {time}
            <span>
              <b className="event-timeline-icon" aria-hidden="true">
                {p.icon ?? "⭐"}
              </b>
              <strong>{p.title}</strong>
              {p.titleHi && <span className="hi-inline"> · {p.titleHi}</span>}
              {p.by && <> by {p.by}</>}
              {p.place && <span className="event-timeline-place"> · 📍 {p.place}</span>}
              {p.link && (
                <>
                  {" "}
                  <Link href={`${e.basePath}${p.link.href}`} className="link">
                    {p.link.label} →
                  </Link>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ol>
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
