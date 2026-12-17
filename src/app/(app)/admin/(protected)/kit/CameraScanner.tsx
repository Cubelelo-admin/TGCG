"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Icon } from "@/components/ds";
import { useBarcodeCamera } from "./useBarcodeCamera";
import type { ScanVerdict } from "./sound";

/*
 * The phone camera, full screen, opened by a scan field's camera button (ScanInput). 17 Dec: it was full screen and
 * hid the screen it scans for, then under the field and too small to aim with. Now it is full screen again with what
 * the screen needs on it: across the top what to scan now (the field's label) and, where the screen gives it, what it
 * is for (the order, how many are left); across the bottom the last code read and the screen's answer to it.
 * A code held in view counts once (holdRepeats). The detection lives in useBarcodeCamera, shared with the picker's
 * task camera. A portal into the app's .ds root (its font and accent), over the app and a Modal, under a Popover.
 */

export default function CameraScanner({
  title,
  info = null,
  onDetect,
  onClose,
  answer = null,
}: {
  /** What to scan now (the scan field's label): large across the top. */
  title: string;
  /** What the scan is for, over the title: the order, how many are left. */
  info?: ReactNode;
  /** Called with each code read; the next is read once it has finished. Its verdict marks the code; null = ignored. */
  onDetect: (value: string) => Promise<ScanVerdict | null>;
  onClose: () => void;
  /** The screen's answer to the last scan, across the bottom. */
  answer?: ReactNode;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [last, setLast] = useState<{ code: string; verdict: ScanVerdict | null } | null>(null);
  const { starting, error } = useBarcodeCamera(
    videoRef,
    async (value) => {
      setLast({ code: value, verdict: null });
      const verdict = await onDetect(value);
      setLast({ code: value, verdict });
    },
    { holdRepeats: true }
  );

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    // The page under it doesn't scroll while the camera is open.
    const html = document.documentElement;
    const overflow = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      html.style.overflow = overflow;
    };
  }, []);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`${title}: camera`} className="fixed inset-0 z-[250] flex flex-col bg-black text-white">
      <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      {!error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-[52vmin] max-h-[340px] w-[80vmin] max-w-[440px] rounded-12 border-4 border-white/90 shadow-[0_0_0_100vmax_rgba(0,0,0,0.35)]" />
        </div>
      )}
      {starting && !error && (
        <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-16">Starting camera…</p>
      )}

      {/* What to scan now, where the eye is while aiming. */}
      <div className="relative flex items-start gap-3 bg-black/70 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          {info && <div className="text-14 text-white/80">{info}</div>}
          <p className="mt-0.5 text-[22px] font-bold leading-7">{title}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-8 bg-white/20 px-3 text-14 font-medium hover:bg-white/30"
        >
          <Icon name="close" size={18} />
          Close
        </button>
      </div>

      <div className="flex-1" />

      {!error && (
        <div className="relative flex flex-col gap-2 bg-gradient-to-t from-black/80 to-transparent px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-6">
          {answer}
          <p className="flex items-center justify-center gap-1.5 text-14" aria-live="polite">
            {last ? (
              <>
                {last.verdict === true && <Icon name="checkCircle" size={18} className="text-[#47CD89]" />}
                {last.verdict === false && <Icon name="xCircle" size={18} className="text-[#F97066]" />}
                Scanned <span className="font-mono font-semibold">{last.code}</span>
              </>
            ) : (
              "Hold the code inside the frame"
            )}
          </p>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black p-6 text-center">
          <Icon name="warning" size={32} className="text-[#FDB022]" />
          <p className="max-w-sm text-16">{error}</p>
          <Button variant="outline" onClick={onClose} className="h-12! px-6!">
            Type it instead
          </Button>
        </div>
      )}
    </div>,
    document.querySelector(".ds") ?? document.body
  );
}
