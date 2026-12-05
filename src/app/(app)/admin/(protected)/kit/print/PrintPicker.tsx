"use client";

import { useState } from "react";
import { Button, Icon } from "@/components/ds";
import type { PrintStationInfo } from "@/lib/inventory";
import { clock, jobLine, postInventory, usePrintStation, type SentJob } from "../inventory-client";
import { usePoll } from "../expo-client";

/**
 * Which print station this phone sends labels to ("Prints on P1 · online", Change), and the last labels sent from
 * here with their state. The choice is remembered on the phone (usePrintStation).
 */
export default function PrintPicker({
  eventId,
  jobs,
  now,
  className = "",
}: {
  eventId: string;
  /** From usePrintJobs: the labels sent from this screen, newest first. */
  jobs: SentJob[];
  now: number;
  className?: string;
}) {
  const [station, setStation] = usePrintStation();
  const [stations, setStations] = useState<PrintStationInfo[] | null>(null);
  const [open, setOpen] = useState(false);

  usePoll(async () => {
    const res = await postInventory<{ stations?: PrintStationInfo[] }>({ action: "print-stations", eventId });
    if (res.ok && res.stations) setStations(res.stations);
  }, open ? 3000 : 10_000);

  const mine = stations?.find((s) => s.name === station) ?? null;
  const shown = jobs.slice(0, 5);

  return (
    <div className={`rounded-12 border border-line bg-white p-3 ${className}`}>
      <div className="flex items-center gap-3">
        <Icon name="print" size={20} className="shrink-0 text-ink-tertiary" />
        <p className="min-w-0 flex-1 text-14 text-ink">
          {station ? (
            <>
              Prints on <span className="font-mono font-semibold">{station}</span>
              {stations && (
                <span className={mine?.online ? "text-on-tint-green" : "text-[#B42318]"}>
                  {" · "}
                  {mine?.online ? "online" : mine ? `offline, last seen ${clock(mine.lastSeenAt)}` : "not set up"}
                </span>
              )}
            </>
          ) : (
            <span className="font-semibold text-[#B54708]">Pick a print station</span>
          )}
        </p>
        <Button size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Close" : station ? "Change" : "Pick"}
        </Button>
      </div>

      {open && (
        <div className="mt-3 border-t border-line-secondary pt-3">
          {stations === null ? (
            <p className="text-14 text-ink-muted">Loading…</p>
          ) : stations.length === 0 ? (
            <p className="text-14 text-ink-muted">No print station yet: open the print station page on the laptop first.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {stations.map((s) => (
                <li key={s.name}>
                  <button
                    type="button"
                    onClick={() => {
                      setStation(s.name);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-8 border px-3 py-2.5 text-left ${
                      s.name === station ? "border-dark bg-surface-secondary" : "border-line bg-white"
                    } ${s.online ? "" : "opacity-60"}`}
                  >
                    <span className="font-mono text-18 font-semibold text-ink">{s.name}</span>
                    <span className={`flex-1 text-14 ${s.online ? "text-on-tint-green" : "text-ink-tertiary"}`}>
                      {s.online ? "online" : `last seen ${clock(s.lastSeenAt)}`}
                    </span>
                    {s.name === station && <Icon name="check" size={18} className="text-ink" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {shown.length > 0 && (
        <ul className="mt-3 divide-y divide-line-secondary border-t border-line-secondary">
          {shown.map((j) => {
            const l = jobLine(j, now);
            return (
              <li key={j.id} className="flex items-center gap-3 py-1.5 text-14">
                <span className="font-mono font-semibold text-ink">{j.ref}</span>
                <span
                  className={`min-w-0 flex-1 text-right ${
                    l.tone === "done" ? "text-on-tint-green" : l.tone === "late" ? "font-semibold text-[#B42318]" : "text-ink-tertiary"
                  }`}
                >
                  {l.text}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
