import Link from "next/link";
import { Suspense } from "react";
import { NavLinks, NavLinksFallback } from "./NavLinks";

export function SiteHeader() {
  return (
    <header className="site-header sticky top-0 z-20 flex flex-wrap items-center justify-between gap-4 border-b border-line bg-black/50 px-6 py-4 backdrop-blur-[14px] sm:px-10">
      <Link href="/" className="display flex items-center gap-2.5 text-[28px] no-underline hover:text-ink">
        <span aria-hidden="true" className="size-[9px] rounded-full bg-accent shadow-[0_0_14px_rgb(235_232_225/0.7)]" />
        HireMeCoach
      </Link>
      <Suspense fallback={<NavLinksFallback />}>
        <NavLinks />
      </Suspense>
    </header>
  );
}
