"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { LabelFace } from "@/lib/label-face";
import WideLabel from "../../../admin/(protected)/labels/WideLabel";

/**
 * Inbound step 2: a stock box label as the print station prints it (the real WideLabel, landscape), drawn at 55 % on the phone.
 * Its QR carries the practice code, not the box code, so the screen can't be scanned at a real station (choice R).
 */
export default function PracticeLabel({ code, face, qrText }: { code: string; face: LabelFace; qrText: string }) {
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(qrText, { margin: 1, width: 480 })
      .then((url) => {
        if (live) setQr(url);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [qrText]);
  return (
    <div className="h-[211px] w-[317px] overflow-hidden rounded-8 border border-line bg-white">
      <div className="origin-top-left scale-[0.55]">
        {qr ? <WideLabel label={{ code, title: face.hero.join(" "), lines: face.foot, face, qr }} /> : <div className="h-[4in] w-[6in]" />}
      </div>
    </div>
  );
}
