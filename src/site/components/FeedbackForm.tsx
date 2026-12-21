"use client";

// Race feedback form (0087) on the Results and Gallery pages when e.feedbackOpen is set. Posts to /api/feedback.
// One response per mobile number: sending again from the same number replaces the earlier answers.

import { useState } from "react";
import { FEEDBACK_RACES, FEEDBACK_RATINGS, FEEDBACK_TEXT_MAX, type FeedbackRace, type FeedbackRatingKey } from "@/lib/feedback-shared";
import s from "./FeedbackForm.module.css";

type Ratings = Partial<Record<FeedbackRatingKey, number>>;

function RatingRow({ label, hi, value, onChange }: { label: string; hi: string; value?: number; onChange: (n: number) => void }) {
  return (
    <fieldset className={s.rating}>
      <legend>
        {label}
        <span className="hi">{hi}</span>
      </legend>
      <div className={s.scale}>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={value === n ? s.on : undefined}>
            <input type="radio" name={label} value={n} checked={value === n} onChange={() => onChange(n)} />
            {n}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function FeedbackForm({ event, eventName }: { event: string; eventName: string }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [race, setRace] = useState<FeedbackRace | "">("");
  const [bib, setBib] = useState("");
  const [ratings, setRatings] = useState<Ratings>({});
  const [nextTime, setNextTime] = useState("");
  const [bestThing, setBestThing] = useState("");
  const [couldNotAttend, setCouldNotAttend] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  const ran = race !== "" && race !== "did_not_run";

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setError("");
    if (!race) return setError("Choose your race. अपनी दौड़ चुनें।");
    if (ran && !ratings.rate_overall) return setError("Rate the run overall (1 to 5). पूरी दौड़ को 1 से 5 में रेट करें।");
    setState("sending");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event, name, phone, race, bib, ratings, nextTime, bestThing, couldNotAttend, website }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Couldn't send your feedback. Please try again.");
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send your feedback. Please try again.");
      setState("idle");
    }
  }

  if (state === "done") {
    return (
      <div className={s.card} id="feedback">
        <div className={s.done}>
          <span aria-hidden="true">🙏</span>
          <strong>Thank you! We&apos;ve got your feedback.</strong>
          <span className="hi">धन्यवाद! आपका फ़ीडबैक हमें मिल गया है।</span>
          <p className="muted">Want to change something? Send the form again from the same mobile number.</p>
          <button type="button" className="btn btn-ghost" onClick={() => setState("idle")}>
            Edit my answers
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className={s.card} id="feedback" onSubmit={submit} noValidate={false}>
      <header className={s.head}>
        <span className={s.icon} aria-hidden="true">
          💬
        </span>
        <h3>How was the run? Tell us</h3>
        <p className="muted">
          Thank you for being part of {eventName}. Be honest: rate each part from 1 to 5 (1 😞 is lowest, 5 😄 is highest), so we keep what works and fix
          what didn&apos;t.
          <span className="hi">हमें बताएँ कैसी रही दौड़। हर हिस्से को 1 से 5 में रेट करें (1 😞 सबसे कम, 5 😄 सबसे अच्छा)।</span>
        </p>
      </header>

      <div className={s.grid}>
        <label className={s.field}>
          <span>
            Name <span className="hi-inline">· नाम</span>
          </span>
          <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoComplete="name" />
        </label>
        <label className={s.field}>
          <span>
            Mobile number <span className="hi-inline">· मोबाइल नंबर</span>
          </span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            required
            inputMode="numeric"
            pattern="[6-9][0-9]{9}"
            title="10-digit mobile number"
            autoComplete="tel-national"
          />
        </label>
        <label className={s.field}>
          <span>
            BIB number <span className="hi-inline">· BIB नंबर</span> <small>(optional)</small>
          </span>
          <input value={bib} onChange={(e) => setBib(e.target.value.slice(0, 12))} inputMode="numeric" autoComplete="off" />
        </label>
      </div>

      <fieldset className={s.races}>
        <legend>
          Your race <span className="hi-inline">· आपकी दौड़</span>
        </legend>
        <div className={s.chips}>
          {FEEDBACK_RACES.map((r) => (
            <label key={r.value} className={race === r.value ? s.on : undefined}>
              <input type="radio" name="race" value={r.value} checked={race === r.value} onChange={() => setRace(r.value)} />
              {r.en}
              <span className="hi-inline"> · {r.hi}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {ran && (
        <>
          <p className={s.scaleKey}>
            <strong>1 😞 lowest · 5 😄 highest</strong>
            <span className="hi-inline"> · 1 😞 सबसे कम · 5 😄 सबसे अच्छा</span>
          </p>
          <div className={s.ratings}>
            {FEEDBACK_RATINGS.map((r) => (
              <RatingRow
                key={r.key}
                label={r.en}
                hi={r.hi}
                value={ratings[r.key]}
                onChange={(n) => setRatings((cur) => ({ ...cur, [r.key]: n }))}
              />
            ))}
          </div>
          <label className={s.field}>
            <span>
              The best thing about the run <span className="hi-inline">· दौड़ की सबसे अच्छी बात</span>
            </span>
            <textarea value={bestThing} onChange={(e) => setBestThing(e.target.value)} rows={3} maxLength={FEEDBACK_TEXT_MAX} />
          </label>
        </>
      )}

      {race === "did_not_run" && (
        <label className={s.field}>
          <span>
            I couldn&apos;t attend the run because <span className="hi-inline">· मैं दौड़ में नहीं आ सका/सकी क्योंकि</span>
          </span>
          <textarea value={couldNotAttend} onChange={(e) => setCouldNotAttend(e.target.value)} rows={3} required maxLength={FEEDBACK_TEXT_MAX} />
        </label>
      )}

      {race !== "" && (
        <label className={s.field}>
          <span>
            What else would you like to see at the next run? <span className="hi-inline">· अगली दौड़ में और क्या चाहिए?</span>
          </span>
          <textarea value={nextTime} onChange={(e) => setNextTime(e.target.value)} rows={3} maxLength={FEEDBACK_TEXT_MAX} />
        </label>
      )}

      {/* Honeypot: hidden from people; bots fill it. */}
      <input className={s.hp} tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />

      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Send feedback · फ़ीडबैक भेजें"}
      </button>
    </form>
  );
}
