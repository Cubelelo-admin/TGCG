"use client";

import { useEffect, useState } from "react";

type Hour = { time: string; temp: number; rain: number; humidity: number };

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
const RANGE_DAYS = 15; // Open-Meteo forecasts up to 16 days ahead (today + 15)

const istDay = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
const label = (d: string) =>
  new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

// Morning forecast at the venue from Open-Meteo (free, no key). Always shows something: the race-morning
// forecast once race day is within range, otherwise tomorrow morning's forecast at the venue.
export default function Weather({ lat, lng, date }: { lat: number; lng: number; date: string }) {
  const [hours, setHours] = useState<Hour[] | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [day, setDay] = useState<{ date: string; isRace: boolean; isPast: boolean } | null>(null);

  useEffect(() => {
    const now = Date.now();
    const race = istDay(new Date(date).getTime());
    const today = istDay(now);
    const inRange = race >= today && race <= istDay(now + RANGE_DAYS * DAY);
    const target = inRange ? { date: race, isRace: true, isPast: false } : { date: istDay(now + DAY), isRace: false, isPast: race < today };

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=temperature_2m,precipitation_probability,relative_humidity_2m&timezone=Asia%2FKolkata&start_date=${target.date}&end_date=${target.date}`;
    let cancelled = false;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => {
        if (cancelled) return;
        const list: Hour[] = j.hourly.time
          .map((t: string, i: number) => ({
            time: t.slice(11, 16),
            temp: Math.round(j.hourly.temperature_2m[i]),
            rain: j.hourly.precipitation_probability?.[i] ?? 0,
            humidity: j.hourly.relative_humidity_2m?.[i] ?? 0,
          }))
          .filter((x: Hour) => {
            const hr = Number(x.time.slice(0, 2));
            return hr >= 3 && hr <= 10;
          });
        setDay(target);
        setHours(list);
        setState("ok");
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [lat, lng, date]);

  if (state === "error") return <p className="muted">Couldn&apos;t load the forecast right now. Please try again later.</p>;
  if (state === "loading" || !hours || !day) return <p className="muted">Loading forecast…</p>;

  return (
    <>
      <p className="small muted weather-note">
        {day.isRace
          ? `Race-day forecast for ${label(day.date)} at the venue.`
          : `${label(day.date)} morning at the venue${
              day.isPast ? "." : ". The race-day forecast replaces this about two weeks before race day."
            }`}
      </p>
      <div className="weather">
        {hours.map((h) => (
          <div key={h.time} className="weather-cell">
            <span className="weather-time">{h.time}</span>
            <strong>{h.temp}°C</strong>
            <span title="Chance of rain">💧 {h.rain}%</span>
            <span className="small">RH {h.humidity}%</span>
          </div>
        ))}
      </div>
    </>
  );
}
