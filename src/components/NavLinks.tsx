"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSheet } from "./useSheet";

// The simple flow: CV → jobs → applications. The full quiz, profile and sources pages stay reachable by URL.
const LINKS = [
  { href: "/start", label: "CV" },
  { href: "/cauta", label: "Joburi" },
  { href: "/pipeline", label: "Aplicări" },
  { href: "/setari", label: "Setări" },
];

/** Rendered without the active state while the path streams in (dynamic routes). */
export function NavLinks({ badge = 0 }: { badge?: number }) {
  return <Links pathname={usePathname()} badge={badge} />;
}

export function NavLinksFallback() {
  return <Links pathname="" />;
}

function Links({ pathname, badge = 0 }: { pathname: string; badge?: number }) {
  const [open, setOpen] = useState(false);
  const current = LINKS.find((l) => pathname.startsWith(l.href));
  return (
    <>
      {/* Phones: one row, the page you're on and a menu (C5). */}
      <div className="flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.16em] sm:hidden">
        {current && <span className="px-2 py-2 text-ink">{current.label}</span>}
        <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)} className="relative cursor-pointer border border-line bg-transparent px-3 py-2 font-mono text-[11px] uppercase tracking-[0.16em] text-ink">
          Meniu
          {badge > 0 && <span className="absolute -top-1.5 -right-1.5 inline-flex min-w-4 items-center justify-center bg-bone px-1 text-[10px] leading-4 tracking-normal text-seam" aria-label={`, ${badge} de făcut azi`}>{badge}</span>}
        </button>
      </div>
      {open && <Menu pathname={pathname} badge={badge} onClose={() => setOpen(false)} />}
      <Row pathname={pathname} badge={badge} />
    </>
  );
}

/** The full-screen list behind "Meniu". In <body>: the header's backdrop blur would box a fixed child in. */
function Menu({ pathname, badge, onClose }: { pathname: string; badge: number; onClose: () => void }) {
  useSheet(onClose, { back: false });
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Meniu" className="fixed inset-0 z-50 flex flex-col gap-8 overflow-y-auto bg-[#0a0a0a] px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:hidden">
      <div className="flex items-center justify-between py-3">
        <span className="label">Meniu</span>
        <button ref={first} type="button" onClick={onClose} className="cursor-pointer border border-line bg-transparent px-3 py-2 font-mono text-[11px] uppercase tracking-[0.16em] text-ink">
          Închide
        </button>
      </div>
      <nav aria-label="Principal" className="flex flex-col">
        {LINKS.map((l) => {
          const active = pathname.startsWith(l.href);
          return (
            <Link key={l.href} href={l.href} onClick={onClose} aria-current={active ? "page" : undefined} className={`display flex items-baseline justify-between border-b border-line py-4 text-5xl no-underline ${active ? "text-ink" : "text-muted hover:text-ink"}`}>
              {l.label}
              {l.href === "/pipeline" && badge > 0 && <span className="font-mono text-sm tracking-normal text-bone">{badge} azi</span>}
            </Link>
          );
        })}
      </nav>
    </div>,
    document.body,
  );
}

function Row({ pathname, badge }: { pathname: string; badge: number }) {
  return (
    <nav aria-label="Principal" className="flex flex-wrap items-center gap-1 font-mono text-[11px] uppercase tracking-[0.16em] max-sm:hidden">
      {LINKS.map((l) => {
        const active = pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`px-3 py-2 no-underline transition-colors ${active ? "bg-bone text-seam hover:text-seam" : "text-muted hover:text-ink"}`}
          >
            {l.label}
            {l.href === "/pipeline" && badge > 0 && (
              <span className="ml-1.5 inline-flex min-w-4 items-center justify-center bg-bone px-1 text-[10px] leading-4 tracking-normal text-seam" aria-label={`, ${badge} de făcut azi`}>
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
