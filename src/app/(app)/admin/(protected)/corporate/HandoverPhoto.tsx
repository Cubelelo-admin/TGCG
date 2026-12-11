"use client";

import { useEffect, useState } from "react";
import { Button, Icon, Modal } from "@/components/ds";
import { postKit } from "../kit/ScanInput";

/** Opens the private handover photo through a 10-minute signed URL (the support desk's runner card uses it). */
export function HandoverPhotoButton({ handoverId, label = "Photo" }: { handoverId: string; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setBusy(true);
    setError(null);
    const res = await postKit<{ url?: string }>({ action: "handover-photo-url", handoverId });
    setBusy(false);
    if (res.ok && res.url) setUrl(res.url);
    else setError(res.message ?? "Could not open the photo");
  }

  return (
    <>
      <Button size="sm" onClick={show} disabled={busy}>
        <Icon name="image" size={14} />
        {label}
      </Button>
      {error && <span className="text-12 font-medium text-on-tint-orange">{error}</span>}
      <Modal open={!!url} onClose={() => setUrl(null)} title="Handover photo" icon="image" width={720}>
        {url && (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket
          <img src={url} alt="Receiver with the boxes at handover" className="mx-auto max-h-[70vh] rounded-8" />
        )}
      </Modal>
    </>
  );
}

/** Choice J: the photo in the Handovers panel, asked for when it mounts (key it on the part); a click opens it full size. */
export function HandoverPhotoInline({ handoverId }: { handoverId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [big, setBig] = useState(false);

  useEffect(() => {
    let live = true;
    void postKit<{ url?: string }>({ action: "handover-photo-url", handoverId }).then((res) => {
      if (!live) return;
      if (res.ok && res.url) setUrl(res.url);
      else setError(res.message ?? "Could not open the photo");
    });
    return () => {
      live = false;
    };
  }, [handoverId]);

  if (!url) {
    return (
      <div className="flex h-[200px] items-center justify-center rounded-8 bg-surface-tertiary px-4 text-center text-14 text-ink-tertiary">
        {error ?? "Loading the photo…"}
      </div>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setBig(true)} className="block w-full overflow-hidden rounded-8" aria-label="Open the photo full size">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket */}
        <img src={url} alt="Receiver with the boxes at handover" className="h-[200px] w-full object-cover" />
      </button>
      <Modal open={big} onClose={() => setBig(false)} title="Handover photo" icon="image" width={720}>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from a private bucket */}
        <img src={url} alt="Receiver with the boxes at handover" className="mx-auto max-h-[70vh] rounded-8" />
      </Modal>
    </>
  );
}
