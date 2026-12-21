// "Your race-day photos" card: link to the official photographer's gallery + its QR code (scan from another screen).
// Shown on the Results, Gallery and Race ready pages when e.links.photos is set.

import Image from "next/image";
import type { EventConfig } from "@/site/content/types";
import s from "./RacePhotos.module.css";

export default function RacePhotos({ e }: { e: EventConfig }) {
  const url = e.links.photos;
  if (!url) return null;
  const qr = e.links.photosQr;
  return (
    <article className={`${s.card} reveal`} id="photos">
      <div className={s.text}>
        <span className={s.icon} aria-hidden="true">
          📸
        </span>
        <h3>Find your race-day photos</h3>
        {e.links.photosNote && (
          <p className={s.note}>
            <strong>{e.links.photosNote.en}</strong>
            <span className="hi">{e.links.photosNote.hi}</span>
          </p>
        )}
        <p className="muted">
          Find your photos from LetsRun The Great Chhattisgarh Run, taken by Wedding Gatha, the official photographer. <strong>Free to download for 1 month</strong> after the
          photos are uploaded, so save yours soon.
          <span className="hi">फ़ोटो अपलोड होने के 1 महीने तक मुफ़्त डाउनलोड करें।</span>
        </p>
        <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
          Find my photos ↗
        </a>
      </div>
      {qr && (
        <figure className={s.qr}>
          <Image src={qr} alt="QR code for the TGCG race photos gallery" width={180} height={180} />
          <figcaption className="muted">Or scan with your phone camera</figcaption>
        </figure>
      )}
    </article>
  );
}
