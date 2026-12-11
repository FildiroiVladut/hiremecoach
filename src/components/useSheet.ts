"use client";

import { useEffect, useRef } from "react";

/**
 * A full-screen sheet over the page (B11): the page behind doesn't scroll,
 * Tab stays inside the sheet, and the phone's back button closes it instead of
 * leaving the quiz. One history entry serves every sheet opened in a row (the
 * Deck, then its lock-in screen, then "+ Încă o experiență"). `back: false`
 * for a sheet whose links navigate anyway (the phone menu): Esc closes it.
 */
export function useSheet(onClose: () => void, { back = true }: { back?: boolean } = {}) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const body = document.body.style;
    const overflow = body.overflow;
    body.overflow = "hidden";

    // Next.js folds pushState into its router; the URL stays the same.
    if (back && !(window.history.state as { hmcSheet?: boolean } | null)?.hmcSheet) window.history.pushState({ ...window.history.state, hmcSheet: true }, "");
    const onPop = () => close.current();
    if (back) window.addEventListener("popstate", onPop);
    const onEsc = (e: KeyboardEvent) => {
      if (!back && e.key === "Escape") close.current();
    };
    document.addEventListener("keydown", onEsc);

    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const sheets = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
      const sheet = sheets[sheets.length - 1];
      if (!sheet) return;
      const focusable = [...sheet.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !sheet.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !sheet.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onTab);

    return () => {
      body.overflow = overflow;
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("keydown", onTab);
      document.removeEventListener("keydown", onEsc);
    };
  }, [back]);
}

/** Full screen on phones (safe areas included); a dimmed, blurred page behind from 768 px. */
export const SHEET =
  "fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-[#0a0a0a] px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] md:bg-black/70 md:px-12 md:backdrop-blur-[4px]";
