"use client";

// A row of small cards; each opens its content in a pop-up (native <dialog>), so a long block (timings, checklists)
// doesn't make the page long. The content is drawn on the server and passed in. Esc, ✕ or a tap outside closes it.

import { useRef, useState } from "react";
import s from "./InfoPopups.module.css";

export type InfoPopup = {
  id: string;
  icon: string;
  title: string;
  titleHi?: string;
  text: string;
  body: React.ReactNode;
};

export default function InfoPopups({ items }: { items: InfoPopup[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<InfoPopup | null>(null);

  const show = (it: InfoPopup) => {
    setOpen(it);
    ref.current?.showModal();
  };
  const close = () => ref.current?.close();

  return (
    <>
      <ul className={s.cards}>
        {items.map((it) => (
          <li key={it.id}>
            <button type="button" className={s.card} onClick={() => show(it)} aria-haspopup="dialog">
              <span className={s.icon} aria-hidden="true">
                {it.icon}
              </span>
              <span className={s.cardText}>
                <strong>{it.title}</strong>
                {it.titleHi && <span className="hi">{it.titleHi}</span>}
                <span className={s.sub}>{it.text}</span>
              </span>
              <span className={s.open} aria-hidden="true">
                Open →
              </span>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={ref}
        className={s.dialog}
        aria-labelledby="info-popup-title"
        onClose={() => setOpen(null)}
        onClick={(ev) => {
          if (ev.target === ev.currentTarget) close(); // the backdrop
        }}
      >
        <div className={s.inner}>
          <header className={s.head}>
            <h2 id="info-popup-title">
              <span aria-hidden="true">{open?.icon}</span> {open?.title}
              {open?.titleHi && <span className="hi">{open.titleHi}</span>}
            </h2>
            <button type="button" className={s.close} onClick={close} aria-label="Close">
              ✕
            </button>
          </header>
          <div className={s.body}>{open?.body}</div>
        </div>
      </dialog>
    </>
  );
}
