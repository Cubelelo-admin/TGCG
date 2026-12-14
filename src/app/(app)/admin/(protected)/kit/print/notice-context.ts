"use client";

import { createContext } from "react";

/**
 * The volunteer app's notices (14 Dec): print news for the bell in the /v header and the toast under it. Its own file
 * so inventory-client (usePrintJobs) can post to it without importing PrintNotices.tsx (which imports inventory-client).
 * Outside the provider (the admin pages) the context is null: nothing is posted, printers are picked on PrintPicker.
 */

export interface Notice {
  id: number;
  tone: "done" | "warn";
  title: string;
  text?: string;
  /** When it came (Date.now()). */
  at: number;
}

export interface NoticeApi {
  /** Unread notices, newest first. */
  notices: Notice[];
  push: (notice: Omit<Notice, "id" | "at">) => void;
  /** Marks every notice read: they leave the bell. */
  clear: () => void;
  /** The printer to print on: the saved one, or the one picked now in the pop-up; null = closed without a pick. */
  ensurePrinter: () => Promise<string | null>;
  /** Opens the printer pop-up to change the saved printer. */
  choosePrinter: () => void;
}

export const NoticeContext = createContext<NoticeApi | null>(null);
