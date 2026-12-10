"use client";

import { useEffect, useState } from "react";

type Runner = { name: string; race: string; bib: string | null };

// "Find your BIB number" card (Race Info, Race ready). The runner enters the mobile number used at
// registration, gets a 6-digit code on WhatsApp (/api/otp/send, same as the registration form), and
// /api/bib/lookup checks the code and returns the BIBs on that number and its group booking.
export default function BibSearch({ event }: { event: string }) {
  const [step, setStep] = useState<"phone" | "code" | "done">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [runners, setRunners] = useState<Runner[]>([]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function post(url: string, body: object) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  }

  async function sendCode() {
    setError("");
    const clean = phone.replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(clean)) return setError("Enter the 10-digit mobile number you registered with.");
    setPhone(clean);
    setBusy(true);
    try {
      const { ok, data } = await post("/api/otp/send", { phone: clean });
      if (!ok) {
        if (data.retryAfterSeconds) {
          setResendIn(data.retryAfterSeconds);
          setStep("code");
        }
        return setError(data.error ?? "Could not send the code. Please try again.");
      }
      setCode("");
      setStep("code");
      setResendIn(data.resendAfterSeconds ?? 30);
    } catch {
      setError("No connection. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function lookUp() {
    setError("");
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from WhatsApp.");
    setBusy(true);
    try {
      const { ok, data } = await post("/api/bib/lookup", { phone, code, event });
      if (!ok) {
        if (data.expired) setCode("");
        return setError(data.error ?? "Could not look up your BIB. Please try again.");
      }
      setRunners(data.runners ?? []);
      setStep("done");
    } catch {
      setError("No connection. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    setStep("phone");
    setCode("");
    setRunners([]);
    setError("");
  }

  return (
    <article className="info-card bib-search reveal" id="find-bib">
      <h3>Find your BIB number</h3>
      <p className="hi">रजिस्टर किए मोबाइल नंबर से अपना बिब नंबर देखें</p>

      {step === "phone" && (
        <form
          className="results-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            sendCode();
          }}
        >
          <label htmlFor="bib-phone">Mobile number used at registration</label>
          <div className="results-row">
            <input
              id="bib-phone"
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              placeholder="98XXXXXXXX"
              maxLength={14}
              value={phone}
              onChange={(ev) => setPhone(ev.target.value)}
              required
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Sending…" : "Get code"}
            </button>
          </div>
          <p className="bib-search-hint muted">We&apos;ll send a 6-digit code to this number on WhatsApp.</p>
        </form>
      )}

      {step === "code" && (
        <form
          className="results-form"
          onSubmit={(ev) => {
            ev.preventDefault();
            lookUp();
          }}
        >
          <label htmlFor="bib-code">Code sent on WhatsApp to {phone}</label>
          <div className="results-row">
            <input
              id="bib-code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              maxLength={6}
              value={code}
              onChange={(ev) => setCode(ev.target.value.replace(/\D/g, ""))}
              required
              autoFocus
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Checking…" : "Show my BIB"}
            </button>
          </div>
          <p className="bib-search-hint muted">
            <button type="button" className="bib-search-textbtn" onClick={sendCode} disabled={busy || resendIn > 0}>
              {resendIn > 0 ? `Resend code in 0:${String(resendIn).padStart(2, "0")}` : "Resend code"}
            </button>
            {" · "}
            <button type="button" className="bib-search-textbtn" onClick={reset}>
              Change number
            </button>
          </p>
        </form>
      )}

      {step === "done" && (
        <div aria-live="polite">
          {runners.length ? (
            <ul className="bib-search-results">
              {runners.map((r, i) => (
                <li key={`${r.bib}-${i}`}>
                  <span>
                    <strong>{r.name}</strong>
                    <span className="muted">{r.race}</span>
                  </span>
                  <span className="bib-search-bib">{r.bib ?? "Not allotted yet"}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note">
              No paid registration found on <strong>{phone}</strong>. If you registered with another number, try that one,
              or message us on WhatsApp.
              <span className="hi">इस नंबर पर कोई पंजीकरण नहीं मिला।</span>
            </p>
          )}
          <button type="button" className="bib-search-textbtn" onClick={reset}>
            Look up another number
          </button>
        </div>
      )}

      {error && (
        <p className="bib-search-error" role="alert">
          {error}
        </p>
      )}

      <p className="note">
        Show your BIB confirmation email / SMS and photo ID when you collect your kit.
        <br />
        <span className="hi">किट लेते समय BIB वाला ईमेल / SMS और फ़ोटो ID दिखाएँ।</span>
      </p>
    </article>
  );
}
