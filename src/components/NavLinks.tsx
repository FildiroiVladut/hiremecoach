"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/quiz", label: "Quiz" },
  { href: "/profil", label: "Profil" },
  { href: "/surse", label: "Surse" },
  { href: "/joburi", label: "Joburi" },
  { href: "/aplicari", label: "Aplicări" },
  { href: "/setari", label: "Setări" },
];

/** Rendered without the active state while the path streams in (dynamic routes). */
export function NavLinks() {
  return <Links pathname={usePathname()} />;
}

export function NavLinksFallback() {
  return <Links pathname="" />;
}

function Links({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="Principal" className="flex flex-wrap items-center gap-1 font-mono text-[11px] uppercase tracking-[0.16em]">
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
          </Link>
        );
      })}
    </nav>
  );
}
