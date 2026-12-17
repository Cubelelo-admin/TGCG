"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Icon } from "@/components/ds";
import { useBarcodeCamera } from "./useBarcodeCamera";

/*
 * The phone camera, under the scan field that opened it (ScanInput's camera button). It was full screen until 17 Dec,
 * which hid the very screen it scans for: now the step's words, its list and each scan's answer stay in view. It keeps
 * reading until Close, so a run of scans (a zone, then each box) needs no tap between them; a code held in view counts
 * once (holdRepeats). The detection lives in useBarcodeCamera, shared with the picker's task camera.
 */

export default function CameraScanner({
  title,
  onDetect,
  onClose,
  answer = null,
}: {
  /** The scan field's label: names the camera for screen readers. */
  title: string;
  /** Called with each code read; the next is read once it has finished. */
  onDetect: (value: string) => void | Promise<void>;
  onClose: () => void;
  /** The last scan's answer, on the camera's bottom edge (the packing screen: it stays in view with the camera). */
  answer?: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [last, setLast] = useState<string | null>(null);
  const { starting, error } = useBarcodeCamera(
    videoRef,
    async (value) => {
      setLast(value);
      await onDetect(value);
    },
    { holdRepeats: true }
  );

  // A field near the bottom of the screen: bring the camera into view.
  useEffect(() => {
    boxRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  return (
    <div
      ref={boxRef}
      role="region"
      aria-label={`${title}: camera`}
      // 17 Dec: low enough that the screen around it fits a phone with the camera open (a code needs no taller view).
      className="relative mt-2 h-[22dvh] max-h-[240px] min-h-[160px] overflow-hidden rounded-12 bg-black text-white"
    >
      <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" />
      {!error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center pt-10">
          <div className="h-[58%] w-[72%] max-w-[300px] rounded-12 border-4 border-white/90" />
        </div>
      )}
      {starting && !error && (
        <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 pt-10 text-center text-16">Starting camera…</p>
      )}
      <div className="absolute inset-x-0 top-0 flex items-center gap-3 bg-black/60 py-1.5 pl-3 pr-1.5">
        <p className="min-w-0 flex-1 truncate text-14">
          {last ? (
            <>
              Scanned <span className="font-mono font-semibold">{last}</span>
            </>
          ) : (
            "Hold the code inside the frame"
          )}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-8 bg-white/20 px-3 text-14 font-medium hover:bg-white/30"
        >
          <Icon name="close" size={18} />
          Close
        </button>
      </div>
      {answer && !error && <div className="absolute inset-x-2 bottom-2">{answer}</div>}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black p-4 text-center">
          <Icon name="warning" size={28} className="text-[#FDB022]" />
          <p className="max-w-sm text-14">{error}</p>
          <Button variant="outline" onClick={onClose} className="h-11! px-5!">
            Type it instead
          </Button>
        </div>
      )}
    </div>
  );
}
