import Link from "next/link";
import { Suspense } from "react";
import { todayCount } from "@/lib/jobs/applications";
import { getUserId } from "@/lib/session";
import { NavLinks, NavLinksFallback } from "./NavLinks";

/** The nav, with the pipeline's "today" count as a badge (follow-ups, interviews, unsent). */
async function Nav() {
  let badge = 0;
  try {
    const userId = await getUserId();
    if (userId) badge = await todayCount(userId);
  } catch {
    badge = 0;
  }
  return <NavLinks badge={badge} />;
}

export function SiteHeader() {
  return (
    <header className="site-header sticky top-0 z-20 flex items-center justify-between gap-4 max-sm:flex-nowrap sm:flex-wrap border-b border-line bg-black/50 px-6 py-4 backdrop-blur-[14px] sm:px-10">
      <Link href="/" className="display flex items-center gap-2.5 text-[28px] no-underline hover:text-ink">
        <span aria-hidden="true" className="size-[9px] rounded-full bg-accent shadow-[0_0_14px_rgb(235_232_225/0.7)]" />
        HireMeCoach
      </Link>
      <Suspense fallback={<NavLinksFallback />}>
        <Nav />
      </Suspense>
    </header>
  );
}
