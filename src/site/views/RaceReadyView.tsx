// "Race ready" page for registered runners (/raipur/race-ready): BIB number, BIB collection, pacers, race tools.

import Link from "next/link";
import Bi from "@/site/components/Bi";
import BibSearch from "@/site/components/BibSearch";
import BibVenue from "@/site/components/BibVenue";
import { InstagramPosts } from "@/site/components/Instagram";
import PageHero from "@/site/components/PageHero";
import { raceReady } from "@/site/content/raipur/race-ready";
import type { EventConfig } from "@/site/content/types";
import { waLink } from "@/site/lib/event";
import s from "@/site/components/RaceReady.module.css";

export default function RaceReadyView({ e }: { e: EventConfig }) {
  const bib = e.bibCollection;
  const timed = e.races.filter((r) => r.start);
  const p = e.basePath;

  const tools = [
    {
      icon: "⏱️",
      title: "Race timings",
      titleHi: "दौड़ का समय",
      text: "Assembly, flag-off and cut-off time for every race. Races start on the dot.",
      href: `${p}/race-info#timings`,
      cta: "See all timings",
      times: true,
    },
    {
      icon: "🗺️",
      title: "Course map",
      titleHi: "कोर्स मैप",
      text: "Interactive route for your race: water stations, U-turns, medical points and toilets.",
      href: `${p}/course-map`,
      cta: "Open the course map",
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
    {
      icon: "🏃",
      title: "Free training",
      titleHi: "ट्रेनिंग",
      text: "Training sessions and videos by the LetsRun team for the weeks before the race.",
      href: `${p}/training`,
      cta: "Start training",
    },
    {
      icon: "🥇",
      title: "Results & certificate",
      titleHi: "परिणाम",
      text: "After the run, find your timing and download your e-certificate with your BIB number.",
      href: `${p}/results`,
      cta: "Go to results",
    },
  ];

  return (
    <>
      <PageHero
        eyebrow={`${e.shortName} ${e.edition} · ${e.dateLabel}`}
        title="You're registered. Get race-ready."
        subtitle="Your BIB number, where to collect it, your pacers and the tools to plan your race. पंजीकरण के बाद की पूरी जानकारी।"
      >
        <nav className="jump-links" aria-label="On this page">
          <a href="#your-bib">Your BIB number</a>
          <a href="#collect">BIB collection</a>
          <a href="#pacers">Pacers</a>
          <a href="#tools">Race tools</a>
        </nav>
      </PageHero>

      {/* ---------- 1. BIB number ---------- */}
      <section className="section section-tight-top" id="your-bib">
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
            <BibSearch event={e.slug} />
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
          <InstagramPosts posts={raceReady.pacerReels} />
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
            {tools.map((t) => (
              <Link key={t.href} href={t.href} className={`${s.tool} reveal`}>
                <span className={s.toolIcon} aria-hidden="true">
                  {t.icon}
                </span>
                <h3>
                  <Bi en={t.title} hi={t.titleHi} />
                </h3>
                <p className="muted">{t.text}</p>
                {"times" in t && t.times && timed.length > 0 && (
                  <ul className={s.times}>
                    {timed.map((r) => (
                      <li key={r.slug}>
                        <span>{r.distance}</span>
                        <strong>{r.start}</strong>
                      </li>
                    ))}
                  </ul>
                )}
                <span className={s.toolCta}>{t.cta} →</span>
              </Link>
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
