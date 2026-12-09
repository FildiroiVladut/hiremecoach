"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/quiz", label: "Quiz" },
  { href: "/profil", label: "Profil" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav aria-label="Principal" className="flex flex-wrap items-center gap-5 text-sm">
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
      <span className="text-muted" title="Vine în etapa 2">
        Aplicări <span className="chip neu-in-sm ml-1 text-[11px] font-medium text-muted">în curând</span>
      </span>
    </nav>
  );
}
