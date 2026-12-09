import Link from "next/link";
import { Suspense } from "react";
import { NavLinks, NavLinksFallback } from "./NavLinks";

export function SiteHeader() {
  return (
    <header className="site-header flex flex-wrap items-center justify-between gap-4 bg-surface px-6 py-4 shadow-[0_6px_16px_#CDD2DA] sm:px-10">
      <Link href="/" className="font-display text-xl font-bold text-ink no-underline hover:text-ink">
        HireMe<span className="text-[#4338CA]">Coach</span>
      </Link>
      <Suspense fallback={<NavLinksFallback />}>
        <NavLinks />
      </Suspense>
    </header>
  );
}
