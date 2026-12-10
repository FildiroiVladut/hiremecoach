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
    <nav aria-label="Principal" className="flex flex-wrap items-center gap-1.5 text-[13.5px]">
      {LINKS.map((l) => {
        const active = pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`rounded-full px-3.5 py-2 no-underline transition-colors ${active ? "bg-white/10 text-white hover:text-white" : "text-muted hover:bg-white/5 hover:text-white"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
