// Builds an offline PDF guide for TGCG Raipur from the site's own content.
//
//   node scripts/raipur-guide/build.cjs
//
// Reads src/site/content/raipur (races, fees, prizes, rules, FAQ, results), the course-map GPX files and
// station config, and the photos in public/events/raipur. Writes:
//   scripts/raipur-guide/out/TGCG-Raipur-2026-Guide.pdf
// Re-run it whenever the Raipur content changes. Needs Google Chrome or Microsoft Edge installed.
//
// Pages are fixed A4 sheets (so the contents page can print page numbers). If a page's content no longer
// fits, the build stops and names the page: trim the text or move it to another page.

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(__dirname, "out");
const BUILD = path.join(OUT, "build");
const IMG_SRC = path.join(ROOT, "public/events/raipur");
const SITE = "https://tgcg.run";

const ts = require(path.join(ROOT, "node_modules/typescript"));
const sharp = require(path.join(ROOT, "node_modules/sharp"));
const QR = require(path.join(ROOT, "node_modules/qrcode"));

// ---------- load the site's TypeScript content ----------
const CONTENT = path.join(ROOT, "src/site/content");
const JS = path.join(BUILD, "content");
function transpile(rel) {
  const src = fs.readFileSync(path.join(CONTENT, rel), "utf8");
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } });
  const dest = path.join(JS, rel.replace(/\.ts$/, ".js"));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out.outputText);
}

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rupee = (n) => "₹" + n.toLocaleString("en-IN");
const short = (url) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
const link = (url, text) => `<a href="${esc(url)}">${esc(text ?? short(url))}</a>`;

async function qr(url) {
  return QR.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#093556", light: "#ffffff00" } });
}

async function img(rel, { w = 1400, q = 78, png = false } = {}) {
  const name = rel.replace(/[\\/]/g, "_").replace(/\.\w+$/, png ? ".png" : ".jpg");
  const dest = path.join(BUILD, "img", name);
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    let p = sharp(path.join(IMG_SRC, rel)).resize({ width: w, withoutEnlargement: true });
    p = png ? p.png({ compressionLevel: 9 }) : p.flatten({ background: "#ffffff" }).jpeg({ quality: q, mozjpeg: true });
    await p.toFile(dest);
  }
  return "img/" + name;
}

// ---------- GPX → course map SVG ----------
function readGpx(file) {
  const xml = fs.readFileSync(path.join(IMG_SRC, "course-map/gpx", file), "utf8");
  const pts = [...xml.matchAll(/<trkpt lat="([\d.]+)" lon="([\d.]+)">(?:<ele>([\d.]+)<\/ele>)?/g)].map((m) => ({ lat: +m[1], lng: +m[2], ele: m[3] ? +m[3] : null }));
  let d = 0;
  pts.forEach((p, i) => {
    if (i) d += hav(pts[i - 1], p);
    p.km = d;
  });
  return pts;
}
function hav(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const atKm = (pts, km) => pts.reduce((best, p) => (Math.abs(p.km - km) < Math.abs(best.km - km) ? p : best), pts[0]);

function courseSvg(trackA, trackB, stations, start) {
  const all = [...trackA, ...trackB];
  const lat0 = all.reduce((s, p) => s + p.lat, 0) / all.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = all.map((p) => p.lng * kx), ys = all.map((p) => p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const W = 560, H = 520, pad = 34;
  const s = Math.min((W - 2 * pad) / (maxX - minX), (H - 2 * pad) / (maxY - minY));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxY - minY) * s) / 2;
  const P = (p) => [ox + (p.lng * kx - minX) * s, H - (oy + (p.lat - minY) * s)];
  const line = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${P(p).map((v) => v.toFixed(1)).join(",")}`).join("");
  const outA = trackA.filter((p) => p.km <= 10.6);
  const kmMarks = [2, 4, 6, 8].map((k) => ({ k, p: P(atKm(outA, k)) }));
  const uturns = [
    { label: "10K U-turn · 5 km", p: P(atKm(trackA, 5)), c: "#2e9a4c", dx: -16, dy: 0, anchor: "end" },
    { label: "21K / 42K U-turn · 10.54 km", p: P(atKm(trackA, 10.54)), c: "#1f8fb3", dx: 0, dy: 24, anchor: "end" },
    { label: "6K U-turn · 3 km", p: P(atKm(trackB, 3)), c: "#ef8a1f", dx: 14, dy: 0, anchor: "start" },
  ];
  const st = stations.map((x, i) => ({ ...x, n: i + 1, p: P(x) }));
  const sf = P(start);
  return `<svg viewBox="0 0 ${W} ${H}" class="course-svg" xmlns="http://www.w3.org/2000/svg">
  <defs><pattern id="grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#e7dccd" stroke-width="1"/></pattern></defs>
  <rect width="${W}" height="${H}" rx="14" fill="#fbf4e9"/><rect width="${W}" height="${H}" rx="14" fill="url(#grid)"/>
  <path d="${line(trackA)}" fill="none" stroke="#fff" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="${line(trackA)}" fill="none" stroke="#093556" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="${line(trackB)}" fill="none" stroke="#fff" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"/>
  <path d="${line(trackB)}" fill="none" stroke="#ef8a1f" stroke-width="4.5" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="9 5"/>
  ${kmMarks.map((m) => `<g><circle cx="${m.p[0]}" cy="${m.p[1]}" r="9" fill="#fff" stroke="#093556" stroke-width="1.5"/><text x="${m.p[0]}" y="${m.p[1] + 3.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#093556">${m.k}</text></g>`).join("")}
  ${uturns.map((u) => `<g><circle cx="${u.p[0]}" cy="${u.p[1]}" r="6" fill="${u.c}" stroke="#fff" stroke-width="2"/><text x="${u.p[0] + u.dx}" y="${u.p[1] + 4 + u.dy}" text-anchor="${u.anchor}" font-size="11.5" font-weight="700" fill="${u.c}" paint-order="stroke" stroke="#fbf4e9" stroke-width="4">↩ ${u.label}</text></g>`).join("")}
  ${st.map((x) => `<g><circle cx="${x.p[0]}" cy="${x.p[1]}" r="10" fill="${x.type === "water" ? "#1f8fb3" : "#e31e24"}" stroke="#fff" stroke-width="2"/><text x="${x.p[0]}" y="${x.p[1] + 4}" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">${x.n}</text></g>`).join("")}
  <g><circle cx="${sf[0]}" cy="${sf[1]}" r="13" fill="#1d1a16" stroke="#f9b44e" stroke-width="3"/><text x="${sf[0]}" y="${sf[1] + 5}" text-anchor="middle" font-size="13">🏁</text>
  <text x="${sf[0] - 14}" y="${sf[1] + 30}" text-anchor="start" font-size="12" font-weight="800" fill="#1d1a16" paint-order="stroke" stroke="#fbf4e9" stroke-width="4">START / FINISH · CBD Square</text></g>
  <g transform="translate(${W - 36},44)"><path d="M0 -20 L7 0 L0 -5 L-7 0Z" fill="#093556"/><text y="14" text-anchor="middle" font-size="12" font-weight="800" fill="#093556">N</text></g>
</svg>`;
}

function elevSvg(pts) {
  const W = 800, H = 120, pb = 20, pt = 8;
  const eles = pts.map((p) => p.ele);
  const lo = Math.min(...eles) - 4, hi = Math.max(...eles) + 4, total = pts[pts.length - 1].km;
  const x = (k) => (k / total) * W, y = (e) => pt + (1 - (e - lo) / (hi - lo)) * (H - pt - pb);
  const l = pts.map((p, i) => `${i ? "L" : "M"}${x(p.km).toFixed(1)},${y(p.ele).toFixed(1)}`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="elev">
  <path d="${l}L${W},${H - pb}L0,${H - pb}Z" fill="#f9b44e" fill-opacity=".35"/><path d="${l}" fill="none" stroke="#093556" stroke-width="2"/>
  <line x1="${W / 2}" x2="${W / 2}" y1="${pt}" y2="${H - pb}" stroke="#e31e24" stroke-dasharray="4 4"/>
  ${[0, 10, 20, 30, 40].map((k) => `<text x="${x(k)}" y="${H - 5}" font-size="12" fill="#625a51" text-anchor="${k ? "middle" : "start"}">${k} km</text>`).join("")}
</svg>`;
}

// ---------- page building ----------
const pages = []; // { id, title, toc, html, cls }
const page = (o) => pages.push(o);

async function main() {
  fs.rmSync(BUILD, { recursive: true, force: true });
  ["organiser.ts", "declarations.ts", "raipur/index.ts", "raipur/rules.ts", "raipur/past-results.ts"].forEach(transpile);
  const { raipur: e, raipurExtras } = require(path.join(JS, "raipur/index.js"));
  const { organiser } = require(path.join(JS, "organiser.js"));
  const B = SITE + e.basePath;
  const U = {
    home: B,
    info: B + "/race-info",
    map: B + "/course-map",
    races: B + "/races",
    day: B + "/race-day",
    pace: B + "/pace-calculator",
    gallery: B + "/gallery",
    comrades: B + "/comrades-qualifier",
    training: B + "/training",
    rules: B + "/rules",
    results: B + "/results",
    contact: B + "/contact",
    register: e.links.register,
    policies: SITE + "/policies",
    wa: organiser.whatsappUrl,
  };

  const footer = (n) => `<footer class="pf"><span>${esc(e.name)} ${e.edition} · Runner's Guide</span><span>${esc(short(B))}</span><b>${n}</b></footer>`;
  const head = (eyebrow, title, hi) =>
    `<header class="ph"><p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${hi ? `<p class="hi">${hi}</p>` : ""}</header>`;
  const more = (url, label) => `<p class="more">🔗 ${label}: ${link(url)}</p>`;
  const races = e.races;
  const marathon = races.find((r) => r.slug === "marathon");

  // Data from GPX + course-map config
  const trackA = readGpx("21KM Half Marathon.gpx");
  const trackB = readGpx("6KM Dream Run.gpx");
  const full = readGpx("42KM Marathon.gpx");
  const cfgSrc = fs.readFileSync(path.join(IMG_SRC, "course-map/data/config.js"), "utf8");
  const CONFIG = new Function("window", cfgSrc + "; return window.CONFIG;")({});
  const stations = CONFIG.stations;
  const eles = full.map((p) => p.ele);
  let climb = 0;
  for (let i = 1; i < eles.length; i++) climb += Math.max(0, eles[i] - eles[i - 1]);
  const elev = { lo: Math.min(...eles), hi: Math.max(...eles) };

  const Q = {};
  for (const [k, u] of Object.entries(U)) Q[k] = await qr(u);
  Q.bib = await qr(e.links.bibVenueMap);
  Q.venue = await qr(e.venue.mapsUrl);
  Q.hotels = await qr(e.links.hotelsMap);
  Q.parking = await qr(e.raceDay.parkingMap);
  const qrBox = (k, label, url) => `<figure class="qr"><div class="qr-code">${Q[k]}</div><figcaption><strong>${label}</strong><span>${esc(short(url))}</span></figcaption></figure>`;

  // ===== 1. Cover =====
  page({
    id: "cover",
    cls: "cover",
    html: `<img class="bleed" src="${await img("gallery/23.jpg", { w: 1800 })}">
    <div class="cover-shade"></div>
    <div class="cover-top"><img class="cover-logo" src="${await img("logo-tgcg-raipur.png", { w: 1000, png: true })}"></div>
    <div class="cover-body">
      <p class="cover-kicker">Official runner's guide · ${e.edition}</p>
      <h1>Run With<br>The Flow</h1>
      <p class="cover-theme">${esc(e.theme.title)} · ${esc(e.theme.titleHi)}</p>
      <div class="cover-facts">
        <div><span>Race day</span><strong>${esc(e.dateLabel)}</strong><em>${esc(e.dateLabelHi)}</em></div>
        <div><span>Venue</span><strong>${esc(e.venue.name)}, ${esc(e.city)}</strong><em>${esc(e.venue.nameHi)}, ${esc(e.cityHi)}</em></div>
        <div><span>Races</span><strong>42K · 21K · 10K · 6K</strong><em>World Athletics measured course</em></div>
      </div>
      <p class="cover-url">Everything in this guide is also on <strong>${esc(short(B))}</strong></p>
    </div>`,
  });

  // ===== 2. Contents (filled in after all pages exist) =====
  page({ id: "contents", toc: false, html: "" });

  // ===== 3. Welcome / at a glance =====
  page({
    id: "welcome",
    title: "Welcome & the event at a glance",
    html: `${head("Welcome · स्वागत है", "The Great Chhattisgarh Run", "छत्तीसगढ़ की सबसे बड़ी दौड़ में आपका स्वागत है")}
    <img class="band" src="${await img("gallery/25.jpg")}">
    <p class="lead">${esc(e.name)} brings thousands of runners to the wide, open roads of ${esc(e.city)} every December. This guide has everything from the website in one place, so you can read it offline: timings, the course, BIB collection, race-day tips, rules and FAQ.</p>
    <div class="stats">
      <div><b>4</b><span>race categories<br><i>दौड़ श्रेणियाँ</i></span></div>
      <div><b>${rupee(1450)}</b><span>entry from<br><i>पंजीकरण शुल्क से</i></span></div>
      <div><b>${rupee(50000)}</b><span>top marathon prize<br><i>सर्वोच्च इनाम</i></span></div>
      <div><b>2019</b><span>World Athletics measured since<br><i>से प्रमाणित कोर्स</i></span></div>
    </div>
    <div class="race-row">
      ${races
        .map(
          (r) => `<div class="race-card" style="--race:${r.color}"><span class="rc-dist">${esc(r.distance.replace(/\.\d+/, "").replace(" KM", "K"))}</span><strong>${esc(r.name)}</strong><span class="hi">${esc(r.nameHi)}</span><em>“${esc(r.motto)}”</em><dl><dt>Flag-off</dt><dd>${esc(r.start)}</dd><dt>Cut-off</dt><dd>${esc(r.cutoff)}</dd><dt>Min. age</dt><dd>${r.minAge}+</dd></dl></div>`,
        )
        .join("")}
    </div>
    <div class="callout"><strong>🌊 ${e.edition} cause: ${esc(e.cause)}.</strong> This year's theme, <em>${esc(e.theme.title)}</em>, celebrates the state's rivers. See page <span data-ref="theme"></span>.</div>
    ${more(U.home, "Event website")}`,
  });

  // ===== 4. Key dates & timings =====
  const bib = e.bibCollection;
  page({
    id: "timings",
    title: "Key dates & race timings",
    html: `${head("Key dates · समय", "Key dates &amp; race timings", "दौड़ का समय")}
    <ol class="key-dates">
      <li class="kd-warn"><span>Registration closes · अंतिम पंजीकरण</span><strong>${esc(e.registrationDeadline)}</strong><em>Premium late registration 17–19 Dec (non-named BIBs)</em></li>
      ${bib.slots.map((s) => `<li><span>BIB collection · बिब कलेक्शन</span><strong>${esc(s.day)}</strong><em>${esc(s.time)} · ${esc(bib.venue)}</em></li>`).join("")}
      <li class="kd-race"><span>Race day · रेस डे</span><strong>${esc(e.dateLabel)}</strong><em>First flag-off ${esc(races[0].start)}</em></li>
    </ol>
    <h2>When each race runs</h2>
    <table class="tt">
      <thead><tr><th>Race</th><th>Assemble</th><th>Warm-up</th><th>Flag-off</th><th>Cut-off</th><th>Course closes</th><th>Track</th></tr></thead>
      <tbody>${races
        .map(
          (r) => `<tr style="--race:${r.color}"><td><i class="dot"></i><strong>${esc(r.distance)}</strong><br><span class="muted">${esc(r.name)}</span></td><td>${esc(r.assemble)}</td><td>${esc(r.warmup)}</td><td><b class="big">${esc(r.start)}</b></td><td>${esc(r.cutoff)}</td><td>${esc(r.endBy)}</td><td>${esc(r.track)}</td></tr>`,
        )
        .join("")}</tbody>
    </table>
    <div class="callout red"><strong>We are very punctual.</strong> All runs start strictly on time, even with ONE PERSON on the start line and EVEN IF IT RAINS.<span class="hi">दौड़ एकदम समय पर चालू होगी, चाहे स्टार्ट लाइन पर एक ही व्यक्ति हो या बारिश हो रही हो।</span></div>
    <h2>Age eligibility <span class="hi-inline">· आयु सीमा (20 दिसम्बर 2026 को)</span></h2>
    <img class="poster-wide" src="${await img("age-eligibility.png", { w: 1400 })}">
    ${more(U.day, "Full race-morning timeline")}`,
  });

  // ===== 5. Races, fees & prizes =====
  page({
    id: "fees",
    title: "Registration fees & prize money",
    html: `${head("Races &amp; fees · शुल्क", "Registration fees &amp; prize money")}
    <div class="fees">${e.fees
      .map(
        (f) => `<div class="fee ${f.featured ? "featured" : ""}"><span class="badge">${esc(f.badge)}</span><h3>${esc(f.title)}</h3><p class="hi">${esc(f.titleHi)}</p><b class="price">${rupee(f.price)}</b><ul>${f.categories.map((c) => `<li>${esc(c)}</li>`).join("")}</ul><p class="muted">${esc(f.note)}</p></div>`,
      )
      .join("")}</div>
    <p class="small">Last date: <strong>${esc(e.registrationDeadline)}</strong>. Entry fees are non-refundable and non-transferable. Running for prize money? Register in the <strong>competitive</strong> category. ${link(U.register, "Register at " + short(U.register))}</p>
    <h2>Cash prize money <span class="hi-inline">· नकद पुरस्कार</span></h2>
    <p class="banner">Same prize for men and women in every category · पुरुष और महिला दोनों के लिए समान इनाम</p>
    <div class="prizes">${e.prizes.races
      .map(
        (pr) => `<table class="prize" style="--race:${pr.color}"><caption>${esc(pr.name)}</caption><thead><tr><th>Rank</th>${e.prizes.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${pr.ranks.map((row, i) => `<tr><td>${["🥇 1st", "🥈 2nd", "🥉 3rd"][i]}</td>${row.map((v) => `<td>${rupee(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`,
      )
      .join("")}</div>
    <div class="split-2">
      <img class="photo" src="${await img("gallery/26.jpg")}">
      <ul class="tight">
        <li>Only for the competitive 42 KM, 21 KM and 10 KM.</li>
        <li>One prize per runner; awarded for the higher category.</li>
        <li>Declared only if at least 10 runners finish in that category.</li>
        <li>Paid by cheque / online transfer after verification, less applicable taxes.</li>
      </ul>
    </div>
    ${more(U.races, "Races, fees & prizes")}`,
  });

  // ===== 6. Course =====
  const stList = stations.map((s, i) => ({ ...s, n: i + 1 }));
  page({
    id: "course",
    title: "The course & aid stations",
    html: `${head("Course map · रूट मैप", "The course &amp; aid stations")}
    <div class="course-grid">
      ${courseSvg(trackA, trackB, stations, CONFIG.event.startFinish)}
      <div>
        <div class="legend"><span><i class="ln a"></i>Track A · 42K / 21K / 10K</span><span><i class="ln b"></i>Track B · 6K Dream Run</span><span><i class="pin r"></i>Recharge station</span><span><i class="pin w"></i>Water station</span><span><i class="pin k">2</i>km on Track A</span></div>
        <ul class="course-notes">${races.map((r) => `<li style="--race:${r.color}"><i class="dot"></i><div>${esc(r.courseNote)}<span class="hi">${esc(r.courseNoteHi)}</span></div></li>`).join("")}</ul>
        <p class="small muted">Simplified map drawn from the official GPX files. Direction arrows are placed at every turn on race day.</p>
      </div>
    </div>
    <table class="stations"><thead><tr><th>#</th><th>Station</th><th>Races</th><th>What you'll find</th></tr></thead><tbody>
    ${stList.map((s) => `<tr><td><i class="pin ${s.type === "water" ? "w" : "r"}">${s.n}</i></td><td><strong>${esc(s.name)}</strong></td><td>${esc((s.races || ["all"]).map((x) => (x === "all" ? "All races" : x.toUpperCase())).join(", "))}</td><td>${esc(s.items.join(" · "))}</td></tr>`).join("")}
    <tr><td><i class="pin k">🏁</i></td><td><strong>Start / Finish</strong></td><td>All races</td><td>Medical &amp; doctor, physio, toilets, parking (car, bike &amp; bus), breakfast</td></tr>
    </tbody></table>
    <div class="qr-row">${qrBox("map", "Interactive course map", U.map)}${qrBox("parking", "Parking location", e.raceDay.parkingMap)}${qrBox("venue", "Start / finish · CBD Square", e.venue.mapsUrl)}</div>`,
  });

  // ===== 7. Comrades =====
  const startMin = 240;
  const clock = (m) => {
    const t = Math.round(m) % 1440, h = Math.floor(t / 60);
    return `${((h + 11) % 12) + 1}:${String(t % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  const hms = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, "0")}`;
  const pace = (m) => {
    const s = Math.round((m / 42.195) * 60);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  const targets = [
    ["Qualify", 299, "Under 5:00, the Comrades qualifying standard"],
    ["Better seeding", 270, "Sub-4:30"],
    ["Strong seeding", 240, "Sub-4:00"],
    ["Front pens", 210, "Sub-3:30"],
  ];
  page({
    id: "comrades",
    title: "Comrades Marathon qualifier",
    html: `${head("Comrades qualifier · World Athletics measured", "Chasing Comrades? This is it.")}
    <p class="lead">${esc(e.highlight.title)}: a flat, fast, accurately measured 42.195 km in Nava Raipur. Run your qualifier, and your best seeding time, at TGCG.run.</p>
    <dl class="specs">
      <div><dt>Distance</dt><dd>42.195 km</dd><span>World Athletics measured since 2019</span></div>
      <div><dt>Format</dt><dd>2 × 21.1 km</dd><span>Out-and-back lap, run twice</span></div>
      <div><dt>Elevation</dt><dd>${elev.lo}–${elev.hi} m</dd><span>Only ${elev.hi - elev.lo} m between lowest and highest point</span></div>
      <div><dt>Flag-off</dt><dd>${esc(marathon.start)}</dd><span>Cool pre-dawn December start</span></div>
      <div><dt>Aid</dt><dd>Every ≤3 km</dd><span>Plus full facilities at halfway</span></div>
      <div><dt>Cut-off</dt><dd>${esc(marathon.cutoff)}</dd><span>Course closes ${esc(marathon.endBy)}</span></div>
    </dl>
    <figure class="elev-fig"><figcaption>42K elevation profile · halfway marked in red (vertical scale exaggerated)</figcaption>${elevSvg(full)}</figure>
    <h2>What your qualifier looks like</h2>
    <table class="tt pace"><thead><tr><th>Target</th><th>Pace / km</th><th>Halfway (21.1 km)</th><th>Finish clock</th></tr></thead><tbody>
    ${targets.map(([l, m, n], i) => `<tr class="${i ? "" : "hl"}"><td><strong>${l}</strong><br><span class="muted">${n}</span></td><td><b>${pace(m)}</b></td><td>${hms(m / 2)} <span class="muted">at ${clock(startMin + m / 2)}</span></td><td><b>${clock(startMin + m)}</b></td></tr>`).join("")}
    </tbody></table>
    <div class="split-2 mt">
      <div class="callout gold"><strong>Technically free.</strong> Registered for Comrades 2027? Register here, show your Comrades registration proof, and we refund your full fee.<br><span class="small muted">Qualifying rules, windows and seeding are set by the Comrades Marathon Association; please confirm them on the official Comrades website.</span></div>
      <img class="photo" src="${await img("gallery/27.jpg")}">
    </div>
    ${more(U.comrades, "Comrades qualifier page")}`,
  });

  // ===== 8. BIB collection =====
  const bibRules = e.rules.sections.find((s) => s.id === "bib-collection").items;
  page({
    id: "bib",
    title: "BIB & race kit collection",
    html: `${head("BIB collection · बिब कलेक्शन", "Collect your BIB &amp; race kit", "बिब चेस्ट नंबर यहाँ से लें")}
    <div class="split-2 bib-top">
      <img class="photo" src="${await img("bib-venue-townhall.jpg", { w: 600 })}">
      <div>
        <h2 class="mt0">${esc(bib.venue)}, Raipur</h2>
        <p>${esc(bib.address)}</p>
        <ul class="slots">${bib.slots.map((s) => `<li><strong>${esc(s.day)}</strong><span>${esc(s.time)}</span></li>`).join("")}</ul>
        <p><strong>Parking:</strong> ${esc(bib.parking)}</p>
      </div>
    </div>
    <div class="callout red"><strong>This is your only chance to collect your BIB.</strong> BIBs are not posted and are not given out on race day.<span class="hi">बिब केवल इन्हीं तारीखों पर मिलेगा। रेस के दिन बिब नहीं मिलेगा।</span></div>
    <div class="callout">${esc(bib.note)}<span class="hi">${esc(bib.noteHi)}</span></div>
    <h2>Rules for collection</h2>
    <ul class="check">${bibRules.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <h2>What to bring</h2>
    <ul class="check"><li>Your confirmation WhatsApp / email / SMS showing your BIB number.</li><li>A photo ID (Aadhaar, PAN or passport). Collecting for someone else? Carry a soft copy of their confirmation and their photo ID.</li></ul>
    <div class="split-2 mt">
      <img class="photo" src="${await img("gallery/19.jpg")}" style="height:44mm;object-position:50% 25%">
      <div class="qr-row single">${qrBox("bib", "Town Hall on Google Maps", e.links.bibVenueMap)}</div>
    </div>
    ${more(U.info + "#bib", "BIB collection details")}`,
  });

  // ===== 9. Race day =====
  const checklist = [
    ["Pin your BIB on the front of your T-shirt, fully visible", "BIB को टी-शर्ट के सामने साफ़ दिखने वाली जगह पर लगाएँ"],
    ["Don't fold or bend the timing chip on the BIB", "BIB पर लगी टाइमिंग चिप को मोड़ें नहीं"],
    ["Write your emergency contact on the back of the BIB", "BIB के पीछे आपातकालीन संपर्क नंबर लिखें"],
    ["Reach the venue before your assembly time", "असेंबली समय से पहले स्थल पर पहुँचें"],
    ["Light breakfast 1.5–2 hours before your start", "शुरू होने से 1.5–2 घंटे पहले हल्का नाश्ता करें"],
    ["Wear shoes and clothes you've already trained in", "वही जूते और कपड़े पहनें जिनमें आपने अभ्यास किया है"],
    ["Drink water at the aid stations, even if you aren't thirsty", "प्यास न लगे तब भी पानी स्टेशन पर पानी पिएँ"],
    ["Feeling unwell? Stop and tell the nearest volunteer or medic", "तबीयत ठीक न लगे तो रुकें और नज़दीकी वॉलंटियर/मेडिकल टीम को बताएँ"],
  ];
  page({
    id: "raceday",
    title: "Race-day guide",
    html: `${head("Race day · रेस डे", "Your race morning", "रेस के दिन की पूरी जानकारी")}
    <img class="band short" src="${await img("card.jpg", { w: 1800 })}">
    <div class="timeline-grid">${races
      .map(
        (r) => `<div class="tl" style="--race:${r.color}"><header><span>${esc(r.distance)}</span><strong>${esc(r.name)}</strong></header><ol><li><time>${esc(r.assemble)}</time>Assemble</li><li><time>${esc(r.warmup)}</time>Warm-up Zumba</li><li class="go"><time>${esc(r.start)}</time>Flag off 🏁</li><li><time>${esc(r.endBy)}</time>Course closes</li></ol></div>`,
      )
      .join("")}</div>
    <h2>Pay attention to the following <span class="hi-inline">· ध्यान दें</span></h2>
    <ul class="notes">
      <li>All 4 category runs start from <strong>${esc(e.venue.name)}, Naya Raipur</strong>. Parking for cars, bikes and buses is next to the start / finish.<span class="hi">सभी 4 श्रेणियों की दौड़ ${esc(e.venue.nameHi)} से शुरू होंगी</span></li>
      ${e.raceDay.points.filter((p) => !p.strong).map((p) => `<li>${esc(p.en)}<span class="hi">${esc(p.hi)}</span></li>`).join("")}
    </ul>
    <h2>Race-morning checklist</h2>
    <ul class="checklist">${checklist.map(([en, hi]) => `<li><i>☐</i><div>${esc(en)}<span class="hi">${esc(hi)}</span></div></li>`).join("")}</ul>
    ${more(U.day, "Race-day guide (with live weather)")}`,
  });

  // ===== 10. Facilities =====
  const icons = ["🏅", "🔢", "👕", "🎒", "🍶", "🧻", "📎", "📜", "🛣️", "💃", "🍳", "💆"];
  page({
    id: "facilities",
    title: "What you get: kit & facilities",
    html: `${head("Facilities · सुविधाएँ", "What every runner gets", "सभी श्रेणी में प्रतिभागी को मिलने वाली सुविधा")}
    <div class="photo-trio"><img src="${await img("gallery/18.jpg")}"><img src="${await img("gallery/12.jpg")}"><img src="${await img("gallery/11.jpg")}"></div>
    <ul class="facilities">${e.facilities.map((f, i) => `<li><span class="ico">${icons[i] || "✓"}</span><div><strong>${esc(f.en)}</strong><span class="hi">${esc(f.hi)}</span></div></li>`).join("")}</ul>
    <div class="split-2 mt">
      <div class="callout"><strong>Training is free.</strong> ${esc(e.training.intro)} Message the LetsRun team on WhatsApp (${esc(organiser.whatsappNumber)}) to get the schedule.<span class="hi">ट्रेनिंग शेड्यूल के लिए हमें WhatsApp करें।</span><br>${link(U.training)}</div>
      <div class="callout gold"><strong>Plan your pace.</strong> The online pace calculator gives you split times for every km of your race.<br>${link(U.pace)}</div>
    </div>`,
  });

  // ===== 11–12. Rules =====
  const sec = (id) => e.rules.sections.find((s) => s.id === id);
  const rulesBlock = (s, items = s.items) => `<section class="rules"><h3>${esc(s.title)} <span class="hi-inline">· ${esc(s.titleHi)}</span></h3><ol>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></section>`;
  const gen = sec("general");
  const half = Math.ceil(gen.items.length / 2) + 7;
  page({
    id: "rules",
    title: "Rules & regulations",
    html: `${head("Rules · नियम", "Rules &amp; regulations", "पंजीकरण से पहले नियम ज़रूर पढ़ें")}
    <div class="cols">${rulesBlock(gen, gen.items.slice(0, half))}</div>`,
  });
  page({
    id: "rules2",
    toc: false,
    html: `${head("Rules · continued", "Rules &amp; regulations (continued)")}
    <div class="cols"><section class="rules"><ol start="${half + 1}">${gen.items.slice(half).map((x) => `<li>${esc(x)}</li>`).join("")}</ol></section>
    ${rulesBlock(sec("medical"))}${rulesBlock(sec("refunds-transfers"))}${rulesBlock(sec("protests"))}</div>`,
  });
  page({
    id: "prize-rules",
    title: "Prize distribution, declarations",
    html: `${head("Rules · पुरस्कार वितरण", "Prize distribution &amp; declarations")}
    <div class="cols">${rulesBlock(sec("prize-distribution"))}${rulesBlock(sec("declarations"))}</div>
    <img class="band thin" src="${await img("gallery/14.jpg")}">
    ${more(U.rules, "Full rules & FAQ")}${more(U.policies, "Terms & policies")}`,
  });

  // ===== FAQ =====
  const faqGroup = (g) => `<section class="faq"><h3>${esc(g.title)} <span class="hi-inline">· ${esc(g.titleHi)}</span></h3>${g.items
    .map((it) => `<div class="qa"><p class="q">${esc(it.q)}</p>${Array.isArray(it.a) ? `<ul>${it.a.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : `<p>${esc(it.a)}</p>`}</div>`)
    .join("")}</section>`;
  const [f1, f2, f3, f4] = e.rules.faq;
  page({ id: "faq", title: "Frequently asked questions", html: `${head("FAQ · सवाल-जवाब", "Frequently asked questions")}<img class="band" src="${await img("gallery/22.jpg")}"><div class="cols">${faqGroup(f1)}</div>` });
  page({
    id: "faq2",
    toc: false,
    html: `${head("FAQ · continued", "Frequently asked questions (continued)")}<div class="cols">${faqGroup(f2)}${faqGroup(f3)}${faqGroup(f4)}</div>
    ${more(U.rules + "#faq", "FAQ online")}`,
  });

  // ===== Theme =====
  const themeImgs = [];
  for (const t of e.theme.images) themeImgs.push(await img(t.replace("/events/raipur/", ""), { w: 900 }));
  page({
    id: "theme",
    title: `${e.edition} theme: ${e.theme.title}`,
    html: `${head(`${e.edition} theme · ${esc(e.theme.tagline)}`, esc(e.theme.title), esc(e.theme.titleHi))}
    <p class="lead small-lead">${esc(e.theme.intro)}</p>
    <div class="theme-grid">${themeImgs.map((s) => `<img src="${s}">`).join("")}</div>
    ${more(U.gallery + "#theme", "Theme slides")}`,
  });

  // ===== Venue & stay =====
  page({
    id: "stay",
    title: "Venue, travel & hotels",
    html: `${head("Venue &amp; stay · स्थान", "Getting there &amp; where to stay")}
    <img class="band" src="${await img("gallery/28.jpg")}">
    <div class="split-2">
      <div><h2 class="mt0">${esc(e.venue.name)}</h2><p class="lead">${esc(e.venue.detail)}</p><p>Start and finish for every race. Car, bike and bus parking is next to the start / finish. Every participant makes their own travel, stay and food arrangements.</p></div>
      <div class="qr-row">${qrBox("venue", "Directions", e.venue.mapsUrl)}${qrBox("parking", "Parking", e.raceDay.parkingMap)}</div>
    </div>
    <h2>Hotels near the venue</h2>
    <p>Ask for the <strong>LetsRun marathon registration offer</strong> when you call. Taxes are extra.</p>
    <div class="hotels">${e.hotels.map((h) => `<div><strong>${esc(h.name)}</strong><a href="tel:+91${h.phone}">📞 ${h.phone.replace(/(\d{5})(\d{5})/, "$1 $2")}</a></div>`).join("")}</div>
    <div class="split-2 mt"><p class="small">More hotels on Google Maps (please enquire directly): ${link(e.links.hotelsMap)}</p><div class="qr-row single">${qrBox("hotels", "More hotels", e.links.hotelsMap)}</div></div>`,
  });

  // ===== Results & past champions =====
  const latest = e.pastResults[0];
  const champs = latest.races.filter((r) => r.competitive);
  page({
    id: "results",
    title: "Results, certificates & past champions",
    html: `${head("Results · परिणाम", "Results &amp; certificates")}
    <div class="split-2">
      <ul class="check">
        <li>We follow <strong>chip time</strong>. Pass over every timing mat on the road.</li>
        <li>Every finisher gets a <strong>medal</strong> and an <strong>e-certificate</strong> to download and print.</li>
        <li>Race-day results are provisional. Final results are declared on or before <strong>4 January 2027</strong>.</li>
        <li>Official photographer: <strong>Wedding Gatha</strong>. Your photos will be available to buy and download on the event website 1 week after race day.</li>
      </ul>
      <img class="photo" src="${await img("gallery/10.jpg")}">
    </div>
    <h2>${latest.year} champions <span class="hi-inline">· competitive category, chip time</span></h2>
    <table class="tt champs"><thead><tr><th>Race</th><th>Men</th><th>Women</th></tr></thead><tbody>
    ${champs
      .map((r) => {
        const cell = (g) => {
          const p = r.main.find((m) => m.name === g);
          return p ? p.top.map((t, i) => `<div>${["🥇", "🥈", "🥉"][i]} ${esc(t.name)} <span class="muted">${esc(t.time)}</span></div>`).join("") : "–";
        };
        return `<tr><td><strong>${esc(r.label)}</strong></td><td>${cell("Men")}</td><td>${cell("Women")}</td></tr>`;
      })
      .join("")}
    </tbody></table>
    <p class="small muted">Results for every edition since 2016, with links to the official timing pages, are on the website. Edition films are on YouTube: ${link("https://www.youtube.com/@letsrunteam1317")}</p>
    <img class="band thin" src="${await img("gallery/20.jpg")}" style="object-position:50% 30%">
    ${more(U.results, "Results & certificates")}`,
  });

  // ===== Gallery =====
  const gal = [];
  for (const g of ["09", "20", "21", "15", "13", "24", "27", "29", "30"]) gal.push(await img(`gallery/${g}.jpg`, { w: 1000 }));
  page({
    id: "gallery",
    title: "Moments from past editions",
    html: `${head("Gallery · गैलरी", "Moments from past editions")}
    <div class="gallery">${gal.map((s, i) => `<img class="g${i}" src="${s}">`).join("")}</div>
    ${more(U.gallery, "More photos and edition films")}`,
  });

  // ===== Contact & links =====
  page({
    id: "contact",
    title: "Contact & important links",
    html: `${head("Contact · संपर्क", "Contact &amp; important links")}
    <div class="contact">
      <div><span>WhatsApp</span><strong>${esc(organiser.whatsappNumber)}</strong>${link(U.wa.replace(/&text=$/, ""), "Chat on WhatsApp")}</div>
      <div><span>Email</span><strong>${esc(organiser.email)}</strong>${link("mailto:" + organiser.email, "Send an email")}</div>
      <div><span>Instagram</span><strong>@tgcg.run</strong>${link("https://www.instagram.com/tgcg.run/")}</div>
    </div>
    <p class="small muted">Organised by the ${esc(organiser.name)}, ${esc(organiser.address)} (${esc(organiser.legalName)}, CIN ${esc(organiser.cin)}).</p>
    <h2>Scan to open on your phone</h2>
    <div class="qr-grid">
      ${qrBox("register", "Register", U.register)}
      ${qrBox("info", "Race information", U.info)}
      ${qrBox("map", "Course map", U.map)}
      ${qrBox("day", "Race-day guide", U.day)}
      ${qrBox("pace", "Pace calculator", U.pace)}
      ${qrBox("rules", "Rules &amp; FAQ", U.rules)}
      ${qrBox("results", "Results &amp; certificates", U.results)}
      ${qrBox("comrades", "Comrades qualifier", U.comrades)}
    </div>
    <h2>Our partners</h2>
    <img class="sponsors" src="${await img("sponsors/sponsors-2026.png", { w: 1300, png: true })}">`,
  });

  // ===== Back cover =====
  page({
    id: "back",
    cls: "cover back",
    html: `<img class="bleed" src="${await img("gallery/16.jpg", { w: 1800 })}"><div class="cover-shade"></div>
    <div class="back-body">
      <img class="cover-logo" src="${await img("logo-tgcg-raipur.png", { w: 1000, png: true })}">
      <h1>See you at the start line.</h1>
      <p class="hi">${esc(e.dateLabelHi)} · ${esc(e.venue.nameHi)}, ${esc(e.cityHi)}</p>
      <p>${esc(e.dateLabel)} · ${esc(e.venue.name)}, ${esc(e.city)}</p>
      <div class="back-qr">${Q.home}<span>${esc(short(B))}</span></div>
    </div>`,
  });

  // ----- page numbers + contents -----
  const num = {};
  pages.forEach((p, i) => (num[p.id] = i + 1));
  const tocItems = pages.filter((p) => p.title);
  const tocPhotos = [await img("gallery/17.jpg", { w: 900 }), await img("gallery/21.jpg", { w: 900 })];
  pages.find((p) => p.id === "contents").html = `${head("Inside this guide", "Contents", "विषय सूची")}
    <div class="toc-wrap">
      <ol class="toc">${tocItems.map((p) => `<li><a href="#${p.id}"><span>${esc(p.title)}</span><i></i><b>${num[p.id]}</b></a></li>`).join("")}</ol>
      <aside><img src="${tocPhotos[0]}"><img src="${tocPhotos[1]}"></aside>
    </div>
    <div class="callout"><strong>Reading offline?</strong> Everything here is also on the website. Blue underlined text is a link you can tap when you're online, and each section ends with a link to the matching page. The QR codes on page ${num.contact} open the key pages on your phone.<span class="hi">यह पूरी जानकारी वेबसाइट ${esc(short(B))} पर भी उपलब्ध है।</span></div>
    <p class="small muted">Information as on ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}. If anything changes, the website has the latest details.</p>`;

  const body = pages
    .map((p, i) => {
      const html = p.html.replace(/<span data-ref="(\w+)"><\/span>/g, (_, id) => `<a href="#${id}">${num[id]}</a>`);
      return `<section class="page ${p.cls || ""}" id="${p.id}"><div class="pc">${html}</div>${p.cls?.includes("cover") ? "" : footer(i + 1)}</section>`;
    })
    .join("\n");

  const fontUrl = "file:///" + path.join(ROOT, "src/site/lib/fonts/ArchivoBlack-Regular.ttf").replace(/\\/g, "/");
  const css = fs.readFileSync(path.join(__dirname, "guide.css"), "utf8").replace("__DISPLAY_FONT__", fontUrl);
  const checkJs = `<script>
    addEventListener("load", () => {
      const bad = [...document.querySelectorAll(".page")].filter((p) => { const c = p.querySelector(".pc"); return c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1; });
      document.body.setAttribute("data-overflow", bad.map((p) => p.id + ":" + (p.querySelector(".pc").scrollHeight - p.querySelector(".pc").clientHeight)).join(",") || "none");
    });
  </script>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(e.name)} ${e.edition} · Runner's Guide</title><style>${css}</style></head><body>${body}${checkJs}</body></html>`;
  const htmlPath = path.join(BUILD, "guide.html");
  fs.writeFileSync(htmlPath, html);

  // ----- render -----
  const browser = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((b) => fs.existsSync(b));
  if (!browser) throw new Error("Chrome or Edge not found");
  const fileUrl = "file:///" + htmlPath.replace(/\\/g, "/");
  const common = ["--headless=new", "--disable-gpu", "--allow-file-access-from-files", "--virtual-time-budget=8000"];
  const dom = execFileSync(browser, [...common, "--dump-dom", fileUrl], { encoding: "utf8", maxBuffer: 64 << 20 });
  const over = (dom.match(/data-overflow="([^"]*)"/) || [])[1];
  if (over && over !== "none") {
    console.error("Content overflows on page(s): " + over + " (id:extra px)");
    if (!process.argv.includes("--force")) process.exit(1);
  }
  const pdf = path.join(OUT, `TGCG-Raipur-${e.edition}-Guide.pdf`);
  execFileSync(browser, [...common, "--no-pdf-header-footer", "--generate-pdf-document-outline", `--print-to-pdf=${pdf}`, fileUrl], { stdio: "ignore" });
  console.log(`${pages.length} pages → ${pdf} (${Math.round(fs.statSync(pdf).size / 1024)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
