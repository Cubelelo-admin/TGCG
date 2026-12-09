"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { TvBoard } from "@/lib/tv-board";
import { postExpo, usePoll, useWakeLock } from "../expo-client";

/*
 * The TV by the expo desks (0053, choice P), as the mockup draws it: a 1920 × 1080 stage scaled to the screen
 * (1280 × 720 too), no scrolling. BIB numbers and desks only. Polls every 5 s, which also keeps offers moving and
 * the alerts ringing. Shown to the tv role alone in /v, and to admins at /admin/kit/tv.
 */

const W = 1920;
const H = 1080;
const PICKING_MAX = 15; // 3 × 5, as drawn
const READY_PAGE = 8; // 2 × 4
const DONE_MAX = 8;
const READY_PAGE_MS = 8000;
const NEW_FOR_MS = 6000;

/** "3 min 40 s", "4 min 05 s", "45 s". */
function took(s: number) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m} min ${String(r).padStart(2, "0")} s` : `${r} s`;
}

function clock(now: number) {
  return new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
}

export default function TvScreen({ eventId, watchRole = false }: { eventId: string; watchRole?: boolean }) {
  const router = useRouter();
  const [board, setBoard] = useState<TvBoard | null>(null);
  const [lostSince, setLostSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [scale, setScale] = useState(1);
  const [full, setFull] = useState(true);
  const [page, setPage] = useState(0);
  // BIBs that turned Ready since the screen opened, and when: they flash for a few seconds.
  const seenReady = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Map<string, number>>(new Map());

  useWakeLock(true);

  usePoll(async () => {
    const res = await postExpo<{ board: TvBoard }>({ action: "tv-board", eventId });
    if (!res.ok || !res.board) {
      setLostSince((t) => t ?? Date.now());
      return;
    }
    setLostSince(null);
    const keys = res.board.ready.map((r) => `${r.bib}@${r.desk}`);
    if (seenReady.current) {
      const added = keys.filter((k) => !seenReady.current!.has(k));
      if (added.length > 0) {
        const at = Date.now();
        setFresh((m) => {
          const next = new Map([...m].filter(([, t]) => at - t < NEW_FOR_MS));
          for (const k of added) next.set(k, at);
          return next;
        });
      }
    }
    seenReady.current = new Set(keys);
    setBoard(res.board);
  }, 5000);

  // The tv role's phone-free screen still follows Configuration → Volunteers (a role change or removal).
  usePoll(
    async () => {
      const res = await fetch("/api/v/me", { cache: "no-store" }).catch(() => null);
      if (!res) return;
      if (res.status === 401) {
        router.replace("/v/login");
        return;
      }
      const json = (await res.json().catch(() => null)) as { role: string | null } | null;
      if (json && json.role !== "tv") router.refresh();
    },
    15_000,
    watchRole,
  );

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
    const onFull = () => setFull(!!document.fullscreenElement);
    fit();
    onFull();
    window.addEventListener("resize", fit);
    document.addEventListener("fullscreenchange", onFull);
    return () => {
      window.removeEventListener("resize", fit);
      document.removeEventListener("fullscreenchange", onFull);
    };
  }, []);

  const ready = board?.ready ?? [];
  const pages = Math.max(1, Math.ceil(ready.length / READY_PAGE));
  useEffect(() => {
    if (pages <= 1) return;
    const t = setInterval(() => setPage((p) => (p + 1) % pages), READY_PAGE_MS);
    return () => clearInterval(t);
  }, [pages]);
  const shownPage = page % pages;
  const readyShown = ready.slice(shownPage * READY_PAGE, shownPage * READY_PAGE + READY_PAGE);

  const picking = board?.picking ?? [];
  const pickingShown = picking.slice(0, PICKING_MAX);
  const more = picking.length - pickingShown.length;
  const done = (board?.done ?? []).slice(0, DONE_MAX);

  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-[#0d121c]">
      <div
        lang="en"
        className="absolute left-1/2 top-1/2 flex flex-col gap-7 p-10 font-sans text-white"
        style={{ width: W, height: H, transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        <header className="flex items-center justify-between gap-6">
          <div>
            <h1 className="m-0 text-[48px] font-semibold leading-[56px]">Kit collection</h1>
            <p lang="hi" className="mt-1 text-[24px] leading-8 text-[#9da4ae]">
              किट कलेक्शन · TGCG 2026
            </p>
          </div>
          <div className="text-right">
            <p className="text-[56px] font-semibold leading-[64px] tabular-nums">{clock(now)}</p>
            {board?.avgTodayS != null && (
              <p className="text-[20px] leading-7 text-[#9da4ae]">Average today: {took(board.avgTodayS)}, desk to kit</p>
            )}
          </div>
        </header>

        <div className="flex items-center gap-5 rounded-16 bg-[#1f2a37] px-7 py-[18px]">
          <span className="h-5 w-5 flex-none rounded-full bg-[#17b26a]" />
          <p className="text-[28px] font-medium leading-9">Find your BIB number. When it turns green, go to your desk.</p>
          <p lang="hi" className="ml-auto text-[26px] leading-9 text-[#d2d6db]">
            अपना BIB नंबर देखें। हरा होते ही अपनी डेस्क पर जाएँ।
          </p>
        </div>

        <div className="grid min-h-0 flex-1 gap-10" style={{ gridTemplateColumns: "560px 760px minmax(0, 1fr)" }}>
          <section className="flex min-h-0 flex-col gap-4">
            <h2 className="text-[30px] font-semibold leading-[38px] text-[#d2d6db]">
              Being picked{" "}
              <span lang="hi" className="font-normal text-[#6c737f]">
                · तैयार हो रहा है
              </span>
            </h2>
            <div className="grid grid-cols-3 gap-3">
              {pickingShown.map((b, i) => (
                <div
                  key={`${b}-${i}`}
                  className="rounded-12 bg-[#1f2a37] py-3.5 text-center text-[40px] font-semibold leading-[48px] tabular-nums text-[#e5e7eb]"
                >
                  {b}
                </div>
              ))}
            </div>
            {more > 0 && <p className="text-[22px] leading-[30px] text-[#6c737f]">and {more} more</p>}
          </section>

          <section className="flex min-h-0 flex-col gap-4">
            <h2 className="flex items-baseline gap-3 text-[30px] font-semibold leading-[38px] text-[#75e0a7]">
              <span>
                Ready: collect now{" "}
                <span lang="hi" className="font-normal text-[#47cd89]">
                  · अभी लें
                </span>
              </span>
              {pages > 1 && (
                <span className="ml-auto text-[22px] font-normal tabular-nums text-[#47cd89]">
                  {shownPage + 1} / {pages}
                </span>
              )}
            </h2>
            <div className="grid grid-cols-2 gap-4">
              {readyShown.map((r) => {
                const isNew = fresh.has(`${r.bib}@${r.desk}`) && now - (fresh.get(`${r.bib}@${r.desk}`) ?? 0) < NEW_FOR_MS;
                return (
                  <div
                    key={`${r.bib}@${r.desk}`}
                    className={`flex items-center justify-between gap-4 rounded-16 px-6 py-[18px] transition-colors duration-700 ${
                      isNew ? "bg-[#17b26a] ring-4 ring-white" : "bg-[#067647]"
                    }`}
                  >
                    <span className="text-[68px] font-bold leading-[76px] tabular-nums">{r.bib}</span>
                    <span className="text-right">
                      <span className="block text-[20px] leading-[26px] text-[#abefc6]">Desk</span>
                      <span className="block text-[52px] font-bold leading-[58px]">{r.desk}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="flex min-h-0 flex-col gap-4">
            <h2 className="text-[30px] font-semibold leading-[38px] text-[#d2d6db]">
              Collected{" "}
              <span lang="hi" className="font-normal text-[#6c737f]">
                · मिल गया
              </span>
            </h2>
            <ul className="flex flex-col">
              {done.map((d, i) => (
                <li
                  key={`${d.bib}-${i}`}
                  className="flex items-baseline justify-between gap-3 border-b border-[#1f2a37] py-3"
                >
                  <span className="text-[34px] font-semibold leading-[42px] tabular-nums text-[#e5e7eb]">{d.bib}</span>
                  <span className="text-[22px] leading-[30px] text-[#9da4ae]">in {took(d.tookS)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <footer className="flex items-center gap-5 rounded-16 bg-[#fdb022] px-7 py-4 text-[#0d121c]">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 flex-none items-center justify-center rounded-full bg-[#0d121c] text-[30px] font-bold leading-[30px] text-[#fdb022]"
          >
            ?
          </span>
          <div>
            <p className="text-[32px] font-semibold leading-10">Lost your pass or need any other help? Go to the Support desk</p>
            <p lang="hi" className="text-[26px] font-medium leading-[34px]">
              पास खो गया या कोई और मदद चाहिए? सपोर्ट डेस्क पर जाये
            </p>
          </div>
        </footer>
      </div>

      {!full && (
        <button
          type="button"
          onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
          className="absolute right-3 top-3 rounded-8 bg-white/10 px-3 py-2 text-14 text-white/80 hover:bg-white/20"
        >
          Full screen
        </button>
      )}
      {lostSince !== null && now - lostSince > 15_000 && (
        <p className="absolute bottom-3 left-3 rounded-8 bg-[#b42318] px-3 py-1.5 text-14 text-white">
          No connection: the board isn&apos;t updating
        </p>
      )}
    </div>
  );
}
