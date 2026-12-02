import type { Race } from "@/site/content/types";

const LOGO = "/shared/wa-logo.svg"; // World Athletics wordmark, 180 × 40

const short = (distance: string) => distance.replace(".195", "").replace(".097", ".1");

// Small "World Athletics measured" mark for a race card.
export function WaBadge() {
  return (
    <span className="wa-badge">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={LOGO} alt="World Athletics" width={90} height={20} />
      <span>Measured course</span>
    </span>
  );
}

// Course-page band: the WA logo and which races run on a World Athletics measured course.
export function WaMeasuredBand({ races }: { races: Race[] }) {
  const measured = races.filter((r) => r.waMeasured);
  if (!measured.length) return null;
  const list = measured.map((r) => short(r.distance));
  const names = list.length > 1 ? `${list.slice(0, -1).join(", ")} & ${list[list.length - 1]}` : list[0];
  return (
    <div className="wa-band">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={LOGO} alt="World Athletics" width={180} height={40} />
      <p>
        <strong>World Athletics measured course: {names}</strong>
        <span>
          A World Athletics-certified measured course verifies that a road race or race walk covers the exact official
          distance, making athlete performances eligible for world records, Olympic and World Championship qualifying
          standards, world rankings, and legal top lists.
        </span>
        <span className="hi">{names} की दौड़ वर्ल्ड एथलेटिक्स द्वारा मापे गए कोर्स पर होगी।</span>
      </p>
    </div>
  );
}
