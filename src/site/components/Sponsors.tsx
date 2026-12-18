import Image from "next/image";
import type { EventConfig } from "@/site/content/types";

// Logo wall when individual logos are configured; otherwise the single sponsors poster
// (wide on screens, the tall version on phones when there is one). Home, Race info and Race ready pages.
export default function Sponsors({ e }: { e: EventConfig }) {
  const logos = e.sponsors ?? [];
  if (!logos.length && !e.images?.sponsors) return null;

  if (!logos.length) {
    // The poster carries its own "Thank you for the support" heading
    const wide = e.images!.sponsors!;
    const tall = e.images?.sponsorsPortrait;
    return (
      <section className="section" id="partners">
        <div className="container">
          <h2 className="sr-only">Thank you to our partners</h2>
          <picture>
            {tall && <source media="(max-width: 640px)" srcSet={tall} />}
            <img
              src={wide}
              alt={`Thank you for the support: the partners of ${e.name}`}
              className="sponsors-poster reveal"
              loading="lazy"
              decoding="async"
            />
          </picture>
        </div>
      </section>
    );
  }

  return (
    <section className="section" id="partners">
      <div className="container">
        <div className="section-head reveal">
          <p className="eyebrow">Thank you</p>
          <h2>Our partners</h2>
        </div>
        {logos.length ? (
          <ul className="logo-wall">
            {logos.map((s) => {
              const logo = <Image src={s.logo} alt={s.name} width={240} height={120} />;
              return (
                <li key={s.name} className="reveal">
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer">
                      {logo}
                    </a>
                  ) : (
                    logo
                  )}
                  {s.tier && <span className="logo-tier">{s.tier}</span>}
                </li>
              );
            })}
          </ul>
        ) : (
          <Image src={e.images!.sponsors!} alt="Event sponsors and partners" width={1754} height={1894} className="sponsors-img reveal" />
        )}
      </div>
    </section>
  );
}
