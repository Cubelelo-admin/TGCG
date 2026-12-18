// Builds the offline "Race ready" guide for TGCG Raipur 2026: docs/forms/race-ready-raipur-2026.html, then the A4 PDF.
// Reads the same content as /raipur/race-ready (src/site/content), so update the content files, not this script.
// Photos are the event's own (public/events/raipur/gallery), shrunk with sharp so the PDF stays small for WhatsApp.
//
// Run from the repo root: node docs/forms/build-race-ready-pdf.mjs

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createJiti } from "jiti";
import QRCode from "qrcode";
import sharp from "sharp";

// Light race colours (42K yellow, 21K sky blue) take dark text, as on the site
const isLight = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 130; };

const ROOT = process.cwd();
const OUT_HTML = path.join(ROOT, "docs/forms/race-ready-raipur-2026.html");
const OUT_PDF = path.join(ROOT, "docs/forms/race-ready-raipur-2026.pdf");
const SITE_PDF = path.join(ROOT, "public/events/raipur/race-ready-raipur-2026.pdf"); // served for the Race ready page's download button
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const SITE = "https://tgcg.run";

const jiti = createJiti(path.join(ROOT, "x.js"), { alias: { "@": path.join(ROOT, "src") } });
const { raipur: e } = await jiti.import("./src/site/content/raipur/index.ts");
const { raceReady } = await jiti.import("./src/site/content/raipur/race-ready.ts");
const { organiser } = await jiti.import("./src/site/content/organiser.ts");
const { leaveHomeChecklist } = await jiti.import("./src/site/content/checklist.ts");

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pub = (p) => path.join(ROOT, "public", p.replace(/^\//, ""));
async function photo(p, width = 1400, height) {
  const buf = await sharp(pub(p))
    .resize({ width, height, fit: "cover", position: "attention", withoutEnlargement: true })
    .jpeg({ quality: 74, mozjpeg: true })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}
const png = (p) => `data:image/png;base64,${fs.readFileSync(pub(p)).toString("base64")}`;
const qr = (url) => QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#14213d", light: "#ffffff" } });
async function qrBox(url, label, sub) {
  return `<div class="qr">${await qr(url)}<strong>${label}</strong>${sub ? `<span>${esc(sub)}</span>` : ""}</div>`;
}
const hi = (s) => (s ? `<span class="hi">${esc(s)}</span>` : "");
const RACE_KM = { "42K": 42.195, "21K": 21.0975, "10K": 10 };
const RACE_LABEL = { "42K": "Full marathon · 42 KM", "21K": "Half marathon · 21 KM", "10K": "10 KM" };
function pace(p) {
  const [h, m] = p.time.split(":").map(Number);
  const sec = Math.round(((h * 60 + m) * 60) / RACE_KM[p.race]);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} /km`;
}

// ---------- images ----------
const img = {
  cover: await photo("/events/raipur/card.jpg", 1600, 2260),
  bibVenue: await photo(e.bibCollection.image.src, 600),

  runner: await photo("/events/raipur/gallery/10.jpg", 900, 300),
  runners2: await photo("/events/raipur/gallery/27.jpg", 900, 300),
  crowd: await photo("/events/raipur/gallery/28.jpg", 1400, 560),
  pacerNight: await photo("/events/raipur/gallery/29.jpg", 900, 600),
  massage: await photo("/events/raipur/gallery/11.jpg", 700, 360),
  face: await photo("/events/raipur/gallery/12.jpg", 700, 360),
  kid: await photo("/events/raipur/gallery/13.jpg", 700, 360),
  family: await photo("/events/raipur/gallery/30.jpg", 700, 360),
  medals: await photo("/events/raipur/gallery/18.jpg", 900, 600),
  team: await photo("/events/raipur/gallery/23.jpg", 1400, 700),
  logo: png(e.logo.src),
  lr: png("/lr-logo.png"),
};
// Programme picture cards (Kola Bari, HallaWood…) and sponsor logos, keyed by their /public path
const progImg = {};
for (const p of e.raceDay.programme ?? []) {
  if (p.thumb) progImg[p.thumb] = await photo(p.thumb, 360, 182);
  if (p.supportedByLogo) progImg[p.supportedByLogo] = `data:image/png;base64,${(await sharp(pub(p.supportedByLogo)).png().toBuffer()).toString("base64")}`;
}
// Last page: the tall "Thank you for the support" partners poster (sharper JPEG than the photos: it is mostly logos)
const thanksImg = e.images.sponsorsPortrait
  ? `data:image/jpeg;base64,${(await sharp(pub(e.images.sponsorsPortrait)).flatten({ background: "#fff" }).jpeg({ quality: 90 }).toBuffer()).toString("base64")}`
  : null;
const pacerImgs = await Promise.all(raceReady.pacers.map((p) => photo(p.thumb, 300, 375)));
const ambImgs = await Promise.all(raceReady.ambassadors.map((a) => photo(a.thumb, 300, 375)));

// ---------- data ----------
const bib = e.bibCollection;
const toMin = (t) => {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(t.trim());
  return m ? ((+m[1] % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0)) * 60 + +m[2] : Infinity;
};
const morning = [
  ...e.races.flatMap((r) => [
    r.assemble && { time: r.assemble, race: r, text: "assemble at the start area" },
    r.warmup && { time: r.warmup, race: r, text: "warm-up Zumba" },
    r.start && { time: r.start, race: r, text: "flag off 🏁", go: true },
    r.endBy && { time: r.endBy, race: r, text: `course closes${r.cutoff ? ` (cut-off ${r.cutoff})` : ""}` },
  ]).filter(Boolean),
  ...(e.raceDay.programme ?? []).map((p) => ({ time: p.time, prog: p })),
].sort((a, b) => toMin(a.time) - toMin(b.time));
const raceStyle = (r) => `--race:${r.color};--race-ink:${isLight(r.color) ? "#1d1a16" : "#fff"};--race-text:${isLight(r.color) ? "color-mix(in srgb, " + r.color + " 55%, black)" : r.color}`;
const morningRow = (it) => {
  if (it.race)
    return `<li class="${it.go ? "go" : ""}" style="${raceStyle(it.race)}"><time>${esc(it.time)}</time><span><b class="pill">${esc(it.race.distance)}</b> ${esc(it.race.name)}: ${esc(it.text)}</span></li>`;
  const p = it.prog;
  const end = p.end ? `<small>${/^\d/.test(p.end) ? "– " : ""}${esc(p.end)}</small>` : "";
  if (p.thumb)
    return `<li class="prog show"><time>${esc(p.time)}${end}</time><div class="showcard"><img src="${progImg[p.thumb]}" alt=""><div>
      ${p.kicker ? `<em>${esc(p.kicker)}</em>` : ""}<strong>${esc(p.titleHi ? `${p.titleHi} (${p.title})` : p.title)}</strong>
      ${p.tagline ? `<span>${esc(p.tagline)}</span>` : ""}${p.by ? `<span>by ${esc(p.by)}</span>` : ""}${p.place ? `<span>📍 ${esc(p.place)}</span>` : ""}
      ${p.supportedBy ? `<span class="sup">Supported by <b>${esc(p.supportedBy)}</b>${p.supportedByLogo ? `<img src="${progImg[p.supportedByLogo]}" alt="">` : ""}</span>` : ""}
    </div></div></li>`;
  return `<li class="prog"><time>${esc(p.time)}${end}</time><span>${p.icon ? `<b class="ico">${p.icon}</b>` : ""}<strong>${esc(p.title)}</strong>${p.titleHi ? ` · ${esc(p.titleHi)}` : ""}${p.by ? ` by ${esc(p.by)}` : ""}${p.place ? ` <span class="muted">· 📍 ${esc(p.place)}</span>` : ""}</span></li>`;
};
const when = raceReady.stepWhen;
const order = ["42K", "21K", "10K"];
const pacers = raceReady.pacers
  .map((p, i) => ({ ...p, img: pacerImgs[i] }))
  .sort((a, b) => order.indexOf(a.race) - order.indexOf(b.race) || a.time.localeCompare(b.time));
const wa = `${e.contact.whatsappUrl}${encodeURIComponent(`Hi, I've registered for ${e.shortName} ${e.edition} and have a question.`)}`;
const baggage = e.raceDay.baggageCounter;
const steps = [
  ["BIB collection", "बिब कलेक्शन", when.bib],
  ["Prep for the run", "तैयारी", when.prep],
  ["Race morning", "रेस की सुबह", when.race],
  ["TGCG Social Street", "रेस के बाद", when.carnival],
];

const stepHead = (n, eyebrowHi, title, sub) => `
  <header class="step-head">
    <span class="step-n">${n}</span>
    <div>
      <p class="eyebrow">Step ${n} · ${esc(steps[n - 1][2])} · ${esc(eyebrowHi)}</p>
      <h2>${esc(title)}</h2>
      ${sub ? `<p class="lead">${sub}</p>` : ""}
    </div>
  </header>`;

// ---------- HTML ----------
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Race Ready Guide · ${esc(e.shortName)} ${e.edition}</title>
<style>
  @page { size: A4; margin: 12mm 13mm 13mm; }
  @page cover { margin: 0; }
  :root { --ink: #14213d; --red: #e23b3b; --sand: #f6efe6; --line: #e2d9cc; --muted: #5b6475; --accent: #f2a93b; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Segoe UI", "Nirmala UI", Arial, sans-serif; color: #1d2333; font-size: 9.6pt; line-height: 1.42; }
  .hi { font-family: "Nirmala UI", "Mangal", sans-serif; color: var(--muted); font-size: 0.9em; display: block; }
  h2 { font-size: 21pt; line-height: 1.1; margin: 0; color: var(--ink); letter-spacing: -0.01em; }
  h3 { font-size: 11.5pt; margin: 0 0 1.5mm; color: var(--ink); }
  p { margin: 0 0 2mm; }
  .eyebrow { margin: 0 0 1mm; font-size: 8pt; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--red); }
  .lead { color: var(--muted); font-size: 10pt; margin-top: 1.5mm; }
  ul.plain { list-style: none; padding: 0; margin: 0; }
  ul.plain li { padding: 1mm 0; border-bottom: 1px dashed var(--line); }
  ul.plain li:last-child { border-bottom: 0; }
  .muted { color: var(--muted); }

  /* ----- cover ----- */
  .cover { page: cover; position: relative; width: 210mm; height: 297mm; overflow: hidden; color: #fff; break-after: page; }
  .cover > img.bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .cover .shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(10,20,45,.55) 0%, rgba(10,20,45,.15) 30%, rgba(10,20,45,.55) 55%, rgba(10,20,45,.95) 100%); }
  .cover .top { position: absolute; top: 14mm; left: 14mm; right: 14mm; display: flex; justify-content: space-between; align-items: center; }
  .cover .top .logo { height: 17mm; background: #fff; padding: 2.5mm 4mm; border-radius: 3mm; }
  .cover .top .lr { height: 15mm; background: #fff; padding: 2mm 3mm; border-radius: 3mm; }
  .cover .body { position: absolute; left: 14mm; right: 14mm; bottom: 14mm; }
  .cover .kicker { font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: var(--accent); font-size: 10pt; margin: 0 0 2mm; }
  .cover h1 { font-size: 44pt; line-height: 1; margin: 0 0 3mm; letter-spacing: -0.02em; }
  .cover .sub { font-size: 12pt; opacity: .92; margin: 0 0 7mm; }
  .cover .sub .hi { color: #fff; opacity: .85; }
  .journey { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin-bottom: 7mm; }
  .journey div { background: rgba(255,255,255,.14); border: 1px solid rgba(255,255,255,.35); border-radius: 3mm; padding: 3mm; }
  .journey b { display: inline-grid; place-items: center; width: 7mm; height: 7mm; border-radius: 50%; background: var(--red); font-size: 10pt; margin-bottom: 1.5mm; }
  .journey strong { display: block; font-size: 10pt; }
  .journey span { font-size: 8.5pt; opacity: .85; }
  .cover .foot { display: flex; align-items: center; gap: 5mm; background: rgba(255,255,255,.95); color: var(--ink); border-radius: 3mm; padding: 3.5mm 4.5mm; }
  .cover .foot svg { width: 22mm; height: 22mm; flex: none; }
  .cover .foot p { margin: 0; font-size: 9.5pt; }

  /* ----- steps ----- */
  section.step { break-before: page; }
  section.step.cont { break-before: auto; margin-top: 7mm; }
  .step-head { display: flex; gap: 4mm; align-items: flex-start; margin-bottom: 3mm; }
  .step-n { flex: none; width: 13mm; height: 13mm; border-radius: 50%; background: var(--red); color: #fff; display: grid; place-items: center; font-size: 17pt; font-weight: 800; margin-top: 1mm; }
  .banner { width: 100%; height: 24mm; object-fit: cover; border-radius: 3mm; display: block; margin-bottom: 4.5mm; }
  .banner.short { height: 30mm; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }
  .card { background: #fff; border: 1px solid var(--line); border-radius: 3mm; padding: 3.5mm 4mm; break-inside: avoid; }
  .card.sand { background: var(--sand); border-color: transparent; }
  .card.top { border-top: 3px solid var(--accent); }
  .mt { margin-top: 4mm; }
  ol.num { list-style: none; counter-reset: n; padding: 0; margin: 0; }
  ol.num li { counter-increment: n; position: relative; padding: 1.3mm 0 1.3mm 8mm; border-bottom: 1px solid var(--line); }
  ol.num li:last-child { border-bottom: 0; }
  ol.num li::before { content: counter(n); position: absolute; left: 0; top: 1.5mm; width: 5.5mm; height: 5.5mm; border-radius: 50%; background: var(--red); color: #fff; font-size: 7.5pt; font-weight: 700; display: grid; place-items: center; }
  .warn { border-left: 3px solid var(--red); background: #fdeeee; border-radius: 2mm; padding: 2.5mm 3.5mm; margin-top: 2.5mm; }
  .wa { border-left: 3px solid #25d366; background: #ecfdf3; border-radius: 2mm; padding: 2.5mm 3.5mm; margin: 2mm 0; }
  .venue { display: flex; gap: 3.5mm; align-items: flex-start; }
  .venue img { width: 30mm; height: 25mm; object-fit: cover; border-radius: 2mm; flex: none; }
  .qrs { display: flex; gap: 6mm; flex-wrap: wrap; justify-content: flex-start; margin-top: 4mm; break-inside: avoid; }
  .qr { width: 25mm; text-align: center; font-size: 7.6pt; line-height: 1.25; }
  .qr svg { width: 19mm; height: 19mm; display: block; margin: 0 auto 1.2mm; }
  .qr strong { display: block; color: var(--ink); }
  .qr span { color: var(--muted); }
  .qrbar { display: flex; align-items: center; gap: 5mm; background: var(--sand); border-radius: 3mm; padding: 3mm 4mm; margin-top: 3.5mm; break-inside: avoid; }
  .qrbar .note { flex: 1; font-size: 9pt; color: var(--muted); }
  ul.check li { padding-left: 4.5mm; position: relative; }
  ul.check li::before { content: "✓"; position: absolute; left: 0; top: 1.1mm; color: #2e9a4c; font-weight: 800; }
  ul.x li::before { content: "✕"; color: var(--red); }

  /* timelines */
  .tl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
  .tl .race { border-radius: 3mm; overflow: hidden; border: 1px solid var(--line); break-inside: avoid; }
  .tl .race header { background: var(--race); color: var(--race-ink, #fff); padding: 2.5mm 3mm; }
  .tl .race header b { display: block; font-size: 12pt; }
  .tl .race header span { font-size: 8.5pt; opacity: .95; }
  .tl .race ol { list-style: none; margin: 0; padding: 2.5mm 3mm; }
  .tl .race li { padding: 0.8mm 0; font-size: 8.4pt; border-bottom: 1px dashed var(--line); }
  .tl .race li:last-child { border-bottom: 0; }
  .tl .race time { display: block; font-weight: 800; color: var(--ink); font-size: 9.6pt; }
  .tl .race li.go time { color: var(--race-text, var(--race)); }
  .morning { list-style: none; margin: 0; padding: 0; column-count: 2; column-gap: 5mm; }
  .morning li { display: grid; grid-template-columns: 17mm 1fr; gap: 2mm; padding: 0.75mm 0; border-bottom: 1px dashed var(--line); break-inside: avoid; font-size: 8.2pt; align-items: baseline; }
  .morning time { font-weight: 800; font-size: 9pt; color: var(--ink); }
  .morning time small { display: block; font-size: 7.4pt; color: var(--muted); }
  .morning li.go { font-weight: 700; }
  .morning li.go time { color: var(--race-text, var(--race)); }
  .morning li.prog time { color: var(--red); }
  .morning .pill { display: inline-block; min-width: 15mm; padding: 0 1.5mm; border-radius: 99px; background: var(--race); color: var(--race-ink, #fff); font-size: 7pt; text-align: center; }
  .morning .ico { margin-right: 1mm; }
  .morning li.show { align-items: start; }
  .showcard { display: grid; grid-template-columns: 26mm 1fr; gap: 2.2mm; background: var(--sand); border-left: 2.5px solid var(--red); border-radius: 2mm; padding: 1.6mm; }
  .showcard > img { width: 26mm; height: 13.2mm; object-fit: cover; border-radius: 1.2mm; }
  .showcard em { display: block; font-style: normal; font-size: 6.6pt; font-weight: 800; color: var(--red); text-transform: uppercase; letter-spacing: .03em; }
  .showcard strong { display: block; font-size: 9pt; }
  .showcard span { display: block; font-size: 7.6pt; color: var(--muted); }
  .showcard .sup { display: block; }
  .showcard .sup img { display: block; height: 7mm; margin-top: .8mm; background: #fff; border-radius: 1mm; padding: .4mm 1.2mm; }
  /* Step 3 cards, compact so the whole step stays on one page */
  .tight .card { padding: 3mm 3.5mm; font-size: 8.3pt; line-height: 1.32; }
  .tight .card h3 { margin-bottom: 1.2mm; }
  .tight .card li, .tight .card p { margin-top: 0; margin-bottom: 0; padding-top: .5mm; padding-bottom: .5mm; }
  .times { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin: 3mm 0 0; }
  .times div { background: var(--sand); border-radius: 2.5mm; padding: 2.5mm 3mm; border-top: 3px solid var(--race); }
  .times b { display: block; font-size: 13pt; color: var(--ink); }
  .times span { font-size: 8.5pt; color: var(--muted); }
  ul.points li { padding: 1mm 0 1mm 4mm; position: relative; border-bottom: 1px dashed var(--line); }
  ul.points li::before { content: ""; position: absolute; left: 0; top: 2.5mm; width: 1.8mm; height: 1.8mm; border-radius: 50%; background: var(--red); }
  ul.points li:last-child { border-bottom: 0; }
  ul.points li.strong { font-weight: 700; }

  /* carnival */
  .photos4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2.5mm; margin-bottom: 3mm; }
  .photos4 img { width: 100%; height: 21mm; object-fit: cover; border-radius: 2.5mm; display: block; }
  .stalls { columns: 3; column-gap: 3mm; }
  .stalls .card { padding: 2mm 2.8mm; margin-bottom: 2.5mm; display: inline-block; width: 100%; }
  .stalls h3 { font-size: 9.8pt; margin: 0.3mm 0 0.8mm; }
  .area { font-size: 7pt; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: var(--red); }
  .stall { display: flex; gap: 2.2mm; padding: 0.8mm 0; border-bottom: 1px dashed var(--line); font-size: 7.5pt; line-height: 1.22; }
  .stall:last-child { border-bottom: 0; }
  .stall i { flex: none; font-style: normal; min-width: 4.6mm; height: 4.6mm; border-radius: 1.5mm; background: var(--sand); display: grid; place-items: center; font-weight: 700; font-size: 7.5pt; }
  .stall b { color: var(--ink); }
  .stall span { color: var(--muted); }

  /* people */
  .people { display: grid; grid-template-columns: repeat(6, 1fr); gap: 3mm; }
  .people.amb { grid-template-columns: repeat(5, 1fr); }
  .person { border: 1px solid var(--line); border-radius: 3mm; overflow: hidden; break-inside: avoid; }
  .person img { width: 100%; height: 34mm; object-fit: cover; object-position: top; display: block; }
  .person div { padding: 2mm 2.5mm; font-size: 8pt; line-height: 1.3; }
  .person .race { color: var(--red); font-weight: 800; font-size: 6.8pt; text-transform: uppercase; letter-spacing: .05em; display: block; }
  .person .time { font-size: 12pt; font-weight: 800; color: var(--ink); display: block; }
  .person .name { font-weight: 700; display: block; }
  section.thanks { display: flex; justify-content: center; align-items: center; height: 270mm; }
  section.thanks img { height: 266mm; width: auto; border-radius: 3mm; }
  .closing { position: relative; margin-top: 6mm; border-radius: 3mm; overflow: hidden; break-inside: avoid; }
  .closing img { width: 100%; height: 50mm; object-fit: cover; display: block; }
  .closing .over { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(10,20,45,.92) 0%, rgba(10,20,45,.55) 60%, rgba(10,20,45,.1) 100%); color: #fff; padding: 6mm 7mm; display: flex; flex-direction: column; justify-content: center; }
  .closing h3 { color: #fff; font-size: 16pt; margin-bottom: 2mm; }
  .closing p { margin: 0 0 1mm; font-size: 10pt; }
  .closing .hi { color: #fff; opacity: .85; }
</style>
</head>
<body>

<!-- ================= COVER ================= -->
<section class="cover">
  <img class="bg" src="${img.cover}" alt="">
  <div class="shade"></div>
  <div class="top">
    <img class="logo" src="${img.logo}" alt="${esc(e.name)}">
    <img class="lr" src="${img.lr}" alt="LetsRun">
  </div>
  <div class="body">
    <p class="kicker">${esc(e.shortName)} ${e.edition} · ${esc(e.dateLabel)}</p>
    <h1>Race Ready Guide</h1>
    <p class="sub">You're registered. Here's everything from BIB collection to TGCG Social Street after the finish, in the order you'll do it.
      <span class="hi">बिब लेने से लेकर रेस के बाद की TGCG सोशल स्ट्रीट तक, पूरी जानकारी क्रम से।</span></p>
    <div class="journey">
      ${steps.map(([t, th, w], i) => `<div><b>${i + 1}</b><strong>${esc(t)}</strong><span>${esc(w)} · ${esc(th)}</span></div>`).join("")}
    </div>
    <div class="foot">
      ${await qr(`${SITE}/raipur/race-ready`)}
      <p><strong>Saved for offline use.</strong> Scan for the live page with the latest updates, your BIB number lookup and the course map.<br>
      <span class="muted">${SITE.replace("https://", "")}/raipur/race-ready · WhatsApp help ${esc(e.contact.whatsappNumber)}</span></p>
    </div>
  </div>
</section>

<!-- ================= STEP 1 ================= -->
<section class="step">
  ${stepHead(1, "बिब कलेक्शन", "Collect your BIB", "First get your BIB number, then collect your BIB and race kit at the venue.")}
  <div class="grid2">
    <div class="card">
      <h3>Know your BIB number <span class="muted">· बिब नंबर</span></h3>
      <ol class="num">
        <li>Your <b>WhatsApp message and email</b> after registering are your confirmation. Save them and check your name, race and T-shirt size.</li>
        <li>On <b>${esc(raceReady.bibMessageDay)}</b>, one day before BIB collection, you get an email / SMS with your <b>BIB number</b>. Want it sooner? Look it up online with a WhatsApp code (QR below).</li>
        <li><b>Keep that message on your phone.</b> You must show it to collect your BIB and race kit.</li>
      </ol>
      <div class="wa">📲 Our WhatsApp messages come from <b>+91 ${esc(organiser.whatsappSenderNumber)}</b>, not from the helpline number ${esc(organiser.whatsappNumber)}.
        ${hi(`हमारे WhatsApp संदेश +91 ${organiser.whatsappSenderNumber} से आते हैं, हेल्पलाइन नंबर से नहीं।`)}</div>
      ${hi(`${raceReady.bibMessageDay} को आपका बिब नंबर ईमेल / SMS से आएगा। बिब लेने के लिए यह संदेश दिखाना ज़रूरी है।`)}
    </div>
    <div class="card">
      <h3>Where to collect <span class="muted">· बिब कहाँ से लें</span></h3>
      <div class="venue">
        <img src="${img.bibVenue}" alt="">
        <div>
          <b>${esc(bib.venue)}</b><br><span class="muted">${esc(bib.address)}</span><br>
          <span class="muted">🅿️ ${esc(bib.parking)}</span>
        </div>
      </div>
      <ul class="plain mt">
        ${bib.slots.map((s) => `<li>🗓 <b>${esc(s.day)}</b> · ${esc(s.time)}</li>`).join("")}
      </ul>
      <h3 class="mt">What to bring</h3>
      <ul class="plain">
        <li>📩 Your confirmation email / SMS with your BIB number</li>
        <li>🪪 Your photo ID (Aadhaar, PAN or passport)</li>
      </ul>
      ${hi("BIB नंबर वाला ईमेल / SMS और फ़ोटो ID साथ लाएँ।")}
    </div>
  </div>
  <div class="warn">⚠️ This is the <b>only</b> time to collect. BIBs are <b>not posted</b> and <b>not given on race day</b>. ${hi("बिब रेस डे पर नहीं मिलेगा।")}</div>
  <div class="grid2 mt">
    <div class="card sand"><b>Can't come?</b> Someone else can collect for you with a soft copy of your confirmation and your photo ID. One person can collect for themselves + one more person only.</div>
    <div class="card sand">🏢 ${esc(bib.note)} ${hi(bib.noteHi)}</div>
  </div>
  <div class="qrbar">
    ${await qrBox(`${SITE}/raipur/race-ready#your-bib`, "Find my BIB number", "WhatsApp code")}
    ${await qrBox(e.links.bibVenueMap, "BIB venue map", bib.venue)}
    ${await qrBox(`https://youtu.be/${bib.clipsVideo}`, "How to pin your BIB", "Video")}
    <p class="note">No confirmation message? WhatsApp us at <b>${esc(e.contact.whatsappNumber)}</b>.<br>${hi("कन्फ़र्मेशन नहीं मिला? WhatsApp करें।")}</p>
  </div>
</section>

<!-- ================= STEP 2 ================= -->
<section class="step">
  ${stepHead(2, "तैयारी", "Prep for your run", "Lay out your kit the night before, check the course and plan your pace.")}
  <div class="grid2">
    <img class="banner short" src="${img.runner}" alt="" style="margin:0">
    <img class="banner short" src="${img.runners2}" alt="" style="margin:0">
  </div>
  <div class="grid3 mt">
    <div class="card top">
      <h3>✅ Before you leave home <span class="hi">घर से निकलने से पहले</span></h3>
      <ul class="plain check">
        ${leaveHomeChecklist.map((c) => `<li>${esc(c.en)}</li>`).join("")}
      </ul>
    </div>
    ${[e.raceDay.wearBring.slice(0, 1), e.raceDay.wearBring.slice(1)]
      .map(
        (col) => `<div>${col
          .map(
            (g, i) => `<div class="card top"${i ? ' style="margin-top:3mm"' : ""}>
        <h3>${g.icon} ${esc(g.title)} <span class="hi">${esc(g.titleHi)}</span></h3>
        <ul class="plain check ${g.title.startsWith("Don") ? "x" : ""}">${g.items.map((it) => `<li>${esc(it.en)}</li>`).join("")}</ul>
      </div>`,
          )
          .join("")}</div>`,
      )
      .join("")}
  </div>
  <div class="qrbar">
    ${await qrBox(`${SITE}/raipur/course-map`, "Course map", "Water, U-turns, medical")}
    ${await qrBox(`https://youtu.be/${e.raceDay.courseVideo}`, "Course guide video", "Watch the route")}
    ${await qrBox(`${SITE}/raipur/pace-calculator`, "Pace calculator", "Plan your splits")}
    ${await qrBox(`${SITE}/raipur/rules`, "Rules & FAQ", "Read before race day")}
  </div>
</section>

<!-- ================= STEP 3 ================= -->
<section class="step">
  ${stepHead(3, "रेस की सुबह", "Race morning: when and where to be", `Every race starts and finishes at <b>${esc(e.venue.name)}</b>, ${esc(e.venue.detail)}. Races start on the dot.`)}
  <h3>The whole morning, in order <span class="muted">· पूरी सुबह का कार्यक्रम</span></h3>
  <ol class="morning">
    ${morning.map(morningRow).join("")}
  </ol>
  <div class="grid2 mt tight">
    <div class="card">
      <h3>⚠️ Pay attention <span class="muted">· ध्यान दें</span></h3>
      <ul class="plain points">
        ${e.raceDay.points.map((p) => `<li class="${p.strong ? "strong" : ""}">${esc(p.en)}</li>`).join("")}
      </ul>
    </div>
    <div>
      <div class="card">
        <h3>🛣️ Tracks <span class="muted">· ट्रैक</span></h3>
        ${e.raceDay.tracksIntro.map((t) => `<p>${esc(t.en)}</p>`).join("")}
        <ul class="plain">${e.races.filter((r) => r.courseNote).map((r) => `<li><span style="color:${r.color}">●</span> ${esc(r.courseNote)}</li>`).join("")}</ul>
      </div>
    </div>
  </div>
  <div class="qrbar">
    ${await qrBox(e.venue.mapsUrl, "Venue directions", e.venue.name)}
    ${await qrBox(e.raceDay.parkingMap, "Parking", "Map")}
    ${await qrBox(`https://www.google.com/maps/dir/?api=1&destination=${baggage.lat},${baggage.lng}`, "Baggage counter", "Directions")}
    <p class="note"><b>🎒 Baggage counter & lost and found</b> near the Start / Finish, open <b>${esc(baggage.hours)}</b>. One small bag per runner; no valuables.<br>🅿️ ${esc(e.raceDay.parking.join(" · "))}.</p>
  </div>
</section>

<!-- ================= STEP 4 ================= -->
<section class="step">
  ${stepHead(4, "रेस के बाद", "TGCG Social Street", "Finished? Stay on: water, medical help and physio are right outside; inside are food, recovery, shopping and games for kids.")}
  <div class="photos4">
    <img src="${img.massage}" alt=""><img src="${img.face}" alt=""><img src="${img.kid}" alt=""><img src="${img.family}" alt="">
  </div>
  <div class="warn" style="margin:0 0 3mm">🎟️ TGCG Social Street is <b>only for BIB holders and people with a pass</b>. Wear your BIB or carry your pass to get in.
    ${hi("कार्निवल क्षेत्र में केवल BIB धारक और पास वाले लोग ही प्रवेश कर सकते हैं।")}</div>
  <div class="stalls">
    ${raceReady.carnival.groups
      .map(
        (g) => `<div class="card">
      <span class="area">${esc(g.area)}</span>
      <h3>${g.icon} ${esc(g.title)}</h3>
      ${g.stalls.map((s) => `<div class="stall"><i>${s.n}</i><div><b>${esc(s.name)}</b> <span>– ${esc(s.text)}</span></div></div>`).join("")}
    </div>`,
      )
      .join("")}
  </div>
  <div class="qrbar">
    ${await qrBox(e.links.photos, "Find your race photos", "Free for 1 month")}
    ${await qrBox(`${SITE}/raipur/results`, "Results & e-certificate", "After the race")}
    <p class="note"><b>📸 Your race-day photos</b> by Wedding Gatha, the official photographer, are <b>free to download for 1 month</b> after they're uploaded, so save yours soon.
      Results and your e-certificate go live on the Results page after the race.
      ${hi("फ़ोटो अपलोड होने के 1 महीने तक मुफ़्त डाउनलोड करें।")}</p>
  </div>
</section>

<!-- ================= PACERS & AMBASSADORS ================= -->
<section class="step">
  <header class="step-head" style="margin-bottom:3mm">
    <div>
      <p class="eyebrow">On the course · पेसर</p>
      <h2>Meet your pacers</h2>
      <p class="lead">Pacers run at a steady, fixed finish time and carry a flag or balloon with that time. Pick the pacer for your target and stay with them.
        ${hi("अपने लक्ष्य समय वाले पेसर के साथ दौड़ें।")}</p>
    </div>
  </header>
  <div class="people">
    ${pacers
      .map(
        (p) => `<div class="person"><img src="${p.img}" alt=""><div>
      <span class="race">${esc(RACE_LABEL[p.race])}</span><span class="time">${esc(p.time)} hrs</span>
      <span class="name">${esc(p.name)}</span><span class="muted">${pace(p)}</span></div></div>`,
      )
      .join("")}
  </div>
  ${
    raceReady.ambassadors.length
      ? `<section class="step cont">
    <p class="eyebrow">TGCG ambassadors · एंबेसडर</p>
    <h2 style="font-size:17pt;margin-bottom:3mm">Meet our race ambassadors</h2>
    <div class="people amb">
      ${raceReady.ambassadors
        .map((a, i) => `<div class="person"><img src="${ambImgs[i]}" alt=""><div><span class="race">TGCG Ambassador</span><span class="name">${esc(a.name)}</span></div></div>`)
        .join("")}
    </div>
  </section>`
      : ""
  }
  <div class="closing">
    <img src="${img.team}" alt="">
    <div class="over">
      <h3>Still have a question?</h3>
      <p>The LetsRun team is on WhatsApp at <b>${esc(e.contact.whatsappNumber)}</b>.</p>
      <p>Follow <b>${esc(e.instagram.handle)}</b> for pacer and race-day updates.</p>
      ${hi("कोई सवाल हो तो WhatsApp करें। See you at the start line!")}
    </div>
  </div>
  <div class="qrs" style="justify-content:center">
    ${await qrBox(wa, "WhatsApp us", e.contact.whatsappNumber)}
    ${await qrBox(e.instagram.url, "Instagram", e.instagram.handle)}
    ${await qrBox(`${SITE}/raipur/race-ready`, "Live Race ready page", "Latest updates")}
  </div>
</section>
${thanksImg ? `
<!-- ================= PARTNERS ================= -->
<section class="step thanks"><img src="${thanksImg}" alt="Thank you for the support: our partners"></section>` : ""}

</body>
</html>`;

fs.writeFileSync(OUT_HTML, html);
execFileSync(EDGE, [
  "--headless=new",
  "--disable-gpu",
  "--no-pdf-header-footer",
  `--print-to-pdf=${OUT_PDF}`,
  `file:///${OUT_HTML.replace(/\\/g, "/").replace(/ /g, "%20")}`,
]);
const pdf = fs.readFileSync(OUT_PDF, "latin1");
console.log(`wrote ${path.relative(ROOT, OUT_PDF)}: ${(pdf.match(/\/Type\s*\/Page[^s]/g) || []).length} pages, ${(fs.statSync(OUT_PDF).size / 1024 / 1024).toFixed(2)} MB`);

fs.copyFileSync(OUT_PDF, SITE_PDF);
console.log(`copied to ${path.relative(ROOT, SITE_PDF)}`);
