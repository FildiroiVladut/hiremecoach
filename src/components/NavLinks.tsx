"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/quiz", label: "Quiz" },
  { href: "/profil", label: "Profil" },
  { href: "/surse", label: "Surse" },
  { href: "/joburi", label: "Joburi" },
  { href: "/aplicari", label: "Aplicări" },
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
    <nav aria-label="Principal" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      {LINKS.map((l) => {
        const active = pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`no-underline ${active ? "font-semibold text-ink hover:text-ink" : "text-muted hover:text-ink"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
