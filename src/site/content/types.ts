// Shape every event config follows. Optional fields simply hide their section (or show "announcing soon") until filled in.

import type { RegistrationHalt, RegistrationLimit } from "@/lib/registration-halt";

export type Race = {
  slug: string;
  name: string;
  nameHi?: string;
  distance: string;
  km?: number; // numeric distance for the pace calculator; parsed from `distance` when absent
  minAge?: number;
  assemble?: string;
  warmup?: string;
  start?: string;
  cutoff?: string; // e.g. "6:30 hrs"
  endBy?: string;
  track?: string;
  routeUrl?: string; // external route link, used only when the event has no interactive course map
  courseMapId?: string; // race id inside the interactive course map (e.g. "42k"); links to /course-map#42k
  courseNote?: string; // one-line course description for the race-day page, e.g. "2 × 21.1 km loop"
  courseNoteHi?: string;
  gpx?: string; // course GPX in /public; the pace calculator measures distance & U-turns from it
  color: string;
  motto?: string;
  waMeasured?: boolean; // course is World Athletics measured: shows the WA badge on race cards and the course page
};

// One item of the race-morning programme (Race day and Race ready pages, whole-morning timeline).
// With a thumb it shows as a picture card; without, as a one-line row.
export type ProgrammeItem = {
  time: string; // "8:00 AM", same format as race times
  end?: string; // "8:15 AM", or a word such as "onwards"
  title: string;
  titleHi?: string;
  icon?: string; // emoji for a one-line row
  kicker?: string; // small line above the title on a picture card
  tagline?: string; // shown under the title, e.g. the Hindi subtitle
  by?: string; // presenter or performer
  place?: string; // where at the venue
  link?: { href: string; label: string }; // href relative to the event, e.g. "/race-ready#carnival"
  text?: string;
  textHi?: string;
  supportedBy?: string;
  supportedByLogo?: string; // saved image in /public, shown small next to "Supported by"
  thumb?: string; // saved image in /public
  video?: string; // YouTube id, opened from the thumbnail
};

export type GalleryVideo = {
  id: string; // YouTube video id
  title: string;
  year?: number;
  note?: string; // short line under the title
};

export type Fee = {
  title: string;
  titleHi?: string;
  badge?: string;
  price: number;
  tax?: string; // shown after the price, e.g. "+ tax" (omit when the price already includes tax)
  taxHi?: string;
  categories: string[];
  note?: string;
  featured?: boolean;
};

// `more: true` puts the link under the "More" menu on desktop (it's always listed on mobile and in the footer).
export type NavItem = { href: string; label: string; labelHi?: string; more?: boolean };

export type Stat = {
  value: number;
  prefix?: string;
  suffix?: string;
  plain?: boolean; // true = show as-is (e.g. a year), no thousands separator
  label: string;
  labelHi?: string;
};

export type Testimonial = { quote: string; name: string; detail?: string; photo?: string };

export type Sponsor = { name: string; logo: string; url?: string; tier?: string };

export type PrizeTable = {
  // Races with cash prizes for the top 3 in each category and no competitive entry (Raigarh 6 KM). Leave out: competitive entries only.
  // who: who can win, on the Races page; short: the one-line version on Race Info and Rules.
  openToAll?: { raceSlugs: string[]; who: string; whoHi: string; short: string; shortHi: string };
  columns: string[]; // age categories, e.g. ["Open", "35–45", "46+"]
  // Who each column is for, shown under its heading (Raigarh: Open is any gender, Women separate). With these the
  // "Men & Women · each" tag is left out; without them every column is men and women each (Raipur).
  columnNotes?: string[];
  highlightColumn?: number; // index of the column to highlight (Raigarh: Women)
  banner?: { title: string; text: string; textHi: string }; // replaces the "Same prize money for men and women" banner
  // ranks[rankIndex][columnIndex] in ₹. Leave ranks out while amounts are not announced yet.
  races: { name: string; color?: string; ranks?: number[][] }[];
  note?: string;
  noteHi?: string;
};

// Past editions on the Results page: podiums + link to the timing partner's results / certificates
export type Podium = { name: string; top: { name: string; bib?: string; time: string }[] };
export type PastEdition = {
  year: number;
  name: string; // event name exactly as on the timing partner's site
  provider: "sts" | "ifinish"; // Sports Timing Solutions or iFinish
  eventId: number | string;
  races: { label: string; competitive: boolean; source: string; main: Podium[]; groups: Podium[] }[];
};

// Rules & FAQ page
export type RulesSection = {
  id: string; // anchor, e.g. "prize-money" -> /rules#prize-money
  title: string;
  titleHi?: string;
  intro?: string;
  items: string[];
  link?: { href: string; label: string }; // shown under the list; http(s) links open in a new tab, others are relative to the event
};
export type FaqItem = { q: string; a: string | string[]; link?: { href: string; label: string } }; // link href is relative to the event (e.g. "/races#fees")
export type FaqGroup = { title: string; titleHi?: string; items: FaqItem[] };
export type EventRules = { sections: RulesSection[]; faq: FaqGroup[] };

export type EventConfig = {
  slug: "raipur" | "raigarh";
  basePath: string;
  name: string;
  shortName: string; // e.g. "TGCG Raipur"
  city: string;
  cityHi?: string;
  edition: number;
  tagline?: string;
  cause?: string;
  date: string; // ISO with IST offset, used by the countdown and calendar file
  durationHours?: number; // calendar event length, default 6
  dateLabel: string;
  dateLabelHi?: string;
  registrationDeadline?: string;
  registrationDeadlineHi?: string;
  registrationDeadlineDate?: string; // ISO, drives the "closes in N days" chip
  // Registration paused with a waitlist (src/lib/registration-halt.ts); wins over the deadline while set
  registrationHalt?: RegistrationHalt | null;
  // Open for some races only (src/lib/registration-halt.ts): a notice next to the Register buttons
  registrationLimit?: RegistrationLimit | null;
  logo?: { src: string; width: number; height: number };
  venue: {
    name: string;
    nameHi?: string;
    detail: string;
    lat?: number;
    lng?: number;
    bbox?: string; // OpenStreetMap embed bounding box "minLng,minLat,maxLng,maxLat"
    mapsUrl?: string; // Google Maps link to the venue; every "Get directions" button opens it (else lat/lng directions)
  };
  links: {
    register?: string; // external registration form; page shows "opening soon" when absent
    raceInfoPdf?: string;
    raceReadyPdf?: string; // offline Race ready guide (built by docs/forms/build-race-ready-pdf.mjs), button in the Race ready hero
    hotelsMap?: string;
    bibVenueMap?: string;
    policies?: string; // terms, privacy, refund & payment policies page (linked from the footer)
    results?: string; // results / certificate URL; "{bib}" is replaced by the runner's BIB number
    photos?: string; // runner photo gallery (official photographer): Results, Gallery and Race ready pages
    photosQr?: string; // QR code image for the photos link, in /public
    // While this year's results are provisional: when the final results and certificates come (e.g. "15 January").
    // Shown on the Results page, the event home page and the site home banner. Remove once final.
    finalResultsBy?: { en: string; hi: string };
    // A notice on the photos card while the official photos aren't downloadable yet. Remove once they are.
    photosNote?: { en: string; hi: string };
  };
  contact: {
    whatsappNumber: string;
    whatsappUrl: string; // ends with "&text=" so a message can be appended
    email: string;
  };
  socials: { name: string; handle: string; url: string }[];
  instagram?: {
    handle: string; // e.g. "@tgcg.run"
    url: string;
    posts?: string[]; // full post / reel URLs to embed, e.g. "https://www.instagram.com/p/XXXX/"
    feedUrl?: string; // live feed JSON link from behold.so (see src/lib/instagram.ts); or use an API token in .env.local
  };
  nav: NavItem[]; // hrefs relative to basePath
  races: Race[];
  fees: Fee[];
  prizes?: PrizeTable;
  bibCollection?: {
    venue: string;
    address?: string; // second line under the venue name
    image?: { src: string; alt: string; width: number; height: number }; // small photo to recognise the venue
    parking?: string;
    slots: { day: string; time: string }[];
    note?: string;
    noteHi?: string;
    corporateViaHr?: boolean; // company / HR registrations get BIB + kit from their HR, not the venue (shown in "Find your BIB")
    clipsVideo?: string; // YouTube id of the "how to use the BIB clips" video (Race Info BIB card, Race ready page)
  };
  pastResults?: PastEdition[]; // newest first
  // The next edition, announced while the site still shows this one (results, race info). Used by the event's card
  // on the site home page (date, countdown, "registration opens"). Roll the whole event over to it when its details are ready.
  nextEdition?: {
    edition: number;
    name: string; // e.g. "The Great Chhattisgarh Run 2027" (title sponsor not yet confirmed)
    date: string; // ISO, for the countdown
    dateLabel: string;
    dateLabelHi: string;
    registrationOpens: string; // e.g. "Opens in August 2027"
    registrationOpensHi: string;
  };
  // Race feedback form (0087) on the Results and Gallery pages. Needs the event in EVENT_SLUGS (src/lib/bib-lookup.ts).
  feedbackOpen?: boolean;
  // Editions with no published results, shown as their own tab, e.g. { label: "2020–21", after: 2022, note: "..." }
  pastResultsGaps?: { label: string; after: number; note: string; noteHi?: string }[];
  // Rules & FAQ page (/rules). Omit to hide the page and its links.
  rules?: EventRules;
  // Interactive course map (a static mini-site in /public), shown on the event's /course-map page
  courseMap?: string; // e.g. "/events/raipur/course-map/index.html"
  raceDay?: {
    parking?: string[];
    parkingMap?: string; // Google Maps link to the parking area
    bagDrop?: string;
    notes?: string[];
    // "Pay attention to the following points" on the race-day page.
    // The start-location line is added automatically from venue; the course lines come from each race's courseNote.
    points?: { en: string; hi?: string; strong?: boolean }[];
    tracksIntro?: { en: string; hi?: string }[]; // e.g. "2 different tracks this year", shown above the per-race course lines
    baggageCounter?: { lat: number; lng: number; hours?: string }; // baggage counter + lost & found pin and opening hours (Race day, Race ready, Rules)
    // "What to wear and bring" on the race-day page (#wear), one card per group
    wearBring?: { icon: string; title: string; titleHi?: string; items: { en: string; hi?: string }[] }[];
    courseVideo?: string; // YouTube id of the course guide video (Race day page, Race ready pop-ups)
    // Event programme on race morning, merged by time with the race timings in the whole-morning timeline
    programme?: ProgrammeItem[];
  };
  training?: {
    video?: string;
    intro?: string;
    points?: string[];
  };
  facilities?: { en: string; hi?: string }[];
  hotels?: { name: string; phone: string }[];
  highlight?: { eyebrow: string; title: string; points: string[]; href: string; cta: string };
  stats?: Stat[];
  testimonials?: Testimonial[];
  sponsors?: Sponsor[];
  // Gallery videos: newest first; the first one is shown large as the featured film.
  videos?: {
    hero?: string; // vertical, beside the home hero
    heroWide?: { id: string; title: string; titleHi: string }; // wide (16:9), beside the home hero; used when there is no `hero`
    // Wide (16:9) film in its own section under the home hero
    trailer?: { id: string; eyebrow: string; title: string; titleHi: string; note?: string; noteHi?: string };
    gallery?: GalleryVideo[];
  };
  galleryImages?: string[];
  galleryFrom?: { en: string; hi: string }; // set when the photos come from another event: shown as their caption
  // Edition theme: shown as a carousel on the gallery page (#theme) and linked from Race Info
  theme?: {
    title: string;
    titleHi?: string;
    tagline?: string; // e.g. "Run. Belong. Preserve."
    intro: string;
    images: string[]; // theme slides, in reading order
  };
  images?: {
    hero?: string; // wide photo behind the home hero
    card?: string; // photo on the event chooser card
    facilities?: string; // facilities poster
    facilitiesPhoto?: string; // 3:2 photo beside the home facilities text, when there is no poster
    schedule?: string;
    ageEligibility?: string;
    medal?: string; // a photo of the finisher medal
    prizeMoney?: string; // the prize money poster
    sponsors?: string; // single sponsors poster, used when `sponsors` logos are not set
    sponsorsPortrait?: string; // tall version of the poster for phones (and the offline PDF)
  };
};
