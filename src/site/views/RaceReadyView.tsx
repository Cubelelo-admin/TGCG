// "Race ready" page for registered runners (/raipur/race-ready), in the order the runner does things:
// 1 BIB number + collection, 2 prep (checklists, race tools), 3 race morning (venue, start times, when to be where),
// 4 TGCG Social Street, the post-run area (stalls, results); then pacers and ambassadors.

import Link from "next/link";
import Bi from "@/site/components/Bi";
import BibSearch from "@/site/components/BibSearch";
import BibVenue from "@/site/components/BibVenue";
import BibClipsVideo from "@/site/components/BibClipsVideo";
import InfoPopups, { type InfoPopup } from "@/site/components/InfoPopups";
import Sponsors from "@/site/components/Sponsors";
import {
  EventTimeline,
  hasEventTimeline,
  hasNotes,
  LeaveHomeChecklist,
  MorningTimeline,
  NotePoints,
  WearBring,
} from "@/site/components/RaceMorning";
import YouTube from "@/site/components/YouTube";
import { directionsUrl, hasVenueMap } from "@/site/components/VenueMap";
import Image from "next/image";
import PageHero from "@/site/components/PageHero";
import RacePhotos from "@/site/components/RacePhotos";
import { raceReady, type Pacer } from "@/site/content/raipur/race-ready";
import type { EventConfig } from "@/site/content/types";
import { organiser } from "@/site/content/organiser";
import { waLink } from "@/site/lib/event";
import s from "@/site/components/RaceReady.module.css";

const RACE_KM: Record<Pacer["race"], number> = { "42K": 42.195, "21K": 21.0975, "10K": 10 };
const RACE_LABEL: Record<Pacer["race"], string> = { "42K": "Full marathon · 42 KM", "21K": "Half marathon · 21 KM", "10K": "10 KM" };

// "4:30" → "6:24 /km"
function pacePerKm(p: Pacer) {
  const [h, m] = p.time.split(":").map(Number);
  const secPerKm = Math.round(((h * 60 + m) * 60) / RACE_KM[p.race]);
  return `${Math.floor(secPerKm / 60)}:${String(secPerKm % 60).padStart(2, "0")} /km`;
}

function PacerCards({ pacers }: { pacers: Pacer[] }) {
  const order = ["42K", "21K", "10K"];
  const sorted = [...pacers].sort((a, b) => order.indexOf(a.race) - order.indexOf(b.race) || a.time.localeCompare(b.time));
  return (
    <ul className={s.pacers}>
      {sorted.map((p) => (
        <li key={p.reel}>
          <a href={p.reel} target="_blank" rel="noopener noreferrer" className={`${s.pacer} reveal`}>
            <span className={s.pacerThumb}>
              <Image src={p.thumb} alt={`${p.name}, pacer`} width={360} height={640} sizes="(max-width: 600px) 45vw, 220px" />
              <span className={s.pacerPlay} aria-hidden="true">
                ▶
              </span>
            </span>
            <span className={s.pacerBody}>
              <span className={s.pacerRace}>{RACE_LABEL[p.race]}</span>
              <strong className={s.pacerTime}>{p.time} hrs</strong>
              <span className={s.pacerName}>{p.name}</span>
              <span className="muted">{pacePerKm(p)}</span>
              <span className={s.pacerCta}>Watch reel ↗</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

type ToolLink = { href: string; label: string; external?: boolean };
type Tool = {
  icon: string;
  title: string;
  titleHi: string;
  text: string;
  href: string;
  cta: string;
  external?: boolean; // opens in a new tab (PDF)
  more?: ToolLink; // small second link (Rules & FAQ, directions) under the main one
};

// The card's main link covers the whole card (s.toolMain::after); the "more" link sits above it.
function ToolCard({ t, wide }: { t: Tool; wide?: boolean }) {
  const more = t.more;
  return (
    <article className={`${s.tool} ${wide ? s.toolWide : ""} reveal`}>
      <span className={s.toolIcon} aria-hidden="true">
        {t.icon}
      </span>
      <h3>
        <Bi en={t.title} hi={t.titleHi} />
      </h3>
      <p className="muted">{t.text}</p>
      <div className={s.toolLinks}>
        {t.external ? (
          <a href={t.href} target="_blank" rel="noopener noreferrer" className={`${s.toolCta} ${s.toolMain}`}>
            {t.cta} ↗
          </a>
        ) : (
          <Link href={t.href} className={`${s.toolCta} ${s.toolMain}`}>
            {t.cta} →
          </Link>
        )}
        {more &&
          (more.external ? (
            <a href={more.href} target="_blank" rel="noopener noreferrer" className={s.toolMore}>
              {more.label} ↗
            </a>
          ) : (
            <Link href={more.href} className={s.toolMore}>
              {more.label} →
            </Link>
          ))}
      </div>
    </article>
  );
}

export default function RaceReadyView({ e }: { e: EventConfig }) {
  const bib = e.bibCollection;
  const timed = e.races.filter((r) => r.start);
  const p = e.basePath;
  const hasMap = hasVenueMap(e);

  // Extra links to the Rules & FAQ page, only when that section / the FAQ exists
  const hasRule = (id: string) => !!e.rules?.sections.some((r) => r.id === id);
  const hasFaq = !!e.rules?.faq.length;
  const faqLink = (label: string): ToolLink | undefined => (hasFaq ? { href: `${p}/rules#faq`, label } : undefined);
  const ruleLink = (id: string, label: string): ToolLink | undefined =>
    hasRule(id) ? { href: `${p}/rules#${id}`, label } : undefined;
  const baggage = e.raceDay?.baggageCounter;

  const tools: Tool[] = [
    {
      icon: "🗺️",
      title: "Course map",
      titleHi: "कोर्स मैप",
      text: "Interactive route for your race: water stations, U-turns, medical points and toilets.",
      href: `${p}/course-map`,
      cta: "Open the course map",
      more: faqLink("Toilets, water & medical FAQ"),
    },
    {
      icon: "📈",
      title: "Pace calculator",
      titleHi: "पेस कैलकुलेटर",
      text: "Enter your target time and get the pace per km, plus split times along the course.",
      href: `${p}/pace-calculator`,
      cta: "Plan your pace",
    },
    ...(e.rules
      ? [
          {
            icon: "📋",
            title: "Rules & FAQ",
            titleHi: "नियम",
            text: "BIB rules, collecting for someone else, refunds and common questions.",
            href: `${p}/rules`,
            cta: "Read the rules",
          },
        ]
      : []),
    ...(e.facilities
      ? [
          {
            icon: "🎽",
            title: "Facilities for all participants",
            titleHi: "सभी श्रेणी में प्रतिभागी को मिलने वाली सुविधा",
            text: "Medal, timing chip, dry-fit T-shirt, breakfast and everything else every runner gets.",
            href: `${p}/race-info#facilities`,
            cta: "See all facilities",
            more: faqLink("Medal & certificate FAQ"),
          },
        ]
      : []),
    ...(e.prizes
      ? [
          {
            icon: "💰",
            title: "Prize money",
            titleHi: "नकद पुरस्कार",
            text: "Run fast, win big. Prize money for the competitive category, same amount for men and women.",
            href: `${p}/races#prizes`,
            cta: "See prize money",
            more: ruleLink("prize-money", "Prize money rules"),
          },
        ]
      : []),
    ...(e.nav.some((n) => n.href === "/training")
      ? [
          {
            icon: "🏃",
            title: "Free training",
            titleHi: "ट्रेनिंग",
            text: "Training sessions and videos by the LetsRun team for the weeks before the race.",
            href: `${p}/training`,
            cta: "Start training",
          },
        ]
      : []),
    ...(e.links.raceInfoPdf
      ? [
          {
            icon: "📄",
            title: "Race-day guide (PDF)",
            titleHi: "गाइड डाउनलोड करें",
            text: "All race information in one file. Save it on your phone in case the signal at the venue is weak.",
            href: e.links.raceInfoPdf,
            cta: "Download PDF",
            external: true,
          },
        ]
      : []),
  ];

  // Results & race photos: the last card of the post-run step
  const results: Tool = {
    icon: "⏱️",
    title: "Results & certificate",
    titleHi: "परिणाम और सर्टिफिकेट",
    text: "Your finish time and e-certificate go live on the Results page after the race.",
    href: `${p}/results`,
    cta: "See results",
    more: ruleLink("protests", "Result disputes / protests"),
  };

  // Step 3, race morning pop-ups (the same blocks as the Race day page): the start notes and the baggage counter.
  const raceMorning: InfoPopup[] = [
    ...(hasNotes(e)
      ? [
          {
            id: "note",
            icon: "⚠️",
            title: "Pay attention to the following points",
            titleHi: "ध्यान दें",
            text: "Start point, punctuality, the tracks and the rules.",
            body: <NotePoints e={e} />,
          },
        ]
      : []),
    ...(baggage
      ? [
          {
            id: "baggage",
            icon: "🎒",
            title: "Baggage counter & lost and found",
            titleHi: "सामान काउंटर और खोया-पाया",
            text: `${baggage.hours ? `Open ${baggage.hours}. ` : ""}Leave your bag before your race, collect it after.`,
            body: (
              <div className="info-card">
                <p>
                  {baggage.hours && (
                    <>
                      Open <strong>{baggage.hours}</strong>.{" "}
                    </>
                  )}
                  Leave your bag at the counter before your race and collect it after you finish. Lost something? Ask
                  here.
                  <span className="hi">दौड़ से पहले अपना सामान काउंटर पर जमा करें और दौड़ के बाद ले लें।</span>
                </p>
                <p className={s.venueActions}>
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${baggage.lat},${baggage.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-dark"
                  >
                    Directions ↗
                  </a>
                  {hasRule("baggage-lost-found") && (
                    <Link href={`${p}/rules#baggage-lost-found`} className="link">
                      Baggage rules →
                    </Link>
                  )}
                </p>
              </div>
            ),
          },
        ]
      : []),
  ];

  // Step 2, prep pop-ups: the checklist, what to wear, the course video.
  const prep: InfoPopup[] = [
    {
      id: "leave",
      icon: "✅",
      title: "Before you leave home",
      titleHi: "घर से निकलने से पहले",
      text: "BIB, timing chip, breakfast and the checklist for race morning.",
      body: <LeaveHomeChecklist />,
    },
    ...(e.raceDay?.wearBring
      ? [
          {
            id: "wear",
            icon: "👟",
            title: "What to wear and bring",
            titleHi: "क्या पहनें, क्या लाएँ",
            text: "Shoes, BIB and timing chip, a layer for the morning chill, and what to leave at home.",
            body: <WearBring e={e} />,
          },
        ]
      : []),
    ...(e.raceDay?.courseVideo
      ? [
          {
            id: "course-video",
            icon: "🎬",
            title: "Course guide video",
            titleHi: "कोर्स गाइड वीडियो",
            text: "Watch the route before you run it.",
            body: <YouTube id={e.raceDay.courseVideo} title={`${e.shortName} course guide`} />,
          },
        ]
      : []),
  ];

  // The four steps, in the order the runner does them (the timeline in the hero)
  const when = raceReady.stepWhen;
  const steps = [
    { href: "#collect", label: "BIB collection", labelHi: "बिब कलेक्शन", when: when.bib },
    { href: "#prep", label: "Prep for the run", labelHi: "तैयारी", when: when.prep },
    { href: "#race-morning", label: "Race morning: when & where", labelHi: "रेस की सुबह", when: when.race },
    { href: "#carnival", label: "TGCG Social Street", labelHi: "रेस के बाद", when: when.carnival },
  ];
  const carnival = raceReady.carnival;

  return (
    <>
      <PageHero
        eyebrow={`${e.shortName} ${e.edition} · ${e.dateLabel}`}
        title="You're registered. Get race-ready."
        subtitle="Four steps, in the order you'll do them: collect your BIB, get ready, run, then stay for TGCG Social Street. बिब लेने से लेकर रेस के बाद की TGCG सोशल स्ट्रीट तक, क्रम से।"
      >
        <ol className={s.journey} aria-label="Your race-ready steps">
          {steps.map((st, i) => (
            <li key={st.href}>
              <a href={st.href}>
                <span className={s.journeyN} aria-hidden="true">
                  {i + 1}
                </span>
                <span className={s.journeyText}>
                  <strong>{st.label}</strong>
                  <span>
                    {st.when} · {st.labelHi}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ol>
        <nav className="jump-links" aria-label="Also on this page">
          {e.links.raceReadyPdf && (
            <a href={e.links.raceReadyPdf} download className="jump-pdf">
              ⬇ Download Race ready PDF
            </a>
          )}
          <a href="#pacers">Pacers</a>
          {raceReady.ambassadors.length > 0 && <a href="#ambassadors">Ambassadors</a>}
        </nav>
      </PageHero>

      {/* ---------- Step 1. BIB number + BIB collection ---------- */}
      <section className="section section-tight-top" id="collect">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 1 · {when.bib} · बिब कलेक्शन</p>
            <h2>Collect your BIB</h2>
            <p className="muted">First get your BIB number, then collect your BIB and race kit at the venue.</p>
          </div>
          <h3 className={`${s.partHead} ${s.partFirst}`} id="your-bib">
            <Bi en="Know your BIB number" hi="बिब नंबर" />
          </h3>
          <div className="info-grid">
            <article className="info-card reveal">
              <h3>How you get it</h3>
              <ol className={s.steps}>
                <li>
                  Your <strong>WhatsApp message and email</strong> after registering are your confirmation. Save them and
                  check your name, race and T-shirt size.
                </li>
                <li>
                  On <strong>{raceReady.bibMessageDay}</strong>, one day before BIB collection, you get an email / SMS with
                  your <strong>BIB number</strong>. Want it sooner? Look it up here with a WhatsApp code.
                </li>
                <li>
                  <strong>Keep that message on your phone.</strong> You must show it to collect your BIB and race kit.
                </li>
              </ol>
              <p className={s.senderNote}>
                <span aria-hidden="true">📲</span>
                <span>
                  Our WhatsApp messages come from <strong>+91 {organiser.whatsappSenderNumber}</strong>, not from the
                  helpline number {organiser.whatsappNumber}. Look for that chat on your phone.
                  <span className="hi">
                    हमारे WhatsApp संदेश <strong>+91 {organiser.whatsappSenderNumber}</strong> से आते हैं, हेल्पलाइन
                    नंबर {organiser.whatsappNumber} से नहीं। अपने फ़ोन में यही चैट देखें।
                  </span>
                </span>
              </p>
              <p className="hi">
                {raceReady.bibMessageDay} को आपका बिब नंबर ईमेल / SMS से आएगा। बिब लेने के लिए यह संदेश दिखाना ज़रूरी है।
              </p>
              <a
                href={waLink(e, `Hi, I registered for ${e.shortName} ${e.edition} but haven't received my confirmation.`)}
                target="_blank"
                rel="noopener noreferrer"
                className="link"
              >
                No confirmation? Message us on WhatsApp ↗
              </a>
            </article>
            <BibSearch event={e.slug} corporateViaHr={bib?.corporateViaHr} />
          </div>

          <h3 className={s.partHead}>
            <Bi en="Where to collect your BIB" hi="बिब कहाँ से लें" />
          </h3>
          {bib ? (
            <div className="info-grid">
              <article className="info-card reveal">
                <h3>Venue &amp; timings</h3>
                <BibVenue bib={bib} />
                <ul className="plain">
                  {bib.slots.map((sl) => (
                    <li key={sl.day}>
                      🗓 <strong>{sl.day}</strong> · {sl.time}
                    </li>
                  ))}
                </ul>
                {e.links.bibVenueMap && (
                  <a href={e.links.bibVenueMap} target="_blank" rel="noopener noreferrer" className="btn btn-dark">
                    Open in Google Maps ↗
                  </a>
                )}
              </article>
              <article className="info-card reveal">
                <h3>What to bring</h3>
                <ul className="plain">
                  <li>📩 Your confirmation email / SMS with your BIB number</li>
                  <li>🪪 Your photo ID (Aadhaar, PAN or passport)</li>
                </ul>
                <p className="hi">BIB नंबर वाला ईमेल / SMS और फ़ोटो ID साथ लाएँ।</p>
                <div className={s.warn}>
                  ⚠️ This is the <strong>only</strong> time to collect. BIBs are <strong>not posted</strong> and{" "}
                  <strong>not given on race day</strong>.
                  <span className="hi">बिब रेस डे पर नहीं मिलेगा।</span>
                </div>
                <p className="note">
                  <strong>Can&apos;t come?</strong> Someone else can collect for you with a soft copy of your confirmation and
                  your photo ID. One person can collect for themselves + one more person only.
                  {e.rules && (
                    <>
                      {" "}
                      <Link href={`${p}/rules#bib-collection`} className="link">
                        Read the rule →
                      </Link>
                    </>
                  )}
                </p>
                {bib.note && (
                  <p className="note">
                    🏢 {bib.note}
                    {bib.noteHi && <span className="hi">{bib.noteHi}</span>}
                  </p>
                )}
              </article>
            </div>
          ) : (
            <p className="muted center">Dates and venue will be announced closer to race day.</p>
          )}
          {bib?.clipsVideo && (
            <div className={`info-card ${s.clips} reveal`}>
              <BibClipsVideo id={bib.clipsVideo} />
            </div>
          )}
        </div>
      </section>

      {/* ---------- Step 2. Prep for the run ---------- */}
      <section className="section section-sand" id="prep">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 2 · {when.prep} · तैयारी</p>
            <h2>Prep for your run</h2>
            <p className="muted">
              Lay out your kit, check the course and plan your pace. Tap a card to open it. कार्ड पर टैप करें।
            </p>
          </div>
          <InfoPopups items={prep} />
          <h3 className={s.partHead} id="tools">
            <Bi en="Plan your race" hi="रेस की योजना" />
          </h3>
          <div className={s.tools}>
            {tools.map((t, i) => (
              <ToolCard key={t.href} t={t} wide={tools.length % 4 === 2 && i >= tools.length - 2} />
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Step 3. Race morning: timings and where to be ---------- */}
      <section className="section" id="race-morning">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 3 · {when.race} · रेस की सुबह</p>
            <h2>Race morning: when and where to be</h2>
            <p className="muted">Every race starts and finishes at the venue below. Races start on the dot.</p>
          </div>
          {/* Venue on the left, start times on the right (stacks on phones) */}
          <article className={`${s.tool} ${s.toolStatic} ${s.venueCard} reveal`} id="venue">
            <div className={s.venueInfo}>
              <span className={s.toolIcon} aria-hidden="true">
                📍
              </span>
              <h3>
                <Bi en="Venue & start times" hi="स्थान और समय" />
              </h3>
              <p>
                <strong>{e.venue.name}</strong>, {e.venue.detail}
                <br />
                <span className="muted">{e.dateLabel}</span>
              </p>
              <div className={s.venueActions}>
                {hasMap && (
                  <a href={directionsUrl(e)} target="_blank" rel="noopener noreferrer" className="btn btn-dark">
                    Directions ↗
                  </a>
                )}
                <Link href={`${p}/race-day`} className={s.toolCta}>
                  Full race-day guide →
                </Link>
                {hasFaq && (
                  <Link href={`${p}/rules#faq`} className={s.toolMore}>
                    Parking &amp; cut-off FAQ →
                  </Link>
                )}
              </div>
            </div>
            {timed.length > 0 && (
              <ul className={`${s.times} ${s.venueTimes}`}>
                {timed.map((r) => (
                  <li key={r.slug}>
                    <span>{r.distance}</span>
                    <strong>{r.start}</strong>
                  </li>
                ))}
              </ul>
            )}
          </article>

          {hasEventTimeline(e) ? (
            // The whole morning in one list (races + stage programme), with the race-morning cards beside it
            <>
              <h3 className={s.partHead} id="timeline">
                <Bi en="The whole morning, in order" hi="पूरी सुबह का कार्यक्रम" />
              </h3>
              <div className={raceMorning.length > 0 ? s.morningGrid : undefined}>
                <EventTimeline e={e} />
                {raceMorning.length > 0 && (
                  <aside className={s.morningSide}>
                    <InfoPopups items={raceMorning} />
                  </aside>
                )}
              </div>
            </>
          ) : (
            <>
              <h3 className={s.partHead}>
                <Bi en="When to be where" hi="कब, कहाँ पहुँचें" />
              </h3>
              <MorningTimeline e={e} />
              {raceMorning.length > 0 && (
                <div className={s.partPopups}>
                  <InfoPopups items={raceMorning} />
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ---------- Step 4. TGCG Social Street (post-run area; was "Post-run carnival", renamed 19 Dec 2026) ---------- */}
      <section className="section section-sand" id="carnival">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 4 · {when.carnival} · रेस के बाद</p>
            <h2>TGCG Social Street</h2>
            <p className="muted">
              Finished? Don&apos;t head home yet. Water, medical help, physio and your bag are right outside; inside are
              food, recovery, shopping and games for the kids.{" "}
              <span className="hi">दौड़ के बाद रुकिए: खाना, रिकवरी, शॉपिंग और बच्चों के लिए खेल।</span>
            </p>
          </div>
          <div className={`${s.warn} ${s.carnivalAccess} reveal`}>
            🎟️ TGCG Social Street is <strong>only for BIB holders and people with a pass</strong>. Wear your BIB or carry
            your pass to get in.
            <span className="hi">TGCG सोशल स्ट्रीट में केवल BIB धारक और पास वाले लोग ही प्रवेश कर सकते हैं।</span>
            {hasRule("post-run-carnival") && (
              <>
                {" "}
                <Link href={`${p}/rules#post-run-carnival`} className="link">
                  Social Street rules →
                </Link>
              </>
            )}
          </div>

          {carnival.layoutImage && (
            <figure className={`${s.layout} reveal`}>
              <a href={carnival.layoutImage} target="_blank" rel="noopener noreferrer">
                <Image
                  src={carnival.layoutImage}
                  alt="TGCG Social Street layout: stall positions at the venue"
                  width={1600}
                  height={1000}
                  sizes="(max-width: 1200px) 100vw, 1100px"
                />
              </a>
              <figcaption className="muted">Tap the layout to open it full size. Stall numbers match the list below.</figcaption>
            </figure>
          )}

          <div className={s.stalls}>
            {carnival.groups.map((g) => (
              <article key={`${g.area}-${g.title}`} className={`${s.stallGroup} reveal`}>
                <header>
                  <span className={s.stallArea}>
                    {g.area} · {g.areaHi}
                  </span>
                  <h3>
                    <span aria-hidden="true">{g.icon}</span> {g.title}
                  </h3>
                </header>
                <ol className={s.stallList}>
                  {g.stalls.map((st) => (
                    <li key={st.n}>
                      <span className={s.stallN}>{st.n}</span>
                      <span>
                        <strong>{st.name}</strong>
                        <span className="muted">{st.text}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>

          <div className={s.afterRace}>
            <ToolCard t={results} />
            <RacePhotos e={e} />
          </div>
        </div>
      </section>

      {/* ---------- Pacers and ambassadors ---------- */}
      <section className="section" id="pacers">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">On the course · पेसर</p>
            <h2>Meet your pacers</h2>
            <p className="muted">
              Pacers run at a steady, fixed finish time and carry a flag or balloon with that time. Pick the pacer for your
              target and stay with them; they&apos;ll get you home on time.{" "}
              <span className="hi">अपने लक्ष्य समय वाले पेसर के साथ दौड़ें।</span>
            </p>
          </div>
          <PacerCards pacers={raceReady.pacers} />
          <p className="center muted mt">
            More pacers are being announced on{" "}
            <a href={e.instagram?.url ?? "https://www.instagram.com/tgcg.run/"} target="_blank" rel="noopener noreferrer" className="link">
              {e.instagram?.handle ?? "@tgcg.run"}
            </a>
            . Not sure of your target time? Try the{" "}
            <Link href={`${p}/pace-calculator`} className="link">
              pace calculator
            </Link>
            .
          </p>

          {raceReady.ambassadors.length > 0 && (
            <div className={s.subsection} id="ambassadors">
              <div className="section-head reveal">
                <p className="eyebrow">TGCG ambassadors · एंबेसडर</p>
                <h2>Meet our race ambassadors</h2>
                <p className="muted">
                  Runners from Chhattisgarh&apos;s running community who&apos;ll be out on the course with you. Say hello on
                  race day!{" "}
                  <span className="hi">रेस डे पर हमारे एंबेसडर से ज़रूर मिलें।</span>
                </p>
              </div>
              <ul className={s.pacers}>
                {raceReady.ambassadors.map((a) => (
                  <li key={a.reel}>
                    <a href={a.reel} target="_blank" rel="noopener noreferrer" className={`${s.pacer} reveal`}>
                      <span className={s.pacerThumb}>
                        <Image src={a.thumb} alt={`${a.name}, TGCG ambassador`} width={360} height={640} sizes="(max-width: 600px) 45vw, 220px" />
                        <span className={s.pacerPlay} aria-hidden="true">
                          ▶
                        </span>
                      </span>
                      <span className={s.pacerBody}>
                        <span className={s.pacerRace}>TGCG Ambassador</span>
                        <strong className={s.pacerName}>{a.name}</strong>
                        <span className={s.pacerCta}>Watch reel ↗</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* ---------- Help ---------- */}
      <section className="section section-sand">
        <div className="container narrow center reveal">
          <h2>Still have a question?</h2>
          <p className="lead">
            The LetsRun team is on WhatsApp at <strong>{e.contact.whatsappNumber}</strong>.
            <span className="hi">कोई सवाल हो तो WhatsApp करें।</span>
          </p>
          <a
            href={waLink(e, `Hi, I've registered for ${e.shortName} ${e.edition} and have a question.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-lg"
          >
            Chat on WhatsApp
          </a>
        </div>
      </section>

      <Sponsors e={e} />
    </>
  );
}
