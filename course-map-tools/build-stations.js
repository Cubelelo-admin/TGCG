// Builds the Raipur course map's stations (hydration, recharge, medical, toilets, entertainment)
// from the "Coordinates" sheet of  course-map-tools/TGCG 2026 Venue Plan Coordinates.xlsx
//   Column A = category (Entertainment / Replenish / Fascilities / Medical Aid)
//   Column B = label    (e.g. "Hydration", "Bio Toilet Female 2", "Medical Aid Ambulance 01")
//   Column C = "lat, lng"
// It replaces everything between the  <stations:auto>  markers in public/events/raipur/course-map/data/config.js.
// Run: node course-map-tools/build-stations.js
const fs = require("fs"), path = require("path");
const XLSX = require("xlsx");

const XL = path.join(__dirname, "TGCG 2026 Venue Plan Coordinates.xlsx");
const CFG = path.join(__dirname, "..", "public", "events", "raipur", "course-map", "data", "config.js");

// Sheet category -> category shown on the map (same order as the map's filters)
const CATEGORY = { entertainment: "Entertainment", replenish: "Replenish", fascilities: "Facilities", facilities: "Facilities", "medical aid": "Medical Aid" };

// label -> map icon type + what's available there (the words shown in the km table)
function describe(category, label) {
  const l = label.toLowerCase();
  if (category === "Replenish") return /recharge/.test(l) ? { type: "recharge", items: ["Recharge Station"] } : { type: "water", items: ["Hydration"] };
  if (category === "Medical Aid") {
    if (/physio/.test(l)) return { type: "physio", items: ["Physiotherapy"] };
    if (/ambulance/.test(l)) return { type: "ambulance", items: ["Ambulance"] };
    return { type: "medical", items: ["Medical aid"] };
  }
  if (category === "Facilities") {
    const f = /female/.test(l), m = /\bmale\b/.test(l);
    return { type: "toilet", items: [f && m ? "Toilet (Male & Female)" : f ? "Toilet (Female)" : m ? "Toilet (Male)" : "Toilet"] };
  }
  return { type: "music", items: [label] };
}
const SMALL = new Set(["with", "on", "and", "of", "the", "at"]);
const tidy = (s) => s.trim().replace(/\s+/g, " ").split(" ")
  .map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

const wb = XLSX.readFile(XL);
const rows = XLSX.utils.sheet_to_json(wb.Sheets.Coordinates || wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false }).slice(1);
const stations = [];
for (const [cat, label, coords] of rows) {
  if (!cat || !label || !coords) continue;
  const category = CATEGORY[String(cat).trim().toLowerCase()];
  if (!category) { console.warn("Skipped unknown category:", cat, label); continue; }
  const [lat, lng] = String(coords).split(",").map((v) => +v.trim());
  if (!isFinite(lat) || !isFinite(lng)) { console.warn("Skipped bad coordinates:", label, coords); continue; }
  const name = tidy(String(label));
  stations.push({ category, name, ...describe(category, name), lat: +lat.toFixed(7), lng: +lng.toFixed(7) });
}

const order = ["Replenish", "Medical Aid", "Facilities", "Entertainment"];
stations.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
let block = "", last = "";
for (const s of stations) {
  if (s.category !== last) { block += `    // ${s.category}\n`; last = s.category; }
  block += `    { category: ${JSON.stringify(s.category)}, type: ${JSON.stringify(s.type)}, name: ${JSON.stringify(s.name)}, lat: ${s.lat}, lng: ${s.lng}, items: ${JSON.stringify(s.items)} },\n`;
}

const src = fs.readFileSync(CFG, "utf8");
const re = /(\/\/ <stations:auto>[^\n]*\n)[\s\S]*?([ \t]*\/\/ <\/stations:auto>)/;
if (!re.test(src)) throw new Error("Markers // <stations:auto> ... // </stations:auto> not found in config.js");
fs.writeFileSync(CFG, src.replace(re, (_, a, b) => a + block + b));
console.log(`Wrote ${stations.length} stations to data/config.js:`, Object.fromEntries(order.map((c) => [c, stations.filter((s) => s.category === c).length])));
