"use client";

import { useTransition } from "react";
import { groupRoles } from "@/app/actions";

/** A busy year: group its roles under the lead (the tailored CV follows), or keep them apart. Either answer closes the item. */
export function GroupChoice({ group }: { group: { year: number; lead: string; members: string[] } }) {
  const [pending, start] = useTransition();
  const pick = (choice: "group" | "separate") => start(() => groupRoles({ ...group, choice }));
  return (
    <div className="col-start-2 flex flex-wrap gap-2 justify-self-start md:col-start-auto md:justify-self-end" aria-busy={pending}>
      <button type="button" className="chip !bg-bone !text-[#0a0a0a]" disabled={pending} onClick={() => pick("group")}>
        Da, grupează
      </button>
      <button type="button" className="chip" disabled={pending} onClick={() => pick("separate")}>
        Le las separat
      </button>
    </div>
  );
}
