"use client";

import { useState } from "react";
import { ResultBanner, type Banner } from "./ScanInput";
import CorpHeroes from "./CorpHeroes";

/**
 * Corporate SUPERHERO BIBs on the Kit page (10 Dec, docs/expo-page-design.md section 8.1: it left the support desk with
 * the expo flow). Its own result banner, as the support desk gave it one.
 */
export default function CorpHeroesCard({ eventId }: { eventId: string }) {
  const [banner, setBanner] = useState<Banner>(null);
  return (
    <div className="flex flex-col gap-3">
      <ResultBanner banner={banner} onDismiss={() => setBanner(null)} />
      <CorpHeroes eventId={eventId} onBanner={(ok, text) => setBanner({ ok, text })} />
    </div>
  );
}
