"use client";

import { useState } from "react";
import { Button, Card, EmptyState, Icon, SearchInput, SegmentedControl } from "@/components/ds";
import type { SupportRunner } from "@/lib/support-shared";
import { ResultBanner, type Banner as ResultBannerState } from "../ScanInput";
import { postExpo } from "../expo-client";
import RemarksList from "./RemarksList";
import SupportRunnerCard from "./SupportRunnerCard";
import CorpHeroes from "./CorpHeroes";

type Tab = "remarks" | "search";

/**
 * The support desk (0051; the exceptions desk before): desk remarks (choice P), kit changes on the runner (choice I),
 * open orders cancelled, kits handed over without a scan, and the SUPERHERO BIBs on corporate orders (choice L).
 * Admins and super users (choice M). isAdmin false: mobiles masked by the server, no Registrations link.
 */
export default function ExceptionsDesk({ eventId, isAdmin = true }: { eventId: string; isAdmin?: boolean }) {
  const [tab, setTab] = useState<Tab>("remarks");
  const [term, setTerm] = useState("");
  const [runners, setRunners] = useState<SupportRunner[] | null>(null);
  const [banner, setBanner] = useState<ResultBannerState>(null);
  const [busy, setBusy] = useState(false);

  const show = (ok: boolean, text: string) => setBanner({ ok, text });

  async function search(t = term) {
    if (t.trim().length < 2) return;
    setBusy(true);
    const res = await postExpo<{ runners?: SupportRunner[] }>({ action: "support-search", eventId, term: t.trim() });
    setBusy(false);
    if (!res.ok) return show(false, res.message ?? "Search failed");
    setRunners(res.runners ?? []);
  }

  return (
    <div className="space-y-4">
      <SegmentedControl
        ariaLabel="Support desk"
        size="md"
        options={[
          { value: "remarks", label: "Remarks" },
          { value: "search", label: "Search" },
        ]}
        value={tab}
        onChange={(t) => {
          setTab(t);
          setBanner(null);
        }}
      />

      <ResultBanner banner={banner} />

      {tab === "remarks" ? (
        <RemarksList eventId={eventId} isAdmin={isAdmin} onBanner={show} />
      ) : (
        <>
          <Card>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setBanner(null);
                void search();
              }}
              className="flex flex-wrap gap-2"
            >
              <SearchInput
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                autoFocus
                placeholder="Name, mobile, BIB, pass code..."
                aria-label="Search runners"
                className="min-w-[220px] flex-1"
              />
              <Button variant="dark" disabled={busy || term.trim().length < 2}>
                <Icon name="search" size={16} />
                Search
              </Button>
            </form>
          </Card>

          {runners?.length === 0 && (
            <Card>
              <EmptyState title="No runner found." />
            </Card>
          )}

          {runners?.map((r) => (
            <SupportRunnerCard
              key={r.registrationId}
              eventId={eventId}
              runner={r}
              isAdmin={isAdmin}
              onDone={(ok, message) => {
                show(ok, message);
                void search();
              }}
            />
          ))}

          <CorpHeroes eventId={eventId} onBanner={show} />
        </>
      )}
    </div>
  );
}
