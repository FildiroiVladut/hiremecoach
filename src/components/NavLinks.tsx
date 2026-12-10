"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/quiz", label: "Quiz" },
  { href: "/profil", label: "Profil" },
  { href: "/surse", label: "Surse" },
  { href: "/jobs", label: "Joburi" },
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
