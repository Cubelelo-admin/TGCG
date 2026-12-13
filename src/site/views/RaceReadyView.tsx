// "Race ready" page for registered runners (/raipur/race-ready): BIB number, BIB collection, pacers, ambassadors, race tools.

import Link from "next/link";
import Bi from "@/site/components/Bi";
import BibSearch from "@/site/components/BibSearch";
import BibVenue from "@/site/components/BibVenue";
import BibClipsVideo from "@/site/components/BibClipsVideo";
import InfoPopups, { type InfoPopup } from "@/site/components/InfoPopups";
import { hasNotes, LeaveHomeChecklist, MorningTimeline, NotePoints, WearBring } from "@/site/components/RaceMorning";
import YouTube from "@/site/components/YouTube";
import { directionsUrl, hasVenueMap } from "@/site/components/VenueMap";
import Image from "next/image";
import PageHero from "@/site/components/PageHero";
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
    {
      icon: "🏁",
      title: "Race-day guide",
      titleHi: "रेस डे गाइड",
      text: "Report times, parking, bag drop and the morning timeline, step by step.",
      href: `${p}/race-day`,
      cta: "Read the guide",
      more: ruleLink("general", "Race rules"),
    },
    ...(baggage
      ? [
          {
            icon: "🎒",
            title: "Baggage counter & lost and found",
            titleHi: "सामान काउंटर और खोया-पाया",
            text: `${baggage.hours ? `Open ${baggage.hours}. ` : ""}Leave your bag before your race and collect it after. Lost something? Check here.`,
            href: hasRule("baggage-lost-found") ? `${p}/rules#baggage-lost-found` : `${p}/race-day`,
            cta: "Read the rules",
            more: {
              href: `https://www.google.com/maps/dir/?api=1&destination=${baggage.lat},${baggage.lng}`,
              label: "Directions",
              external: true,
            },
          },
        ]
      : []),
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
    {
      icon: "📸",
      title: "Results & race photos",
      titleHi: "परिणाम और फ़ोटो",
      text: `Results and your e-certificate go live on the Results page after the race. ${raceReady.photos}`,
      href: `${p}/results`,
      cta: "See results",
      more: ruleLink("protests", "Result disputes / protests"),
    },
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

  // Race morning, in pop-ups (the same blocks as the Race day page), so this page stays short.
  const morning: InfoPopup[] = [
    {
      id: "when",
      icon: "⏰",
      title: "When to be where",
      titleHi: "कब, कहाँ पहुँचें",
      text: "Assembly, warm-up and flag-off time for your race.",
      body: <MorningTimeline e={e} />,
    },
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

  return (
    <>
      <PageHero
        eyebrow={`${e.shortName} ${e.edition} · ${e.dateLabel}`}
        title="You're registered. Get race-ready."
        subtitle="Your BIB number, where to collect it, the race venue, your pacers and ambassadors, and the tools to plan your race. पंजीकरण के बाद की पूरी जानकारी।"
      >
        <nav className="jump-links" aria-label="On this page">
          <a href="#race-morning">Race morning</a>
          <a href="#your-bib">Your BIB number</a>
          <a href="#collect">BIB collection</a>
          <a href="#pacers">Pacers</a>
          <a href="#ambassadors">Ambassadors</a>
          <a href="#venue">Venue &amp; timings</a>
          <a href="#tools">Race tools</a>
        </nav>
      </PageHero>

      {/* ---------- Race morning, in pop-ups ---------- */}
      <section className="section section-tight-top" id="race-morning">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Race morning · रेस की सुबह</p>
            <h2>Know your race morning</h2>
            <p className="muted">Tap a card to open it. कार्ड पर टैप करें।</p>
          </div>
          <InfoPopups items={morning} />
        </div>
      </section>

      {/* ---------- 1. BIB number ---------- */}
      <section className="section" id="your-bib">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 1 · बिब नंबर</p>
            <h2>Know your BIB number</h2>
          </div>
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
        </div>
      </section>

      {/* ---------- 2. BIB collection ---------- */}
      <section className="section section-sand" id="collect">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 2 · बिब कलेक्शन</p>
            <h2>Where to collect your BIB</h2>
          </div>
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

      {/* ---------- 3. Pacers ---------- */}
      <section className="section" id="pacers">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 3 · पेसर</p>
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

      {/* ---------- 4. Race tools ---------- */}
      <section className="section section-sand" id="tools">
        <div className="container">
          <div className="section-head reveal">
            <p className="eyebrow">Step 4 · तैयारी</p>
            <h2>Plan your race</h2>
            <p className="muted">Everything else you need before race day, in one place.</p>
          </div>
          <div className={s.tools}>
            {/* Full-width card: venue on the left, start times on the right (stacks on phones) */}
            <article className={`${s.tool} ${s.toolStatic} ${s.venueCard} reveal`} id="venue">
              <div className={s.venueInfo}>
                <span className={s.toolIcon} aria-hidden="true">
                  📍
                </span>
                <h3>
                  <Bi en="Venue & timings" hi="स्थान और समय" />
                </h3>
                <p>
                  <strong>{e.venue.name}</strong>, {e.venue.detail}
                  <br />
                  <span className="muted">
                    {e.dateLabel} · every race starts and finishes here. Races start on the dot.
                  </span>
                </p>
                <div className={s.venueActions}>
                  {hasMap && (
                    <a href={directionsUrl(e)} target="_blank" rel="noopener noreferrer" className="btn btn-dark">
                      Directions ↗
                    </a>
                  )}
                  <Link href={`${p}/race-info#timings`} className={s.toolCta}>
                    All timings →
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
            {tools.map((t, i) => (
              <ToolCard key={t.href} t={t} wide={tools.length % 4 === 2 && i >= tools.length - 2} />
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Help ---------- */}
      <section className="section">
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
    </>
  );
}
