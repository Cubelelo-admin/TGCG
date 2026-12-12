"use client";

import { useEffect, useState } from "react";
import { organiser } from "@/site/content/organiser";

type Runner = { id: string; name: string; race: string; bib: string | null; phoneMasked: string | null; corporate?: boolean };
type ResendState = { busy?: boolean; sentTo?: string; error?: string };

// "Find your BIB number" card (Race Info, Race ready). The runner enters the mobile number used at
// registration, gets a 6-digit code on WhatsApp (/api/otp/send, same as the registration form), and
// /api/bib/lookup checks the code and returns the BIBs on that number and its group booking.
// Each runner can then get their confirmation WhatsApp again (/api/bib/resend), sent to their own number.
export default function BibSearch({ event, corporateViaHr = false }: { event: string; corporateViaHr?: boolean }) {
  const [step, setStep] = useState<"phone" | "code" | "done">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const [runners, setRunners] = useState<Runner[]>([]);
  const [resend, setResend] = useState<Record<string, ResendState>>({});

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

  async function resendConfirmation(id: string) {
    setResend((r) => ({ ...r, [id]: { busy: true } }));
    try {
      const { ok, data } = await post("/api/bib/resend", { phone, code, event, registrationId: id });
      if (!ok && data.expired) {
        // The WhatsApp code is valid for 10 minutes; after that, start again with a new code.
        reset();
        return setError("Your code has expired. Get a new code to resend the confirmation.");
      }
      setResend((r) => ({
        ...r,
        [id]: ok ? { sentTo: data.sentTo } : { error: data.error ?? "Could not send. Please try again." },
      }));
    } catch {
      setResend((r) => ({ ...r, [id]: { error: "No connection. Please try again." } }));
    }
  }

  function reset() {
    setStep("phone");
    setCode("");
    setRunners([]);
    setResend({});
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
          <p className="bib-search-hint muted">
            We&apos;ll send a 6-digit code to this number on WhatsApp from <strong>+91 {organiser.whatsappSenderNumber}</strong>{" "}
            (not the helpline number).
            <br />
            <span lang="hi">कोड WhatsApp पर +91 {organiser.whatsappSenderNumber} से आएगा, हेल्पलाइन नंबर से नहीं।</span>
          </p>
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
              {runners.map((r) => {
                const rs = resend[r.id] ?? {};
                return (
                  <li key={r.id}>
                    <div className="bib-search-row">
                      <span>
                        <strong>{r.name}</strong>
                        <span className="muted">{r.race}</span>
                      </span>
                      <span className="bib-search-bib">{r.bib ?? "Not allotted yet"}</span>
                    </div>
                    {r.corporate && (
                      <p className="bib-search-corporate">
                        🏢 <strong>Corporate registration:</strong> your BIB and race kit will be given by your company HR,
                        not at the BIB collection venue.
                        <span className="hi">आपका BIB और किट आपकी कंपनी HR देगी, BIB कलेक्शन स्थान पर नहीं।</span>
                      </p>
                    )}
                    {r.phoneMasked && (
                      <div className="bib-search-resend">
                        {rs.sentTo ? (
                          <span className="bib-search-sent">✓ Confirmation sent on WhatsApp to {rs.sentTo}</span>
                        ) : (
                          <button
                            type="button"
                            className="bib-search-textbtn"
                            onClick={() => resendConfirmation(r.id)}
                            disabled={rs.busy}
                          >
                            {rs.busy ? "Sending…" : `Resend confirmation on WhatsApp (${r.phoneMasked})`}
                          </button>
                        )}
                        {rs.error && <span className="bib-search-error">{rs.error}</span>}
                      </div>
                    )}
                  </li>
                );
              })}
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

      {corporateViaHr && (
        <p className="bib-search-corporate">
          🏢 <strong>Registered through your company / corporate?</strong> Your BIB and race kit will be given by your
          company HR, <strong>not</strong> at the BIB collection venue. Please contact your HR.
          <span className="hi">
            अगर आपका पंजीकरण कंपनी / corporate के द्वारा हुआ है, तो आपका BIB और किट आपकी कंपनी HR देगी, BIB कलेक्शन स्थान पर
            नहीं। कृपया अपने HR से संपर्क करें।
          </span>
        </p>
      )}
    </article>
  );
}
