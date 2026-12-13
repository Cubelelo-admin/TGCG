"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { LabelFace } from "@/lib/label-face";
import A6Label from "../../../admin/(protected)/labels/A6Label";

/**
 * Inbound step 2: a stock box label as the print station prints it (the real A6Label), drawn at 70 % on the phone.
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
    <div className="h-[403px] w-[269px] overflow-hidden rounded-8 border border-line bg-white">
      <div className="origin-top-left scale-[0.7]">
        {qr ? <A6Label label={{ code, title: face.hero.join(" "), lines: face.foot, face, qr }} /> : <div className="h-[6in] w-[4in]" />}
      </div>
    </div>
  );
}
