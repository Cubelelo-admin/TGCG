import { RAIPUR_REGISTRATION_HALT, RAIPUR_REGISTRATION_LIMIT } from "@/lib/registration-halt";
import { organiser } from "../organiser";
import type { EventConfig } from "../types";
import { raipurPastResults } from "./past-results";
import { raipurRules } from "./rules";

// TGCG Raipur — update this file each edition.
const img = (p: string) => `/events/raipur/${p}`;

export const raipur: EventConfig = {
  slug: "raipur",
  basePath: "/raipur",
  name: "Hira The Great Chhattisgarh Run",
  shortName: "TGCG Raipur",
  city: "Naya Raipur",
  cityHi: "नया रायपुर",
  edition: 2026,
  tagline: "Run With The Flow",
  cause: "Run for Cleaner Rivers",
  date: "2026-12-20T04:00:00+05:30", // marathon start
  durationHours: 6.5,
  dateLabel: "Sunday, 20 December 2026",
  dateLabelHi: "रविवार, 20 दिसम्बर 2026",
  registrationDeadline: "14 December 2026, 11:59 PM",
  registrationDeadlineHi: "अंतिम पंजीकरण तिथि: 14 दिसम्बर 2026, रात 11:59 बजे",
  registrationDeadlineDate: "2026-12-14T23:59:59+05:30", // reopened 12 Dec for 21K and 42K only
  registrationHalt: RAIPUR_REGISTRATION_HALT, // paused 11 Dec; lifted 12 Dec; full and closed 13 Dec (RAIPUR_FULL)
  registrationLimit: RAIPUR_REGISTRATION_LIMIT, // 21 KM and 42 KM only 12 to 13 Dec; none since
  logo: { src: img("logo-tgcg-raipur.png"), width: 2067, height: 862 },
  venue: {
    name: "CBD Square",
    nameHi: "सीबीडी स्क्वायर",
    detail: "Naya Raipur, Chhattisgarh 492001",
    // The organiser's TGCG venue pin (map marker, directions, weather). The race start/finish flag on the
    // course map comes from the GPX files instead (course-map/data/config.js → startFinish).
    lat: 21.1660951,
    lng: 81.772543,
    bbox: "81.766,21.159,81.783,21.172",
    mapsUrl: "https://maps.app.goo.gl/KZfuojbGrsgDeLm98",
  },
  courseMap: "/events/raipur/course-map/index.html",
  rules: raipurRules,
  pastResults: raipurPastResults,
  nextEdition: {
    edition: 2027,
    name: "The Great Chhattisgarh Run 2027",
    date: "2027-12-19T04:00:00+05:30",
    dateLabel: "Sunday, 19 December 2027",
    dateLabelHi: "रविवार, 19 दिसम्बर 2027",
    registrationOpens: "Opens in August 2027",
    registrationOpensHi: "अगस्त 2027 में खुलेगा",
  },
  feedbackOpen: true, // race feedback form on Results and Gallery (answers: Admin → Registrations → Feedback)
  pastResultsGaps: [
    {
      label: "2020–21",
      after: 2022,
      note: "Due to COVID, the 2020 and 2021 editions were non-timed runs on an invite-only basis, so there are no official results or timing certificates for these years.",
      noteHi: "कोविड के कारण 2020 और 2021 की दौड़ केवल आमंत्रण पर और बिना टाइमिंग के हुई थी, इसलिए इन वर्षों के परिणाम या टाइमिंग सर्टिफिकेट उपलब्ध नहीं हैं।",
    },
  ],
  links: {
    register: "https://tgcg.run/register",
    policies: "/policies",
    raceInfoPdf: "https://tgcg.run/api/assets/race-information",
    raceReadyPdf: "/events/raipur/race-ready-raipur-2026.pdf",
    hotelsMap: "https://maps.app.goo.gl/DqvNrUkrCBEdKjzy9",
    bibVenueMap: "https://maps.app.goo.gl/yWgNTQfqKScXoh917",
    photos: "https://wedding-gatha.samaro.ai/tgcg/gallery/media/my-photos",
    photosQr: "/events/raipur/photos-qr.png",
    // Remove both once the final results (15 Jan) and the downloadable photos (21 Dec night) are out.
    finalResultsBy: { en: "15 January", hi: "15 जनवरी" },
    photosNote: {
      en: "The official photos will be ready to download tonight, Monday 21 December.",
      hi: "आधिकारिक फ़ोटो आज रात, सोमवार 21 दिसम्बर, डाउनलोड के लिए उपलब्ध होंगी।",
    },
    // results: "https://<timing-partner>/results?bib={bib}",  // add when the timing partner shares the link
  },
  contact: {
    whatsappNumber: organiser.whatsappNumber,
    whatsappUrl: organiser.whatsappUrl,
    email: organiser.email,
  },
  socials: [
    { name: "Instagram", handle: "@tgcg.run", url: "https://www.instagram.com/tgcg.run/" },
    { name: "Facebook", handle: "LetsRun", url: "https://www.facebook.com/letsrun.us/" },
    { name: "YouTube", handle: "@letsrunteam1317", url: "https://www.youtube.com/@letsrunteam1317" },
  ],
  instagram: {
    handle: "@tgcg.run",
    url: "https://www.instagram.com/tgcg.run/",
    // Paste post or reel links here to embed them on the home page, e.g.
    // "https://www.instagram.com/p/ABC123xyz/", "https://www.instagram.com/reel/DEF456uvw/"
    posts: [],
    // Live feed of @tgcg.run: paste the Behold.so JSON link here (or set INSTAGRAM_TOKEN_RAIPUR in .env.local)
    feedUrl: "https://feeds.behold.so/RllO5qQan1FzSiBbO2Hh",
  },
  nav: [
    // Order: the first six show in the header bar; the rest sit under "More".
    { href: "/race-info", label: "Race Info", labelHi: "जानकारी" },
    { href: "/course-map", label: "Course Map", labelHi: "रूट मैप" },
    { href: "/races", label: "Races & Fees", labelHi: "दौड़" },
    { href: "/race-day", label: "Race Day", labelHi: "रेस डे" },
    { href: "/pace-calculator", label: "Pace Calculator", labelHi: "पेस कैलकुलेटर" },
    { href: "/gallery", label: "Gallery", labelHi: "गैलरी" },
    { href: "/comrades-qualifier", label: "Comrades Qualifier", more: true },
    { href: "/rules", label: "Rules & FAQ", labelHi: "नियम", more: true },
    { href: "/results", label: "Results & Certificates", labelHi: "परिणाम", more: true },
    { href: "/contact", label: "Contact", labelHi: "संपर्क", more: true },
  ],
  races: [
    {
      slug: "marathon",
      name: "Marathon",
      nameHi: "मैराथन",
      distance: "42.195 KM",
      km: 42.195,
      minAge: 18,
      assemble: "3:30 AM",
      warmup: "3:40 AM",
      start: "4:00 AM",
      cutoff: "6:30 hrs",
      endBy: "10:30 AM",
      track: "Track A",
      routeUrl: "https://www.plotaroute.com/route/2027134?units=km",
      courseMapId: "42k",
      gpx: "/events/raipur/course-map/gpx/42KM Marathon.gpx",
      courseNote: "42 KM runners will run the 21.1 KM loop twice (2 × 21.1 KM)",
      courseNoteHi: "42 KM धावक 21.1 KM का लूप दो बार दौड़ेंगे (2 × 21.1 KM)",
      color: "#f6c71b",
      motto: "Run the Extraordinary",
      waMeasured: true,
    },
    {
      slug: "half-marathon",
      name: "Half Marathon",
      nameHi: "हाफ मैराथन",
      distance: "21.097 KM",
      km: 21.0975,
      minAge: 16,
      assemble: "5:00 AM",
      warmup: "5:10 AM",
      start: "5:30 AM",
      cutoff: "3:30 hrs",
      endBy: "9:00 AM",
      track: "Track A",
      routeUrl: "https://www.plotaroute.com/route/2082962?units=km",
      courseMapId: "21k",
      gpx: "/events/raipur/course-map/gpx/21KM Half Marathon.gpx",
      courseNote: "21.1 KM runners will take a U-turn at the 10.54 KM mark",
      courseNoteHi: "21.1 KM धावक 10.54 KM मार्क से U-टर्न लेंगे",
      color: "#02bff1",
      motto: "Strong Steps, Brighter Tomorrows",
      waMeasured: true,
    },
    {
      slug: "10k",
      name: "Beginners Delight",
      nameHi: "बिगिनर्स डिलाइट",
      distance: "10 KM",
      km: 10,
      minAge: 14,
      assemble: "6:00 AM",
      warmup: "6:10 AM",
      start: "6:30 AM",
      cutoff: "2:00 hrs",
      endBy: "8:30 AM",
      track: "Track A",
      routeUrl: "https://www.plotaroute.com/route/2080162?units=km",
      courseMapId: "10k",
      gpx: "/events/raipur/course-map/gpx/10KM Beginers Delight.gpx",
      courseNote: "10 KM runners will take a U-turn at the 5 KM mark",
      courseNoteHi: "10 KM धावक 5 KM मार्क से U-टर्न लेंगे",
      color: "#00914c",
      motto: "Start Today, Go Further",
      waMeasured: true,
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
      track: "Track B",
      routeUrl: "https://www.plotaroute.com/route/2080164?units=km",
      courseMapId: "6k",
      gpx: "/events/raipur/course-map/gpx/6KM Dream Run.gpx",
      courseNote: "6 KM runners will take a U-turn at the 3 KM mark",
      courseNoteHi: "6 KM धावक 3 KM मार्क से U-टर्न लेंगे",
      color: "#eb1e24",
      motto: "Run, Feel Good",
    },
  ],
  fees: [
    {
      title: "Competitive",
      titleHi: "नकद पुरस्कार (इनाम) इच्छुक पंजीकरण राशि",
      badge: "Cash prizes",
      price: 1750,
      categories: ["42 KM Marathon", "21 KM Half Marathon", "10 KM Beginners Delight"],
      note: "Register in this category if you are running for prize money.",
      featured: true,
    },
    {
      title: "Non-competitive",
      titleHi: "सामान्य पंजीकरण राशि (बिना इनाम के)",
      badge: "No prizes",
      price: 1450,
      categories: ["42 KM Marathon", "21 KM Half Marathon", "10 KM Beginners Delight", "6 KM Dream Run"],
      note: "Same facilities, timed certificate and medal.",
    },
  ],
  // From the prize money poster (public/events/raipur/medal.jpg). Same amount for men and women in each category.
  prizes: {
    columns: ["Open", "35 to 45 yrs", "46 & above"],
    races: [
      {
        name: "42 KM Marathon",
        color: "#f6c71b",
        ranks: [
          [50000, 20000, 15000],
          [20000, 15000, 10000],
          [15000, 10000, 8000],
        ],
      },
      {
        name: "21 KM Half Marathon",
        color: "#02bff1",
        ranks: [
          [25000, 10000, 8000],
          [15000, 9000, 7000],
          [10000, 7000, 5000],
        ],
      },
      {
        name: "10 KM",
        color: "#00914c",
        ranks: [
          [15000, 9000, 7000],
          [11000, 7000, 6000],
          [8000, 5000, 5000],
        ],
      },
    ],
    // "Same for men and women" is now shown as a banner above the tables (PrizeTable.tsx)
  },
  bibCollection: {
    venue: "Town Hall",
    address: "Collectorate Garden, Kachari Chowk, Raipur, Chhattisgarh 492001",
    image: { src: img("bib-venue-townhall.jpg"), alt: "Town Hall, Raipur", width: 300, height: 250 },
    parking: "Multi level parking",
    slots: [
      { day: "18 December 2026", time: "12 PM – 7 PM" },
      { day: "19 December 2026", time: "11 AM – 3 PM" },
    ],
    note: "If you registered through your company / HR / corporate, collect your BIB from them — not from the venue above.",
    noteHi:
      "अगर आप का पंजीकरण आपकी कंपनी / HR / corporate के द्वारा हुआ है तो BIB वहीं पे मिलेगा, ऊपर दिए हुए स्थान मे नहीं। कृपया वहाँ संपर्क करें।",
    corporateViaHr: true,
    clipsVideo: "abkvxg_-cPA",
  },
  raceDay: {
    courseVideo: "InNi0dAfr40", // course guide (the user's link, 13 Dec 2026)
    // Event programme (user, 18–19 Dec 2026), merged by time with the race timings in the whole-morning timeline.
    // Items with a thumb show as picture cards. Kola Bari thumbnail: the YouTube cover, black bars cropped;
    // HallaWood: their Instagram profile picture, cropped to the logo.
    programme: [
      { time: "3:20 AM", title: "Pooja vandan", titleHi: "पूजा वंदन", icon: "🪔" },
      { time: "7:15 AM", title: "LetsRun team stage address", icon: "🎤" },
      {
        time: "7:45 AM",
        title: "TGCG Social Street starts",
        icon: "🛍️",
        link: { href: "/race-ready#carnival", label: "Stalls" },
      },
      {
        time: "8:00 AM",
        end: "8:15 AM",
        kicker: "🎭 Special stage presentation · विशेष मंच प्रस्तुति",
        title: "Kola Bari",
        titleHi: "कोला बारी",
        tagline: "छत्तीसगढ़ के माटी, संस्कृति और स्वाद के रंग",
        by: "Dr. Rajju Kumar",
        text: "A special stage presentation on the land, culture and flavours of Chhattisgarh, to promote tourism in the state.",
        textHi: "छत्तीसगढ़ की माटी, संस्कृति और स्वाद पर एक विशेष मंच प्रस्तुति।",
        supportedBy: "Chhattisgarh Tourism",
        supportedByLogo: "/events/raipur/cg-tourism-logo.webp", // tourism.cgstate.gov.in/images/logo-dark.png
        thumb: "/events/raipur/kola-bari.webp",
        video: "42UeHF6zGx8",
      },
      { time: "8:00 AM", end: "10:00 AM", title: "Medal distribution", icon: "🏅", place: "Inside the holding area" },
      { time: "8:15 AM", end: "10:30 AM", title: "DJ fun zone", icon: "🎧", by: "Mr Moin Khan", place: "Run start area" },
      {
        time: "8:30 AM",
        end: "onwards",
        kicker: "🎶 Live morning concert",
        title: "HallaWood band",
        tagline: "9 Musicians. One Mission 💃",
        place: "Post-run holding area",
        text: "The Party Mashup out now!",
        thumb: "/events/raipur/hallawood.webp",
      },
      { time: "11:00 AM", title: "Event concludes", icon: "🙏" },
    ],
    // From the course map (course-map/data/config.js → places)
    parking: ["Car, bike & bus parking next to the Start / Finish at CBD Square"],
    parkingMap: "https://maps.app.goo.gl/Zj2QNejofLHAUkP16",
    bagDrop: "Baggage counter & lost and found near the Start / Finish at CBD Square, open 3:00 AM – 11:00 AM",
    baggageCounter: { lat: 21.16655, lng: 81.77291, hours: "3:00 AM – 11:00 AM" },
    tracksIntro: [
      { en: "There are 2 different tracks this year", hi: "इस साल 2 अलग-अलग ट्रैक हैं" },
      {
        en: "42 / 21 / 10 KM, competitive and non-competitive, share a common track",
        hi: "42 / 21 / 10 KM (कॉम्पिटिटिव और नॉन-कॉम्पिटिटिव) का ट्रैक एक ही है",
      },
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
      {
        en: "There will be direction arrows wherever there is a turn.",
        hi: "हर मोड़ पर दिशा बताने वाले तीर लगे होंगे।",
      },
      {
        en: "All official participants have been allotted unique numbers and BIBs.",
        hi: "सभी आधिकारिक प्रतिभागियों को अलग (यूनिक) नंबर और BIB दिए गए हैं।",
      },
      {
        en: "You will get water bottles. PLEASE dispose of them properly in bins, and keep yours with you until you find one.",
        hi: "आपको पानी की बोतलें मिलेंगी। कृपया उन्हें डस्टबिन में ही डालें, जब तक डस्टबिन न मिले, बोतल अपने पास रखें।",
      },
      {
        en: "Bring everything you need and keep your belongings safe. The organisers are not responsible for any loss or theft.",
        hi: "ज़रूरत का सामान साथ लाएँ और अपना सामान सुरक्षित रखें। किसी भी नुकसान या चोरी के लिए आयोजक ज़िम्मेदार नहीं हैं।",
      },
    ],
    wearBring: [
      {
        icon: "👟",
        title: "Wear",
        titleHi: "क्या पहनें",
        items: [
          {
            en: "Shoes and clothes you've already trained in. Race day isn't the day to try new ones.",
            hi: "वही जूते और कपड़े पहनें जिनमें आपने अभ्यास किया है। रेस डे पर नई चीज़ें न आज़माएँ।",
          },
          {
            en: "Your BIB on the front, fully visible, pinned with the BIB clips.",
            hi: "BIB टी-शर्ट के सामने, साफ़ दिखता हुआ, BIB क्लिप से लगाएँ।",
          },
          { en: "Don't fold or cover the timing chip. No chip, no timing.", hi: "टाइमिंग चिप को मोड़ें या ढकें नहीं। चिप नहीं तो टाइमिंग नहीं।" },
          {
            en: "A light layer for the early-morning December chill that you can drop at the baggage counter.",
            hi: "दिसंबर की सुबह की ठंड के लिए हल्की परत पहनें, जिसे सामान काउंटर पर जमा कर सकें।",
          },
          { en: "Any sports jersey; you don't need a club kit.", hi: "कोई भी स्पोर्ट्स जर्सी पहन सकते हैं; क्लब किट ज़रूरी नहीं।" },
        ],
      },
      {
        icon: "🎒",
        title: "Bring",
        titleHi: "क्या लाएँ",
        items: [
          { en: "Your BIB (collected at the Expo; no BIBs on race day)", hi: "अपना BIB (एक्सपो से लिया हुआ; रेस डे पर BIB नहीं मिलेगा)" },
          { en: "Photo ID", hi: "फ़ोटो ID" },
          { en: "A small bag for the baggage counter, if you need it", hi: "ज़रूरत हो तो सामान काउंटर के लिए एक छोटा बैग" },
          { en: "Energy gels or snacks if you use them on long runs (42 / 21 KM)", hi: "लंबी दौड़ (42 / 21 KM) में लेते हों तो एनर्जी जेल या स्नैक्स" },
          {
            en: "Any personal medicines. If you have a medical condition, mark a cross on the front of your BIB and write the details on the back.",
            hi: "अपनी दवाइयाँ। कोई बीमारी हो तो BIB के सामने क्रॉस बनाएँ और पीछे उसकी जानकारी लिखें।",
          },
          { en: "Your emergency contact filled in on the back of your BIB", hi: "BIB के पीछे आपातकालीन संपर्क नंबर भरा हुआ" },
        ],
      },
      {
        icon: "🚫",
        title: "Don't bring",
        titleHi: "क्या न लाएँ",
        items: [
          { en: "Valuables and big bags", hi: "कीमती सामान और बड़े बैग" },
          { en: "Headphones (strongly discouraged on the course)", hi: "हेडफ़ोन (कोर्स पर बिल्कुल न लगाएँ)" },
          { en: "Prams, pets or cycles on the course", hi: "कोर्स पर प्राम, पालतू जानवर या साइकिल" },
        ],
      },
    ],
  },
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
  hotels: [
    { name: "Courtyard Marriott", phone: "7714330000" },
    { name: "Hyatt Raipur", phone: "8370009064" },
    { name: "Ariena", phone: "7714054056" },
    { name: "Tulip Arena", phone: "7223058886" },
    { name: "Clarks Inn", phone: "9109163562" },
    { name: "Magneto Guest Rooms", phone: "9691922226" },
  ],
  highlight: {
    eyebrow: "Built for your personal best",
    title: "India's fastest Comrades qualifier course",
    points: [
      "World Athletics measured course since 2019",
      "2 × 21.1 km laps on a flat, fast course with aid every 3 km or less",
      "Registered for Comrades 2027? Show proof and get your full fee refunded",
    ],
    href: "/comrades-qualifier",
    cta: "Comrades qualifier details",
  },
  // Numbers count up when scrolled into view. Add real totals here, e.g.
  // { value: 12000, suffix: "+", label: "finishers so far", labelHi: "फिनिशर" }
  stats: [
    { value: 4, label: "race categories", labelHi: "दौड़ श्रेणियाँ" },
    { value: 1450, prefix: "₹", label: "entry from", labelHi: "पंजीकरण शुल्क से" },
    { value: 50000, prefix: "₹", label: "top marathon prize", labelHi: "मैराथन का सर्वोच्च इनाम" },
    { value: 2019, plain: true, label: "World Athletics measured since", labelHi: "से प्रमाणित कोर्स" },
  ],
  // Runner quotes appear on the home page once added, e.g.
  // { quote: "My first half marathon…", name: "Priya S.", detail: "Half Marathon 2025", photo: img("testimonials/priya.jpg") }
  testimonials: [],
  // Individual sponsor logos (shown as a logo wall). Until added, the sponsors poster below is shown.
  // { name: "Hira", logo: img("sponsors/hira.png"), url: "https://...", tier: "Title partner" }
  sponsors: [],
  videos: {
    hero: "CvWD1hgjuMk",
    // Edition films, newest first (titles from the LetsRun YouTube channel)
    gallery: [
      { id: "W-ekY87Mds8", title: "TGCG.run 2025", year: 2025, note: "Official film of the latest edition" },
      { id: "6QFGF42GMA8", title: "TGCG.run 2024", year: 2024, note: "Edition film" },
      { id: "d7iIxBuqxXY", title: "TGCG.run 2023", year: 2023, note: "Edition film" },
      { id: "swm8nJZSOlo", title: "TGCG.run 2022", year: 2022, note: "Edition film" },
      { id: "danL7Q5fsXY", title: "TGCG 2021", year: 2021, note: "Edition film" },
      { id: "O0OGxkx0yVg", title: "TGCG 2020", year: 2020, note: "Edition film" },
      { id: "0OPDCosrqcs", title: "TGCG.run 2019", year: 2019, note: "First World Athletics measured course" },
      { id: "6mK1BdCpp3s", title: "LetsRun 2018", year: 2018, note: "Event film" },
      { id: "pLgFAWAAV6Y", title: "LetsRun 2017", year: 2017, note: "Where it all began · flagship event" },
    ],
  },
  // Photos 09–30 (01–08 are the 2026 theme slides, shown separately below)
  galleryImages: Array.from({ length: 22 }, (_, i) => img(`gallery/${String(i + 9).padStart(2, "0")}.jpg`)),
  theme: {
    title: "Rivers of Chhattisgarh",
    titleHi: "छत्तीसगढ़ की नदियाँ",
    tagline: "Run. Belong. Preserve.",
    intro:
      "The theme for HIRA – The Great Chhattisgarh Run 2026 celebrates the state's rich river heritage and the vital role rivers play in sustaining life, nature, culture and communities. Through it, we highlight Chhattisgarh's beautiful rivers, their ecological significance, the biodiversity and livelihoods they support, and the importance of conserving and rejuvenating these lifelines for future generations. Just as rivers connect landscapes and communities, running brings people together through a shared spirit of fitness, unity and belonging. TGCG combines the joy of running with a larger message of environmental awareness and responsibility.",
    images: Array.from({ length: 8 }, (_, i) => img(`gallery/${String(i + 1).padStart(2, "0")}.jpg`)),
  },
  images: {
    hero: img("gallery/23.jpg"),
    card: img("card.jpg"),
    facilities: img("facilities.webp"),
    schedule: img("race-schedule.png"),
    ageEligibility: img("age-eligibility.png"),
    // medal: img("medal-photo.jpg"),  // add a real photo of the finisher medal to show it on the home page
    prizeMoney: img("medal.jpg"), // (file is the prize money poster)
    // "Thank you for the support" posters (user, 19 Dec 2026): wide for screens, tall for phones and the offline PDF
    sponsors: img("sponsors/thank-you-2026.webp"),
    sponsorsPortrait: img("sponsors/thank-you-2026-portrait.webp"),
  },
};

// Raipur-only pages
export const raipurExtras = {
  comradesVideo: "2HkaVO2LAhM",
  comradesMap: img("comrades-map.png"),
  comradesCert: img("comrades-cert.png"),
};
