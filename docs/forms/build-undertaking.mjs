// Builds docs/forms/undertaking-competitive-runner.html (A4, one page) with the Rules and FAQ QR codes and the logos
// inlined; print it to PDF with Edge (see the command at the bottom of this file).
// Run from the repo root: node docs/forms/build-undertaking.mjs

import fs from "node:fs";
import QRCode from "qrcode";

const RULES = "https://tgcg.run/raipur/rules";
const FAQ = "https://tgcg.run/raipur/rules#faq";

const qr = (url) => QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#ffffff" } });
const png = (p) => `data:image/png;base64,${fs.readFileSync(p).toString("base64")}`;

const [qrRules, qrFaq] = await Promise.all([qr(RULES), qr(FAQ)]);

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Undertaking by Competitive Runner · TGCG 2026</title>
<style>
  @page { size: A4; margin: 10mm 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", "Nirmala UI", Arial, sans-serif; color: #1a1a1a; font-size: 10.6pt; line-height: 1.4; }
  .hi { font-family: "Nirmala UI", "Mangal", sans-serif; }
  header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2.5px solid #e23b3b; padding-bottom: 3mm; }
  header img.tgcg { height: 14mm; }
  header img.lr { height: 11mm; }
  .event { text-align: center; font-size: 9.6pt; color: #444; margin-top: 3mm; }
  h1 { text-align: center; font-size: 17pt; margin: 4mm 0 0; letter-spacing: 0.04em; }
  h2 { text-align: center; font-size: 13pt; margin: 1mm 0 5mm; font-weight: 600; }
  .fields { border: 1.2px solid #333; border-radius: 3mm; padding: 4mm 5mm 3mm; }
  .row { display: flex; gap: 6mm; align-items: flex-end; margin-bottom: 4mm; }
  .f { display: flex; align-items: flex-end; gap: 2mm; flex: 1; white-space: nowrap; }
  .f label { font-weight: 600; }
  .f .line { flex: 1; border-bottom: 1px solid #333; height: 6mm; }
  .boxes { display: flex; gap: 1.5mm; }
  .boxes span { width: 7mm; height: 8mm; border: 1px solid #333; display: inline-block; }
  .muted { color: #555; font-weight: 400; font-size: 9pt; }
  .cats { display: flex; gap: 7mm; align-items: center; flex-wrap: wrap; }
  .cats span { display: inline-flex; align-items: center; gap: 2mm; }
  .tick { width: 4.5mm; height: 4.5mm; border: 1.2px solid #333; display: inline-block; }
  .decl { margin-top: 5mm; }
  .decl p.lead { font-weight: 700; margin: 0 0 1.5mm; }
  .decl ol { margin: 0 0 3.5mm; padding-left: 6mm; }
  .decl li { margin-bottom: 0.8mm; }
  .qrs { display: flex; justify-content: center; gap: 22mm; margin: 2mm 0 4mm; }
  .qr { text-align: center; font-size: 9.6pt; }
  .qr svg { width: 29mm; height: 29mm; display: block; margin: 0 auto 1.5mm; }
  .qr strong { display: block; }
  .qr .url { color: #444; font-size: 8.6pt; }
  .sign { display: flex; gap: 6mm; margin-top: 4mm; }
  .sign .f .line { height: 9mm; }
  footer { margin-top: 5mm; border-top: 1px dashed #888; padding-top: 2.5mm; display: flex; gap: 6mm; font-size: 9pt; color: #444; }
  footer .f .line { height: 5mm; }
</style>
</head>
<body>
  <header>
    <img class="lr" src="${png("public/lr-logo.png")}" alt="LetsRun">
    <img class="tgcg" src="${png("public/events/raipur/logo-tgcg-raipur.png")}" alt="The Great Chhattisgarh Run">
  </header>
  <p class="event">LetsRun · The Great Chhattisgarh Run 2026 · Raipur · Sunday, 20 December 2026</p>

  <h1>UNDERTAKING BY COMPETITIVE RUNNER</h1>
  <h2 class="hi">प्रतिस्पर्धी धावक का वचन-पत्र</h2>

  <section class="fields">
    <div class="row">
      <div class="f"><label>Name / <span class="hi">नाम</span>:</label><span class="line"></span></div>
    </div>
    <div class="row">
      <div class="f"><label>Mobile / <span class="hi">मोबाइल</span>:</label><span class="line"></span></div>
      <div class="f" style="flex:0 0 auto"><label>BIB No. / <span class="hi">बिब नंबर</span>:</label><span class="line" style="width:32mm;flex:none"></span></div>
    </div>
    <div class="row">
      <div class="f" style="flex:0 0 auto; align-items:center">
        <label>Aadhaar No. (last 4 digits) / <span class="hi">आधार नंबर (अंतिम 4 अंक)</span>:</label>
        <span class="boxes" style="margin-left:2mm"><span></span><span></span><span></span><span></span></span>
      </div>
    </div>
    <div class="row" style="margin-bottom:2.5mm">
      <label><strong>Category / <span class="hi">श्रेणी</span>:</strong> <span class="muted">Competitive · <span class="hi">प्रतिस्पर्धी</span> — tick one / <span class="hi">एक पर ✓ करें</span></span></label>
    </div>
    <div class="row" style="margin-bottom:1mm">
      <div class="cats">
        <span><i class="tick"></i> 42 KM Marathon</span>
        <span><i class="tick"></i> 21 KM Half Marathon</span>
        <span><i class="tick"></i> 10 KM Beginners Delight</span>
      </div>
    </div>
  </section>

  <section class="decl">
    <p class="lead">I, the runner named above, declare that:</p>
    <ol>
      <li>I have read and understood all the Rules &amp; Regulations and the FAQ of TGCG 2026 published on tgcg.run (QR codes below), and I agree to follow them.</li>
      <li>I accept that breaking any rule can lead to disqualification and the loss of my rank and prize money.</li>
      <li>I accept that the decisions of the Race Director and the organisers are final.</li>
      <li>I understand that rules can be updated, and it is my responsibility to check the latest rules online before race day.</li>
      <li>The details I have given above are true.</li>
    </ol>
    <p class="lead hi">मैं, ऊपर लिखा धावक, घोषणा करता/करती हूँ कि:</p>
    <ol class="hi">
      <li>मैंने tgcg.run पर प्रकाशित TGCG 2026 के सभी नियम और FAQ पढ़ और समझ लिए हैं (नीचे QR कोड), और मैं उनका पालन करूँगा/करूँगी।</li>
      <li>किसी भी नियम का उल्लंघन करने पर मुझे अयोग्य घोषित किया जा सकता है और मेरी रैंक व पुरस्कार राशि रद्द हो सकती है।</li>
      <li>रेस डायरेक्टर और आयोजकों का निर्णय अंतिम होगा।</li>
      <li>नियम बदल सकते हैं; रेस डे से पहले ऑनलाइन नवीनतम नियम देखना मेरी ज़िम्मेदारी है।</li>
      <li>ऊपर दी गई मेरी जानकारी सही है।</li>
    </ol>
  </section>

  <section class="qrs">
    <div class="qr">${qrRules}<strong>Rules &amp; Regulations / <span class="hi">नियम</span></strong><span class="url">tgcg.run/raipur/rules</span></div>
    <div class="qr">${qrFaq}<strong>FAQ / <span class="hi">सामान्य प्रश्न</span></strong><span class="url">tgcg.run/raipur/rules#faq</span></div>
  </section>

  <section class="sign">
    <div class="f"><label>Signature / <span class="hi">हस्ताक्षर</span>:</label><span class="line"></span></div>
    <div class="f" style="flex:0 0 auto"><label>Date / <span class="hi">दिनांक</span>:</label><span>____ / 12 / 2026</span></div>
    <div class="f" style="flex:0.6"><label>Place / <span class="hi">स्थान</span>:</label><span class="line"></span></div>
  </section>

  <footer>
    <strong>For office use / <span class="hi">कार्यालय उपयोग हेतु</span>:</strong>
    <div class="f"><label>Verified by:</label><span class="line"></span></div>
  </footer>
</body>
</html>`;

fs.writeFileSync("docs/forms/undertaking-competitive-runner.html", html);
console.log("wrote docs/forms/undertaking-competitive-runner.html");

// PDF (Windows):
// "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --no-pdf-header-footer \
//   --print-to-pdf="C:/Drive D/GitHub/TGCG/docs/forms/undertaking-competitive-runner.pdf" \
//   "file:///C:/Drive D/GitHub/TGCG/docs/forms/undertaking-competitive-runner.html"
