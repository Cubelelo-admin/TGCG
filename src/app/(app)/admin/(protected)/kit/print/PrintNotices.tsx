"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Icon, MenuItem, Modal, Popover } from "@/components/ds";
import type { PrintStationInfo } from "@/lib/inventory";
import { clock, postInventory, usePrintStation } from "../inventory-client";
import { ResultBanner } from "../ScanInput";
import { NoticeContext, type CallNotice, type Notice, type NoticeApi } from "./notice-context";

/**
 * The volunteer app's notices and printer (14 Dec). One printer at the event, so a phone has no "Prints on" card: the
 * first print asks for the printer in a pop-up and remembers it; the account menu changes it. What the printer does
 * ("T-M-1 printed", "not printed yet") shows as a toast under the header for a few seconds and waits in the bell
 * until it is opened: opening the bell reads them, and read notices leave it.
 */

/** How long a toast stays: done as long as the screens' green banners (ResultBanner's 3 s), a warning longer. */
const TOAST_MS = { done: 3000, warn: 7000 } as const;

export function PrintNoticesProvider({ eventId, children }: { eventId: string | null; children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [calls, setCalls] = useState<CallNotice[]>([]);
  const [toast, setToast] = useState<Notice | null>(null);
  const [station, setStation] = usePrintStation();
  const [choosing, setChoosing] = useState(false);
  const waiter = useRef<((name: string | null) => void) | null>(null);
  const nextId = useRef(1);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast((t) => (t === toast ? null : t)), TOAST_MS[toast.tone]);
    return () => clearTimeout(timer);
  }, [toast]);

  const push = useCallback((n: Omit<Notice, "id" | "at">) => {
    const notice: Notice = { ...n, id: nextId.current++, at: Date.now() };
    setNotices((list) => [notice, ...list].slice(0, 30));
    setToast(notice);
  }, []);

  const clear = useCallback(() => setNotices([]), []);

  const ensurePrinter = useCallback((): Promise<string | null> => {
    if (station) return Promise.resolve(station);
    return new Promise((resolve) => {
      waiter.current?.(null);
      waiter.current = resolve;
      setChoosing(true);
    });
  }, [station]);

  const choosePrinter = useCallback(() => setChoosing(true), []);

  function done(name: string | null) {
    if (name) setStation(name);
    setChoosing(false);
    waiter.current?.(name);
    waiter.current = null;
  }

  const api = useMemo<NoticeApi>(
    () => ({ notices, push, clear, ensurePrinter, choosePrinter, calls, setCalls }),
    [notices, push, clear, ensurePrinter, choosePrinter, calls]
  );

  return (
    <NoticeContext.Provider value={api}>
      {children}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4rem)] z-40 px-3">
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Hide"
            className="pointer-events-auto mx-auto block w-full max-w-lg rounded-12 text-left shadow-card"
          >
            <ResultBanner banner={{ tone: toast.tone, title: toast.title, text: toast.text }} />
          </button>
        </div>
      )}
      {eventId && choosing && <PrinterChooser eventId={eventId} current={station} onDone={done} />}
    </NoticeContext.Provider>
  );
}

/** The pop-up: the print stations, online first. Picking one saves it on this phone. */
function PrinterChooser({
  eventId,
  current,
  onDone,
}: {
  eventId: string;
  current: string | null;
  onDone: (name: string | null) => void;
}) {
  const [stations, setStations] = useState<PrintStationInfo[] | null>(null);
  const [failed, setFailed] = useState(false);

  const fetchStations = useCallback(
    () =>
      postInventory<{ stations?: PrintStationInfo[] }>({ action: "print-stations", eventId }).then((res) =>
        res.ok && res.stations
          ? [...res.stations].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))
          : null
      ),
    [eventId]
  );
  function show(list: PrintStationInfo[] | null) {
    setFailed(list === null);
    if (list) setStations(list);
  }
  const load = () => void fetchStations().then(show);

  useEffect(() => {
    let live = true;
    void fetchStations().then((list) => {
      if (!live) return;
      setFailed(list === null);
      if (list) setStations(list);
    });
    return () => {
      live = false;
    };
  }, [fetchStations]);

  return (
    <Modal open title="Pick the printer" subtitle="Your labels print here. You can change it in the menu (top right)." onClose={() => onDone(null)} width={420}>
      <div className="px-5 pb-5">
        {stations === null ? (
          <p className="text-14 text-ink-muted">{failed ? "Can't reach the server." : "Loading…"}</p>
        ) : stations.length === 0 ? (
          <p className="text-14 text-ink-muted">No printer yet: open the print station page on the laptop first.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {stations.map((s) => (
              <li key={s.name}>
                <button
                  type="button"
                  onClick={() => onDone(s.name)}
                  className={`flex min-h-12 w-full items-center gap-3 rounded-8 border px-3 py-2.5 text-left ${
                    s.name === current ? "border-dark bg-surface-secondary" : "border-line bg-white"
                  } ${s.online ? "" : "opacity-60"}`}
                >
                  <Icon name="print" size={20} className="text-ink-tertiary" />
                  <span className="text-18 font-semibold text-ink">{s.name}</span>
                  <span className={`flex-1 text-14 ${s.online ? "text-on-tint-green" : "text-ink-tertiary"}`}>
                    {s.online ? "online" : `offline, last seen ${clock(s.lastSeenAt)}`}
                  </span>
                  {s.name === current && <Icon name="check" size={18} className="text-ink" />}
                </button>
              </li>
            ))}
          </ul>
        )}
        {(failed || stations?.length === 0) && (
          <Button className="mt-3 h-11!" onClick={load}>
            <Icon name="refresh" size={14} />
            Try again
          </Button>
        )}
      </div>
    </Modal>
  );
}

/**
 * The bell in the /v header: the unread count; opening it shows them and marks them read. 0066: the open restock
 * calls come first and stay (and count) until they are refilled.
 */
export function NoticeBell() {
  const api = useContext(NoticeContext);
  // What the open panel shows: the notices as they were when it opened (they are read, so the bell empties).
  const [shown, setShown] = useState<Notice[]>([]);
  if (!api) return null;
  const unread = api.notices.length + api.calls.length;
  return (
    <Popover
      align="right"
      trigger={({ open, toggle }) => (
        <button
          type="button"
          onClick={() => {
            if (!open) {
              setShown(api.notices);
              api.clear();
            }
            toggle();
          }}
          aria-expanded={open}
          aria-label={unread > 0 ? `Notifications, ${unread} new` : "Notifications"}
          className={`relative flex h-9 w-9 items-center justify-center rounded-full ${open ? "bg-white text-dark" : "bg-white/15 text-white"}`}
        >
          <Icon name="bell" size={18} />
          {unread > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D92D20] px-1 text-12 font-semibold tabular-nums text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      )}
    >
      {() => (
        <div className="w-[min(340px,calc(100vw-24px))] p-1.5">
          {api.calls.length > 0 && (
            <div className="mb-1.5">
              <p className="px-2 pb-1 pt-1 text-12 font-semibold uppercase tracking-wide text-ink-tertiary">
                Also low · {api.calls.length}
              </p>
              <ul className="flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto">
                {api.calls.map((c) => (
                  <li
                    key={c.id}
                    className={`rounded-8 border px-3 py-2 ${c.urgent ? "border-[#FDA29B] bg-tint-red" : "border-[#F7B27A] bg-tint-orange"}`}
                  >
                    <p className="text-14 font-semibold text-ink">{c.title}</p>
                    <p className="text-12 text-ink-secondary">
                      {c.text} · since {clock(c.since)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {shown.length === 0 ? (
            api.calls.length === 0 && <p className="px-3 py-3 text-14 text-ink-tertiary">No new notifications.</p>
          ) : (
            <ul className="flex max-h-[60vh] flex-col gap-1.5 overflow-y-auto">
              {shown.map((n) => (
                <li key={n.id}>
                  <ResultBanner banner={{ tone: n.tone === "done" ? "note" : "warn", title: n.title, text: n.text }} />
                  <p className="px-3 pt-0.5 text-12 text-ink-tertiary">{clock(n.at)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Popover>
  );
}

/** The account menu's printer line: the saved printer and Change (the same pop-up). */
export function PrinterMenuItem({ onPick }: { onPick: () => void }) {
  const api = useContext(NoticeContext);
  const [station] = usePrintStation();
  if (!api) return null;
  return (
    <MenuItem
      icon={<Icon name="print" size={16} className="text-ink-tertiary" />}
      trailing={<span className="text-14 text-ink-tertiary">{station ? "Change" : "Pick"}</span>}
      onClick={() => {
        onPick();
        api.choosePrinter();
      }}
    >
      {station ? `Printer ${station}` : "Printer"}
    </MenuItem>
  );
}

/**
 * The printer for a print button. On /v (inside the provider): ensure() answers the saved printer, or asks for one in
 * the pop-up (null = not picked: don't print), and managed = true (no PrintPicker card). Elsewhere: the saved one.
 */
export function usePrinter(): { station: string | null; ensure: () => Promise<string | null>; managed: boolean } {
  const api = useContext(NoticeContext);
  const [station] = usePrintStation();
  const ensure = useCallback(async () => (api ? api.ensurePrinter() : station), [api, station]);
  return { station, ensure, managed: api !== null };
}
