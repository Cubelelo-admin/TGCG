// Home-page section (Raipur) linking registered runners to /raipur/race-ready.
import Link from "next/link";
import Bi from "@/site/components/Bi";
import type { EventConfig } from "@/site/content/types";
import s from "./RaceReady.module.css";

export default function RaceReadyTeaser({ e }: { e: EventConfig }) {
  const href = `${e.basePath}/race-ready`;
  const items = [
    { icon: "🔢", title: "Your BIB number", text: "When and how you get it", hash: "#your-bib" },
    { icon: "📍", title: "BIB collection", text: "Venue, dates & what to bring", hash: "#collect" },
    { icon: "🎈", title: "Pacers & ambassadors", text: "Run with your target time", hash: "#pacers" },
    { icon: "⏱️", title: "Timings, course & pace", text: "Plan your race", hash: "#tools" },
  ];

  return (
    <section className="section section-navy section-texture">
      <div className="container reveal">
        <p className="eyebrow">Already registered? · पंजीकरण हो गया?</p>
        <h2>Get race-ready</h2>
        <p className="lead">
          Everything you need between registration and the start line.
          <span className="hi">पंजीकरण से रेस डे तक की पूरी जानकारी।</span>
        </p>
        <div className={s.teaserGrid}>
          {items.map((it) => (
            <Link key={it.hash} href={`${href}${it.hash}`} className={s.teaserItem}>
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
          <Bi en="Open race-ready guide" hi="रेस की तैयारी" />
        </Link>
      </div>
    </section>
  );
}
