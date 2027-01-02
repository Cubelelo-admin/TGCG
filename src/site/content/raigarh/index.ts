import { organiser } from "../organiser";
import type { EventConfig } from "../types";
import { raigarhRules } from "./rules";

// TGCG Raigarh — a fully separate event. Never link to Raipur pages.
// Photos are from TGCG Raipur 2026 until Raigarh has its own (user, 31 Dec 2026): labelled as such, no large HIRA branding.
// Fill in races, fees, venue, links.register, photos etc. as they are finalised.
// Every page already exists; empty sections show "announcing soon" instead of breaking.
const img = (p: string) => `/events/raigarh/${p}`; // put Raigarh photos in public/events/raigarh/

export const raigarh: EventConfig = {
  slug: "raigarh",
  basePath: "/raigarh",
  name: "Singhal The Great Chhattisgarh Run",
  shortName: "TGCG Raigarh",
  city: "Raigarh",
  cityHi: "रायगढ़",
  logo: { src: img("logo-tgcg-raigarh-purple.png"), width: 2000, height: 1066 },
  edition: 2027,
  date: "2027-02-07T06:00:00+05:30", // first race start (21 KM, 6:00 AM)
  durationHours: 3.5, // until the last course closes (9:30 AM)
  dateLabel: "Sunday, 7 February 2027",
  dateLabelHi: "रविवार, 7 फ़रवरी 2027",
  registrationDeadline: "31 January 2027",
  registrationDeadlineHi: "अंतिम पंजीकरण तिथि: 31 जनवरी 2027",
  registrationDeadlineDate: "2027-01-31T23:59:59+05:30",
  venue: {
    name: "Mini Stadium",
    nameHi: "मिनी स्टेडियम",
    detail: "Kelo Vihar, Raigarh, Chhattisgarh 496001",
    // Start location: https://maps.app.goo.gl/JXJQ9dcL9hk2hjQN8
    lat: 21.8886825,
    lng: 83.4041419,
    bbox: "83.397,21.884,83.411,21.893",
  },
  // Interactive course map (its own copy, never Raipur's). Tracks built by course-map-tools/build-raigarh.js
  courseMap: "/events/raigarh/course-map/index.html",
  rules: raigarhRules,
  links: {
    register: "https://tgcg.run/register/raigarh-2027", // the registration app's Raigarh form (events.slug raigarh-2027)
    bibVenueMap: "https://maps.app.goo.gl/EvmARBQWDdKudD1g8", // Srijan Sabhakaksh
    // results: "https://<timing-partner>/results?bib={bib}",
  },
  contact: {
    whatsappNumber: organiser.whatsappNumber,
    whatsappUrl: organiser.whatsappUrl,
    email: organiser.email,
  },
  socials: [
    { name: "Instagram", handle: "@tgcg.raigarh", url: "https://www.instagram.com/tgcg.raigarh/" },
    { name: "Facebook", handle: "LetsRun", url: "https://www.facebook.com/letsrun.us/" },
    { name: "YouTube", handle: "@letsrunteam1317", url: "https://www.youtube.com/@letsrunteam1317" },
  ],
  instagram: {
    handle: "@tgcg.raigarh",
    url: "https://www.instagram.com/tgcg.raigarh/",
    posts: [], // paste Raigarh post / reel links here to embed them
    // Live feed of @tgcg.raigarh (its own feed, never Raipur's): paste the Behold.so JSON link here
    // (or set INSTAGRAM_TOKEN_RAIGARH in .env.local)
    // feedUrl: "https://feeds.behold.so/XXXXXXXX",
  },
  nav: [
    // Order: the first five show in the header bar; the rest sit under "More".
    { href: "/race-info", label: "Race Info & Fees", labelHi: "जानकारी और शुल्क" },
    { href: "/course-map", label: "Course Map", labelHi: "रूट मैप" },
    { href: "/race-day", label: "Race Day", labelHi: "रेस डे" },
    { href: "/pace-calculator", label: "Pace Calculator", labelHi: "पेस कैलकुलेटर" },
    { href: "/gallery", label: "Gallery", labelHi: "गैलरी" },
    { href: "/rules", label: "Rules & FAQ", labelHi: "नियम", more: true },
    { href: "/results", label: "Results & Certificates", labelHi: "परिणाम", more: true },
    { href: "/contact", label: "Contact", labelHi: "संपर्क", more: true },
  ],
  // 21 / 10 / 6 KM. Same timing pattern as the series, with 21 KM starting 6:00 AM and 10 KM 6:45 AM
  // (assembly, warm-up and course-close shifted with the start). Min. ages same as Raipur.
  // Routes: all out-and-back on the road in "raigarh 10.5.gpx" (see course-map-tools/build-raigarh.js).
  races: [
    {
      slug: "half-marathon",
      name: "Half Marathon",
      nameHi: "हाफ मैराथन",
      distance: "21.097 KM",
      km: 21.0975,
      minAge: 16,
      assemble: "5:30 AM",
      warmup: "5:40 AM",
      start: "6:00 AM",
      cutoff: "3:30 hrs",
      endBy: "9:30 AM",
      color: "#02bff1",
      courseMapId: "21k",
      gpx: "/events/raigarh/course-map/gpx/21KM Half Marathon.gpx",
      courseNote: "21.1 KM runners will take a U-turn at the 10.55 KM mark",
      courseNoteHi: "21.1 KM धावक 10.55 KM मार्क से U-टर्न लेंगे",
    },
    {
      slug: "10k",
      name: "Beginners Delight",
      nameHi: "बिगिनर्स डिलाइट",
      distance: "10 KM",
      km: 10,
      minAge: 14,
      assemble: "6:15 AM",
      warmup: "6:25 AM",
      start: "6:45 AM",
      cutoff: "2:00 hrs",
      endBy: "8:45 AM",
      color: "#00914c",
      courseMapId: "10k",
      gpx: "/events/raigarh/course-map/gpx/10KM Beginners Delight.gpx",
      courseNote: "10 KM runners will take a U-turn at the 5 KM mark",
      courseNoteHi: "10 KM धावक 5 KM मार्क से U-टर्न लेंगे",
    },
    {
      slug: "6k",
      name: "Dream Run",
      nameHi: "ड्रीम रन",
      distance: "6 KM",
      km: 6,
      minAge: 12,
      assemble: "6:30 AM",
      warmup: "6:40 AM",
      start: "7:30 AM",
      cutoff: "1:30 hrs",
      endBy: "9:00 AM",
      color: "#eb1e24",
      courseMapId: "6k",
      gpx: "/events/raigarh/course-map/gpx/6KM Dream Run.gpx",
      courseNote: "6 KM runners will take a U-turn at the 3 KM mark",
      courseNoteHi: "6 KM धावक 3 KM मार्क से U-टर्न लेंगे",
    },
  ],
  bibCollection: {
    venue: "Srijan Sabhakaksh (Srijan Kaksh), District Collectorate campus, Raigarh CG",
    slots: [
      { day: "5 February 2027", time: "3 PM – 7 PM" },
      { day: "6 February 2027", time: "11 AM – 5 PM" },
    ],
  },
  raceDay: {
    parking: ["Inside Mini Stadium", "At the Collectorate", "Around the stadium"],
    notes: ["🚻 Toilets at Mini Stadium and the Collectorate. More bio-toilets will be provided. · मिनी स्टेडियम और कलेक्टरेट में शौचालय हैं, और बायो-टॉयलेट भी लगाए जाएँगे।"],
    tracksIntro: [
      { en: "All races run on the same road from Mini Stadium, out and back", hi: "सभी दौड़ मिनी स्टेडियम से एक ही रास्ते पर जाकर वापस आएँगी" },
    ],
    points: [
      {
        en: "Race timings are given above. Races begin on time, so please report at your race's timing.",
        hi: "दौड़ का समय ऊपर दिया गया है। दौड़ समय पर शुरू होगी, कृपया अपने समय पर पहुँचें।",
      },
      {
        en: "We are very punctual. All runs will strictly start at the given time, even with ONE PERSON on the start line and EVEN IF IT RAINS.",
        hi: "दौड़ एकदम समय पर चालू हो जाएगी, चाहे स्टार्ट लाइन पर एक ही व्यक्ति हो या बारिश हो रही हो।",
        strong: true,
      },
      { en: "There will be direction arrows wherever there is a turn.", hi: "हर मोड़ पर दिशा बताने वाले तीर लगे होंगे।" },
      { en: "All official participants are allotted unique numbers and BIBs.", hi: "सभी आधिकारिक प्रतिभागियों को अलग (यूनिक) नंबर और BIB दिए जाएँगे।" },
      {
        en: "You will get water bottles. PLEASE dispose of them properly in bins, and keep yours with you until you find one.",
        hi: "आपको पानी की बोतलें मिलेंगी। कृपया उन्हें डस्टबिन में ही डालें, जब तक डस्टबिन न मिले, बोतल अपने पास रखें।",
      },
      {
        en: "Bring everything you need and keep your belongings safe. The organisers are not responsible for any loss or theft.",
        hi: "ज़रूरत का सामान साथ लाएँ और अपना सामान सुरक्षित रखें। किसी भी नुकसान या चोरी के लिए आयोजक ज़िम्मेदार नहीं हैं।",
      },
    ],
  },
  // ₹500 flat for every race (no tax line). Competitive (prize money): 21 & 10 KM. Non-competitive: 21, 10 & 6 KM.
  // The 6 KM pays the top 3 in each category, with no competitive entry (user, 22 Dec 2026). Never write "every runner
  // can win": it reads as if everyone gets money (user, 2 Jan 2027).
  fees: [
    {
      title: "Competitive",
      titleHi: "नकद पुरस्कार (इनाम) इच्छुक पंजीकरण",
      badge: "Cash prizes",
      price: 500,
      categories: ["21 KM Half Marathon", "10 KM Beginners Delight"],
      note: "Register in this category if you are running for prize money.",
      featured: true,
    },
    {
      title: "Non-competitive",
      titleHi: "सामान्य पंजीकरण (इनाम केवल 6 KM में)",
      badge: "Cash prizes in 6 KM only",
      price: 500,
      categories: ["21 KM Half Marathon", "10 KM Beginners Delight", "6 KM Dream Run"],
      note: "Same race, timed. No prize money in 21 KM and 10 KM. In the 6 KM, the top 3 in each category win cash prizes.",
    },
  ],
  // From the organiser's prize sheet (22 Dec 2026). Open is the top 3 of any gender; Women is a separate
  // top 3 with the same amounts; 45+ is men and women each.
  prizes: {
    openToAll: {
      raceSlugs: ["6k"],
      who: "For 21 KM and 10 KM prize money, register in the competitive category. In the 6 KM, the top 3 in each category win, with no competitive entry needed.",
      whoHi: "21 KM और 10 KM की इनामी राशि के लिए कॉम्पिटिटिव श्रेणी में पंजीकरण करें। 6 KM में हर श्रेणी के टॉप 3 धावक जीतेंगे, कॉम्पिटिटिव पंजीकरण ज़रूरी नहीं।",
      short: "Prizes: competitive 21 & 10 KM, and top 3 in 6 KM categories",
      shortHi: "पुरस्कार: कॉम्पिटिटिव 21 और 10 KM, और 6 KM की हर श्रेणी के टॉप 3",
    },
    columns: ["Open", "Women", "45+"],
    columnNotes: ["Top 3, any gender", "Top 3 women", "Top 3 men, top 3 women"],
    highlightColumn: 1,
    banner: {
      title: "Separate prizes for women, same amounts as Open",
      text: "Open is for the top 3 finishers of any gender. Women have their own top 3. In 45+, men and women each have a top 3.",
      textHi: "ओपन में किसी भी जेंडर के टॉप 3 धावक जीतेंगे। महिलाओं के लिए अलग से टॉप 3 पुरस्कार हैं, राशि ओपन के बराबर। 45+ में पुरुष और महिला, दोनों के अलग-अलग टॉप 3 होंगे।",
    },
    races: [
      {
        name: "21 KM Half Marathon",
        color: "#02bff1",
        ranks: [
          [20000, 20000, 11000],
          [12000, 12000, 9000],
          [10000, 10000, 7000],
        ],
      },
      {
        name: "10 KM Beginners Delight",
        color: "#00914c",
        ranks: [
          [11000, 11000, 9000],
          [10000, 10000, 7000],
          [8000, 8000, 5000],
        ],
      },
      {
        name: "6 KM Dream Run",
        color: "#eb1e24",
        ranks: [
          [8000, 8000, 6000],
          [6000, 6000, 5000],
          [5000, 5000, 4000],
        ],
      },
    ],
  },
  stats: [],
  testimonials: [],
  sponsors: [],
  galleryImages: Array.from({ length: 8 }, (_, i) => img(`gallery/${String(i + 1).padStart(2, "0")}.jpg`)),
  // Remove once these are Raigarh's own photos
  galleryFrom: { en: "Photos from TGCG Raipur 2026, by the same LetsRun team", hi: "TGCG रायपुर 2026 की फ़ोटो, उसी लेट्सरन टीम की दौड़" },
  videos: {
    heroWide: { id: "3dhtVrIQtno", title: "TGCG Raigarh launch video", titleHi: "TGCG रायगढ़ लॉन्च वीडियो" },
    // Raipur's 2026 trailer, labelled as such (user, 31 Dec 2026)
    trailer: {
      id: "FCqwqHUlR28",
      eyebrow: "From TGCG Raipur 2026 · TGCG रायपुर 2026 से",
      title: "See what a TGCG race day feels like",
      titleHi: "देखिए TGCG की रेस डे कैसी होती है",
      note: "This video is from TGCG Raipur 2026, by the same LetsRun team.",
      noteHi: "यह वीडियो TGCG रायपुर 2026 का है, उसी लेट्सरन टीम की दौड़।",
    },
    gallery: [],
  },
  // Same list as Raipur (organiser, 29 Dec 2026); icons are picked from the English names (FacilityIcon)
  facilities: [
    { en: "Finisher medal", hi: "मेडल" },
    { en: "Chest number with timing chip", hi: "चेस्ट नंबर (चिप वाला)" },
    { en: "Dry-fit sports T-shirt", hi: "ड्राईफिट टी-शर्ट" },
    { en: "Bag", hi: "बेग" },
    { en: "Bottle", hi: "बोतल" },
    { en: "Napkin", hi: "नेपकिन" },
    { en: "Bib clips", hi: "बिब क्लिप" },
    { en: "Globally recognised online timing certificate", hi: "विश्व मान्यता प्राप्त टाइमिंग सर्टिफिकेट" },
    { en: "Beautiful open running track", hi: "सुंदर खुला दौड़ ट्रैक" },
    { en: "Warm-up Zumba", hi: "वार्मअप ज़ुम्बा" },
    { en: "Hot breakfast after the run", hi: "रन के बाद गरम नाश्ता" },
    { en: "Physio, games & more goodies", hi: "फिजियो, गेम्स और अन्य सुविधा" },
  ],
  images: {
    hero: img("hero.jpg"),
    card: img("card-2027.jpg"),
    facilitiesPhoto: img("gallery/04.jpg"),
  },
};

export const raigarhImg = img;
