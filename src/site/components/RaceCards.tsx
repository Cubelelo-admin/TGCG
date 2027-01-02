import Link from "next/link";
import type { Race } from "@/site/content/types";
import { WaBadge } from "@/site/components/WaMeasured";

type Prices = Record<
  string,
  { from: number; competitive?: number; tax?: string; noPrizes?: boolean; prizesForAll?: boolean }
>;
const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

// "Entry from" only when the competitive entry really costs more (Raipur ₹1,450 / ₹1,750); when both cost the
// same (Raigarh ₹500) the card gives one fee and says the competitive entry is the one with prizes.
function RacePrice({ p }: { p: Prices[string] }) {
  const dearer = p.competitive !== undefined && p.competitive > p.from;
  return (
    <p className="race-price">
      <span className="race-price-label">
        {dearer ? "Entry from" : "Entry fee"}
      </span>
      <span className="race-price-amount">
        <strong>{inr(p.from)}</strong>
        {p.tax && ` ${p.tax}`}
      </span>
      {p.competitive !== undefined ? (
        <small>
          {dearer
            ? `Competitive ${inr(p.competitive)} · cash prizes`
            : "Competitive entries race for cash prizes"}
        </small>
      ) : p.prizesForAll ? (
        <small>Cash prizes for the top 3 in each category</small>
      ) : (
        p.noPrizes && <small>Non-competitive · no cash prizes</small>
      )}
    </p>
  );
}

export default function RaceCards({
  races,
  basePath,
  detailsHref = `${basePath}/races`,
  canRegister = true,
  prices,
  openRaceSlugs,
  allFull = false,
}: {
  races: Race[];
  basePath: string;
  /** Where a card goes when it cannot register: the page with schedule and fees. */
  detailsHref?: string;
  canRegister?: boolean;
  prices?: Prices;
  /** Registration open for these races only (registrationLimit); the others show "Full" and link to the races page. */
  openRaceSlugs?: string[];
  /** Every race full and registration closed (a closed halt): every card shows "Full". */
  allFull?: boolean;
}) {
  if (!races.length) {
    return (
      <div className="coming-soon">
        <span className="coming-soon-icon" aria-hidden="true">
          🏃
        </span>
        <strong>Race categories are being announced soon.</strong>
        <span className="hi">दौड़ की श्रेणियाँ जल्द ही घोषित की जाएंगी।</span>
      </div>
    );
  }

  return (
    <div className="race-grid">
      {races.map((r, i) => {
        const full =
          allFull ||
          (canRegister &&
          openRaceSlugs !== undefined &&
          !openRaceSlugs.includes(r.slug));
        const register = canRegister && !full;
        return (
          <Link
            key={r.slug}
            href={register ? `${basePath}/register` : detailsHref}
            className="race-card reveal"
            style={
              {
                "--race": r.color,
                "--delay": `${i * 70}ms`,
              } as React.CSSProperties
            }
            aria-label={`${r.name}, ${r.distance}. ${register ? "Register" : full ? "Full, registration closed" : "See details"}`}
          >
            <div className="race-card-top">
              <span className="race-distance">{r.distance}</span>
              <h3>{r.name}</h3>
              {r.nameHi && <span className="hi">{r.nameHi}</span>}
              {r.waMeasured && <WaBadge />}
            </div>
            <dl className="race-facts">
              <div>
                <dt>Start</dt>
                <dd>{r.start ?? "TBA"}</dd>
              </div>
              <div>
                <dt>Cut-off</dt>
                <dd>{r.cutoff ?? "TBA"}</dd>
              </div>
              <div>
                <dt>Min. age</dt>
                <dd>{r.minAge ? `${r.minAge}+` : "TBA"}</dd>
              </div>
            </dl>
            {r.motto && <p className="race-motto">{r.motto}</p>}
            {prices?.[r.slug] && <RacePrice p={prices[r.slug]} />}
            {full ? (
              <span className="race-card-cta race-card-full">
                Full · Registration closed{" "}
                <span className="hi">भर चुकी है · पंजीकरण बंद</span>
              </span>
            ) : (
              <span className="race-card-cta">
                {register ? "Register" : "Details"}{" "}
                <span aria-hidden="true">→</span>
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
