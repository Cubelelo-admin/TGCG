// Home-page section (Raipur) after race day: links to the Results page (winners, certificates, photos, records).
// It replaced the pre-race "Get race-ready" teaser; the /race-ready page itself is still live.
import Link from "next/link";
import Bi from "@/site/components/Bi";
import type { EventConfig } from "@/site/content/types";
import s from "./RaceReady.module.css";

export default function ResultsTeaser({ e }: { e: EventConfig }) {
  const href = `${e.basePath}/results`;
  const finalBy = e.links.finalResultsBy;
  const items = [
    { icon: "🏆", title: "Winners", text: "Top 3 in every category", hash: "#this-year" },
    finalBy
      ? { icon: "📜", title: "Your time", text: `Provisional now; certificates by ${finalBy.en}`, hash: "#this-year" }
      : { icon: "📜", title: "Your certificate", text: "Download it with your BIB number", hash: "#this-year" },
    ...(e.links.photos
      ? [{ icon: "📸", title: "Race-day photos", text: e.links.photosNote ? "Ready to download tonight" : "Find yours, free for 1 month", hash: "#photos" }]
      : []),
    { icon: "⏱️", title: "Track records", text: "The fastest ever at TGCG", hash: "#records" },
  ];

  return (
    <section className="section section-navy section-texture">
      <div className="container reveal">
        <p className="eyebrow">
          {e.shortName} {e.edition} · परिणाम
        </p>
        <h2>{finalBy ? "Provisional results are out" : "Results & photos are out"}</h2>
        {finalBy ? (
          <p className="lead">
            Thank you for running with us. Final results and certificates come by {finalBy.en}
            {e.links.photosNote ? ", and the official race photos are ready to download tonight." : "."}
            <span className="hi">
              हमारे साथ दौड़ने के लिए धन्यवाद। अंतिम परिणाम और सर्टिफिकेट {finalBy.hi} तक आएँगे
              {e.links.photosNote ? ", और आधिकारिक फ़ोटो आज रात डाउनलोड के लिए उपलब्ध होंगी।" : "।"}
            </span>
          </p>
        ) : (
          <p className="lead">
            Thank you for running with us. Find your finish time, certificate and race-day photos.
            <span className="hi">हमारे साथ दौड़ने के लिए धन्यवाद। अपना समय, सर्टिफिकेट और रेस डे की फ़ोटो देखें।</span>
          </p>
        )}
        <div className={s.teaserGrid}>
          {items.map((it) => (
            <Link key={it.title} href={`${href}${it.hash}`} className={s.teaserItem}>
              <span aria-hidden="true" style={{ fontSize: "1.5rem" }}>
                {it.icon}
              </span>
              <div>
                <strong>{it.title}</strong>
                <span>{it.text}</span>
              </div>
            </Link>
          ))}
        </div>
        <Link href={href} className="btn btn-accent btn-lg">
          <Bi en="See results & photos" hi="परिणाम और फ़ोटो" />
        </Link>
        {e.nextEdition && (
          <p className="lead" style={{ marginTop: "1.25rem" }}>
            See you on <strong>{e.nextEdition.dateLabel}</strong>. {e.nextEdition.registrationOpens.replace(/^Opens/, "Registration opens")}.
            <span className="hi">
              {e.nextEdition.dateLabelHi} को मिलते हैं। पंजीकरण {e.nextEdition.registrationOpensHi}।
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
