// =====================================================================
//  EDIT THIS FILE to update event details, race categories & stations.
//  Values marked TODO are placeholders waiting for real info.
// =====================================================================
window.CONFIG = {
  event: {
    name: "Hira The Great Chhattisgarh Run",
    logo: "assets/logo-black.png",      // logo for day mode
    logoDark: "",                       // optional white logo for night mode (else black logo on a light plate)
    tagline: "Course guide",
    date: "SUN 20 DEC 2026",
    city: "Nava Raipur",
    venue: "CBD Square, Nava Raipur",   // provisional — exact spot to be confirmed
    venueLink: "https://maps.app.goo.gl/KZfuojbGrsgDeLm98",
    // Common Start & Finish point for ALL tracks (where the flag is drawn)
    startFinish: { lat: 21.165654, lng: 81.774223 },
    footerNote: "Follow marshals and course signage on race day.",
  },

  // One entry per race. `gpx` must match a file name in /gpx.
  //   distance: official distance shown on the stat card (GPX-measured length is shown under the elevation chart)
  //   cutoff: time limit; endBy: clock time the course closes
  //   track: course name used on race day; categories: "Competitive" (prize money) / "Non-competitive"
  races: [
    { id: "42k", label: "42K", name: "Marathon",          gpx: "42KM Marathon.gpx",         distance: "42.195 km", color: "#f5c400",
      track: "Track A", categories: ["Competitive", "Non-competitive"],
      assemble: "3:30 AM", warmup: "3:40 AM", start: "4:00 AM", cutoff: "6:30 hrs", endBy: "10:30 AM" },
    { id: "21k", label: "21K", name: "Half Marathon",     gpx: "21KM Half Marathon.gpx",    distance: "21.09 km",  color: "#1f6fd1",
      track: "Track A", categories: ["Competitive", "Non-competitive"],
      assemble: "5:00 AM", warmup: "5:10 AM", start: "5:30 AM", cutoff: "3:30 hrs", endBy: "9:00 AM" },
    { id: "10k", label: "10K", name: "Beginners Delight", gpx: "10KM Beginers Delight.gpx", distance: "10 km",     color: "#22a447",
      track: "Track A", categories: ["Competitive", "Non-competitive"],
      assemble: "6:00 AM", warmup: "6:10 AM", start: "6:30 AM", cutoff: "2:00 hrs", endBy: "8:30 AM" },
    { id: "6k",  label: "6K",  name: "Dream Run",         gpx: "6KM Dream Run.gpx",         distance: "6 km",      color: "#e03131",
      track: "Track B", categories: ["Non-competitive"],
      assemble: "6:30 AM", warmup: "6:40 AM", start: "7:30 AM", cutoff: "1:30 hrs", endBy: "9:00 AM" },
  ],

  // Venue facilities shown on every race (not on the route).
  //   type: "parking" | "toilet" | "medical" | "baggage" | "info" | "food"
  places: [
    { name: "Parking — Car, Bike & Bus", type: "parking", lat: 21.167222, lng: 81.773312,
      link: "https://maps.app.goo.gl/Zj2QNejofLHAUkP16" },
  ],

  // Course stations: hydration, recharge, medical, toilets and entertainment.
  // GENERATED from course-map-tools/TGCG 2026 Venue Plan Coordinates.xlsx (sheet "Coordinates").
  // Do not edit between the markers: update the Excel file, then run  node course-map-tools/build-stations.js
  //   category: "Replenish" | "Medical Aid" | "Facilities" | "Entertainment"  (the filters on the map)
  //   type: icon (water, recharge, medical, physio, ambulance, toilet, music)
  //   A point within 80 m of a race route is shown on that race at every pass (out & back, 42K second lap)
  //   and its items appear in that km row of the km table. Points on no route (venue area) show on every race
  //   and are listed as Start / Finish facilities.
  stations: [
    // <stations:auto> (generated, do not edit)
    // Replenish
    { category: "Replenish", type: "water", name: "Hydration", lat: 21.1657724, lng: 81.7739403, items: ["Hydration"] },
    { category: "Replenish", type: "water", name: "Hydration", lat: 21.1600916, lng: 81.7938103, items: ["Hydration"] },
    { category: "Replenish", type: "water", name: "Hydration", lat: 21.1636714, lng: 81.7873031, items: ["Hydration"] },
    { category: "Replenish", type: "recharge", name: "Recharge Station", lat: 21.1637048, lng: 81.7871649, items: ["Recharge Station"] },
    { category: "Replenish", type: "recharge", name: "Recharge Station", lat: 21.1726688, lng: 81.7905241, items: ["Recharge Station"] },
    { category: "Replenish", type: "recharge", name: "Recharge Station", lat: 21.193025, lng: 81.7980965, items: ["Recharge Station"] },
    { category: "Replenish", type: "recharge", name: "Recharge Station", lat: 21.2090698, lng: 81.8130943, items: ["Recharge Station"] },
    { category: "Replenish", type: "recharge", name: "Recharge Station", lat: 21.1934788, lng: 81.816189, items: ["Recharge Station"] },
    // Medical Aid
    { category: "Medical Aid", type: "physio", name: "Physio F95", lat: 21.1657462, lng: 81.7740252, items: ["Physiotherapy"] },
    { category: "Medical Aid", type: "medical", name: "Medical Aid Stall", lat: 21.1657639, lng: 81.7739815, items: ["Medical aid"] },
    { category: "Medical Aid", type: "ambulance", name: "Medical Aid Ambulance 04", lat: 21.1620263, lng: 81.7996097, items: ["Ambulance"] },
    { category: "Medical Aid", type: "ambulance", name: "Medical Aid Ambulance 02", lat: 21.1931276, lng: 81.7981298, items: ["Ambulance"] },
    { category: "Medical Aid", type: "ambulance", name: "Medical Aid Ambulance 03", lat: 21.19246, lng: 81.81589, items: ["Ambulance"] },
    { category: "Medical Aid", type: "ambulance", name: "Medical Aid Ambulance 01", lat: 21.1648991, lng: 81.7776201, items: ["Ambulance"] },
    // Facilities
    { category: "Facilities", type: "toilet", name: "Bio Toilet Female 2", lat: 21.1625611, lng: 81.7838772, items: ["Toilet (Female)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Female 3", lat: 21.1873535, lng: 81.7959046, items: ["Toilet (Female)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Female 6", lat: 21.1977721, lng: 81.8172631, items: ["Toilet (Female)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Female 9 & 10", lat: 21.1621904, lng: 81.7979859, items: ["Toilet (Female)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Male 1", lat: 21.1625796, lng: 81.78382, items: ["Toilet (Male)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Male 4", lat: 21.1873345, lng: 81.7958949, items: ["Toilet (Male)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Male 5", lat: 21.1977321, lng: 81.8172524, items: ["Toilet (Male)"] },
    { category: "Facilities", type: "toilet", name: "Male / Female Toilet", lat: 21.1669643, lng: 81.7692926, items: ["Toilet (Male & Female)"] },
    { category: "Facilities", type: "toilet", name: "Bio Toilet Male 7 & 8", lat: 21.1621764, lng: 81.7979204, items: ["Toilet (Male)"] },
    { category: "Facilities", type: "toilet", name: "Male / Female Toilet", lat: 21.1658625, lng: 81.7714338, items: ["Toilet (Male & Female)"] },
    // Entertainment
    { category: "Entertainment", type: "music", name: "Dhumal Wala", lat: 21.1655834, lng: 81.7743398, items: ["Dhumal Wala"] },
    { category: "Entertainment", type: "music", name: "Dhol Wala Medal", lat: 21.1660425, lng: 81.7714258, items: ["Dhol Wala Medal"] },
    { category: "Entertainment", type: "music", name: "Artist Gadwa Baja", lat: 21.1727083, lng: 81.7905423, items: ["Artist Gadwa Baja"] },
    { category: "Entertainment", type: "music", name: "Artist Solo Singer with Clap Box", lat: 21.1621057, lng: 81.7976611, items: ["Artist Solo Singer with Clap Box"] },
    { category: "Entertainment", type: "music", name: "DJ on Wheels", lat: 21.1618028, lng: 81.7867717, items: ["DJ on Wheels"] },
    { category: "Entertainment", type: "music", name: "TGCG Anthem", lat: 21.1845, lng: 81.79496, items: ["TGCG Anthem"] },
    { category: "Entertainment", type: "music", name: "Dhol Wala", lat: 21.2022421, lng: 81.801466, items: ["Dhol Wala"] },
    { category: "Entertainment", type: "music", name: "TGCG Anthem", lat: 21.2090698, lng: 81.8130943, items: ["TGCG Anthem"] },
    { category: "Entertainment", type: "music", name: "Dhol Wala", lat: 21.1936253, lng: 81.8161786, items: ["Dhol Wala"] },
    // </stations:auto>
  ],
};
