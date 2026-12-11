"use client";

import type { JobScope } from "@/lib/jobs/sources/types";

/** Countries offered for "Abroad": the ones Adzuna, Jooble and EURES cover well. */
export const ABROAD_COUNTRIES: [string, string][] = [
  ["de", "Germania"], ["at", "Austria"], ["nl", "Olanda"], ["gb", "Marea Britanie"], ["it", "Italia"], ["fr", "Franța"], ["es", "Spania"], ["be", "Belgia"], ["ch", "Elveția"], ["pl", "Polonia"],
];

const chip = (on: boolean) =>
  `min-h-9 px-3 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors ${on ? "bg-bone text-[#0a0a0a]" : "border border-line text-muted hover:text-ink"}`;

/** Romania (always on), Remote for a foreign company, Abroad + countries. */
export function ScopeChips({ scope, onChange }: { scope: JobScope; onChange: (next: JobScope) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Unde cauți">
        {/* Not a choice: a plain label, so it doesn't read as a stuck button (C2). */}
        <span className="flex min-h-9 items-center border border-dashed border-line px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-body">România · mereu inclus</span>
        <button type="button" className={chip(scope.remote)} aria-pressed={scope.remote} onClick={() => onChange({ ...scope, remote: !scope.remote })}>
          Remote, firmă din afară
        </button>
        <button type="button" className={chip(scope.abroad)} aria-pressed={scope.abroad} onClick={() => onChange({ ...scope, abroad: !scope.abroad })}>
          În străinătate
        </button>
      </div>
      {scope.abroad && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Țări">
          {ABROAD_COUNTRIES.map(([code, name]) => {
            const on = scope.countries.includes(code);
            return (
              <button
                key={code}
                type="button"
                aria-pressed={on}
                className={`${chip(on)} min-h-8 !text-[10px]`}
                onClick={() => onChange({ ...scope, countries: on ? scope.countries.filter((c) => c !== code) : [...scope.countries, code] })}
              >
                {name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
