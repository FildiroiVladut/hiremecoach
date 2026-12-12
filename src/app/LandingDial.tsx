"use client";

import { useRouter } from "next/navigation";
import { DomainDial } from "@/components/DomainDial";
import { AddDomain } from "@/components/AddDomain";

/** The landing's Dial: picking a field starts the quiz with it already picked. */
export function LandingDial() {
  const router = useRouter();
  return (
    <div className="flex w-full flex-col items-center gap-4">
      <DomainDial selected={[]} onToggle={(id) => router.push(`/quiz?domeniu=${id}`)} className="max-w-[300px] md:max-w-[440px]" />
      <p className="caption m-0">Alege un domeniu ca să începi</p>
      {/* W3: a field that is not on the wheel starts the quiz with its slice added and picked. */}
      <AddDomain added={0} onPick={({ field }) => router.push(`/quiz?domeniu=${field}`)} />
    </div>
  );
}
