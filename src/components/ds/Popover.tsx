'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const noopSubscribe = () => () => {};

interface PopoverProps {
  /** Renders the trigger; call `toggle` from its onClick. */
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  /** Panel contents; call `close` to dismiss (e.g. after choosing an option). */
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  /** Panel width in px; defaults to the content's own width. */
  width?: number;
  className?: string;
  /** Start with the panel open (previews and screenshots). */
  defaultOpen?: boolean;
}

type PanelPos = { left?: number; right?: number; top?: number; bottom?: number };

const GAP = 4;
/** The panel keeps this far from the window's sides (a right-aligned panel near a phone's edge no longer spills off). */
const EDGE = 8;

/**
 * Dock floating panel: white, 1px #E5E7EB border, 8px radius, xl shadow. Closes on outside click and Esc.
 * The panel is portaled to <body> with fixed positioning so a scrolling/overflow-hidden ancestor (e.g. a
 * DataTable row) can't clip it; it opens upward when there's no room below the trigger.
 */
export function Popover({ trigger, children, align = 'left', width, className = '', defaultOpen = false }: PopoverProps) {
  const [open, setOpen] = useState(defaultOpen);
  // false during SSR and hydration, true on the client — the portal needs document.body.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Place the panel against the trigger before paint, and again on any scroll (capture catches scrolling
  // ancestors) or resize. Written straight to the panel's style: it's DOM measurement, not React state.
  useLayoutEffect(() => {
    if (!open || !mounted) return;
    const place = () => {
      const anchor = ref.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      // Never wider than the window, then slid back inside it: right-aligned ends at the trigger's right edge,
      // left-aligned starts at its left edge, unless that would cross a side.
      panel.style.maxWidth = `${vw - 2 * EDGE}px`;
      const w = panel.offsetWidth;
      const fitsBelow = anchor.bottom + GAP + panel.offsetHeight <= vh;
      const fitsAbove = anchor.top - GAP - panel.offsetHeight >= 0;
      const start = align === 'right' ? anchor.right - w : anchor.left;
      const pos: PanelPos = { left: Math.max(EDGE, Math.min(start, vw - EDGE - w)) };
      if (fitsBelow || !fitsAbove) pos.top = anchor.bottom + GAP;
      else pos.bottom = vh - anchor.top + GAP;
      for (const side of ['left', 'right', 'top', 'bottom'] as const) {
        panel.style[side] = pos[side] === undefined ? '' : `${pos[side]}px`;
      }
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, mounted, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <div ref={ref} className={`relative inline-flex ${className}`}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open &&
        mounted &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            // z above Modal/drawer (z-[200]) so a Select inside a modal still shows its options.
            className="fixed z-[300] rounded-8 border border-line-secondary bg-white shadow-dock-xl"
            style={width ? { width } : undefined}
          >
            {children(close)}
          </div>,
          document.body
        )}
    </div>
  );
}

interface MenuItemProps {
  children: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  active?: boolean;
  trailing?: ReactNode;
  danger?: boolean;
}

/** 36px menu row: padding 8/12, 4px radius, 14px text. */
export function MenuItem({ children, icon, onClick, active = false, trailing, danger = false }: MenuItemProps) {
  return (
    <button
      role="menuitem"
      type="button"
      onClick={onClick}
      className={`flex h-9 w-full items-center gap-3 rounded-4 px-3 text-left text-14 hover:bg-surface-tertiary ${
        active ? 'bg-surface-tertiary font-medium' : ''
      } ${danger ? 'text-[#D92D20]' : 'text-ink'}`}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}

export function Menu({ children }: { children: ReactNode }) {
  return (
    <div role="menu" className="flex flex-col p-1.5">
      {children}
    </div>
  );
}
