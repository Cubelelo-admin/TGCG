// Solid two-colour icons for the "Facilities for all participants" list.
// Colours come from the event (--brand and --accent), so Raipur and Raigarh each get their own.
// The icon is picked from keywords in the facility's English name; anything unmatched gets a star.

const B = "var(--brand)";
const A = "var(--accent)";
const W = "var(--white)";

const line = (stroke: string, strokeWidth: number) => ({
  fill: "none",
  stroke,
  strokeWidth,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
});

// Drawn on a 48 x 48 grid
const ICONS: { match: RegExp; icon: React.ReactNode }[] = [
  {
    match: /medal/i,
    icon: (
      <>
        <path fill={B} d="M10 3h10l7 16H17zM38 3H28l-7 16h10z" />
        <circle cx="24" cy="31" r="14" fill={B} />
        <circle cx="24" cy="31" r="10.5" fill={A} />
        <path
          fill={B}
          d="m24 24 2 4.6 5 .5-3.8 3.3 1.1 4.9L24 34.7l-4.3 2.6 1.1-4.9-3.8-3.3 5-.5z"
        />
      </>
    ),
  },
  {
    // BIB with a number and the chip's signal
    match: /chest|bib number|timing chip/i,
    icon: (
      <>
        <rect x="3" y="8" width="42" height="32" rx="5" fill={B} />
        <rect x="8" y="17" width="32" height="18" rx="2" fill={W} />
        <path {...line(A, 3)} d="M17 12.5h14" />
        <path {...line(B, 3)} d="M13 21.5h6V26h-6v4.5h6M24 21.5h2v9" />
        <path {...line(B, 2.4)} d="M31.5 23a4.5 4.5 0 0 1 0 6M35 20.5a8 8 0 0 1 0 11" />
      </>
    ),
  },
  {
    match: /t-?shirt|tee/i,
    icon: (
      <>
        <path
          fill={B}
          stroke={B}
          strokeWidth="2"
          strokeLinejoin="round"
          d="M17 6 5 12l4 10 5-2v22h20V20l5 2 4-10-12-6c-1.5 3.5-4 5-7 5s-5.5-1.5-7-5Z"
        />
        <path fill={A} d="M24 18c4 4.8 6 7.8 6 10.5a6 6 0 0 1-12 0c0-2.7 2-5.7 6-10.5Z" />
      </>
    ),
  },
  {
    match: /\bbag\b/i,
    icon: (
      <>
        <path {...line(B, 3.5)} d="M16 18v-5a8 8 0 0 1 16 0v5" />
        <path fill={B} stroke={B} strokeWidth="2" strokeLinejoin="round" d="M8 17h32l2.5 26h-37z" />
        <path fill={A} d="M6.3 32h35.4l.6 6H5.7z" />
        <circle cx="16" cy="22.5" r="2" fill={A} />
        <circle cx="32" cy="22.5" r="2" fill={A} />
      </>
    ),
  },
  {
    match: /bottle/i,
    icon: (
      <>
        <rect x="20.5" y="2" width="7" height="8" rx="2.5" fill={B} />
        <rect x="14" y="8" width="20" height="7" rx="2.5" fill={B} />
        <path
          fill={B}
          d="M14 17h20v5c0 2.5-2 3.5-2 6s2 3.5 2 6v8a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4v-8c0-2.5 2-3.5 2-6s-2-3.5-2-6z"
        />
        <path fill={A} d="M24 23.5c3.3 4 5 6.4 5 8.7a5 5 0 0 1-10 0c0-2.3 1.7-4.7 5-8.7Z" />
      </>
    ),
  },
  {
    // Towel hanging on a rail
    match: /napkin|towel/i,
    icon: (
      <>
        <path fill={A} d="M24 8h15v25H24z" />
        <path fill={B} d="M9 8h22v31H9z" />
        <path {...line(B, 4)} d="M4 8h40" />
        <path stroke={A} strokeWidth="3" d="M9 27.5h22M9 33h22" />
        <path {...line(B, 2.4)} d="M11.5 40v4M17.2 40v4M22.8 40v4M28.5 40v4" />
      </>
    ),
  },
  {
    // BIB held by a round clip on each corner
    match: /clip/i,
    icon: (
      <>
        <rect x="8" y="12" width="32" height="24" rx="2" fill={B} />
        <path {...line(W, 3)} d="M18 21h12M20 27.5h8" />
        {[
          [9, 13],
          [39, 13],
          [9, 35],
          [39, 35],
        ].map(([cx, cy]) => (
          <g key={`${cx}-${cy}`}>
            <circle cx={cx} cy={cy} r="5.5" fill={A} stroke={B} strokeWidth="2.4" />
            <circle cx={cx} cy={cy} r="1.7" fill={B} />
          </g>
        ))}
      </>
    ),
  },
  {
    match: /certificate/i,
    icon: (
      <>
        <rect x="3" y="6" width="42" height="31" rx="4" fill={B} />
        <path {...line(W, 3)} d="M11 14.5h26M11 21.5h13M11 28.5h9" />
        <path fill={B} stroke={W} strokeWidth="2" strokeLinejoin="round" d="M28.5 32v14l5.5-3.5 5.5 3.5V32z" />
        <circle cx="34" cy="28.5" r="8.5" fill={A} stroke={W} strokeWidth="2" />
        <path {...line(B, 2.8)} d="m30.3 28.7 2.7 2.7 4.8-5.2" />
      </>
    ),
  },
  {
    // Open road running to the sunrise
    match: /track|route|course/i,
    icon: (
      <>
        <path fill={A} d="M12 21a12 12 0 0 1 24 0z" />
        <path {...line(B, 3)} d="M24 3.5v1M9.5 9.5l.7.7M38.5 9.5l-.7.7M3.5 21h41" />
        <path fill={B} d="M18 21h12l12 24H6z" />
        <path {...line(W, 3)} d="M24 26v2.5M24 33v3.5M24 41v4" />
      </>
    ),
  },
  {
    // Dancer with a music note
    match: /zumba|warm-?up|music/i,
    icon: (
      <>
        <circle cx="20" cy="8" r="5" fill={B} />
        <path {...line(B, 5)} d="M5.5 11 14 18.5h11L33 11M19.5 19v10M19.5 29 11 34.5 13 44M19.5 29l9 4.5L26 44" />
        <path {...line(B, 2.6)} d="M38.5 32V20.5l5-1.5" />
        <circle cx="36" cy="32.5" r="3.6" fill={A} stroke={B} strokeWidth="2.2" />
      </>
    ),
  },
  {
    match: /breakfast|food|meal/i,
    icon: (
      <>
        <path {...line(B, 3)} d="M16 4c-2.5 3 2.5 5 0 8.5M24 3c-2.5 3 2.5 5 0 8.5M32 4c-2.5 3 2.5 5 0 8.5" />
        <path fill={A} d="M9 26c1-6.5 7-10 15-10s14 3.5 15 10z" />
        <path fill={B} d="M5 24h38a2 2 0 0 1 2 2c0 7-4.5 13-11 15.5V43a2 2 0 0 1-2 2H16a2 2 0 0 1-2-2v-1.5C7.5 39 3 33 3 26a2 2 0 0 1 2-2Z" />
        <path {...line(W, 2.6)} d="M10 30c1 3 3 5.3 5.5 6.8" />
      </>
    ),
  },
  {
    match: /physio|games|goodies/i,
    icon: (
      <>
        <path {...line(B, 3.5)} d="M24 14C21 5 11 2.5 11 9c0 4 6 5 13 5ZM24 14c3-9 13-11.5 13-5 0 4-6 5-13 5Z" />
        <rect x="3" y="14" width="42" height="11" rx="2.5" fill={B} />
        <path fill={B} d="M6 27h36v15a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" />
        <path fill={A} d="M20.5 14h7v11h-7zM20.5 27h7v18h-7z" />
      </>
    ),
  },
];

const STAR = (
  <path fill={A} stroke={B} strokeWidth="3" strokeLinejoin="round" d="m24 5 5.8 12.2 13.2 1.7-9.7 9.2 2.5 13.2L24 34.8l-11.8 6.5 2.5-13.2L5 18.9l13.2-1.7z" />
);

export default function FacilityIcon({ name }: { name: string }) {
  const icon = ICONS.find((i) => i.match.test(name))?.icon ?? STAR;
  return (
    <span className="facility-icon">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        {icon}
      </svg>
    </span>
  );
}
