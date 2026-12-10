import type { Results } from "@/lib/results";
import { StrengthCount } from "./motion";

/**
 * The fixed card on the left: who this is in one word, their lanes, how
 * complete the profile is, where they worked, and how far the CV is from it.
 */

const INK = "#0a0a0a";
/** Lane words short enough for a 28 px bar. */
const SHORT: Record<string, string> = { software: "IT", sales: "CRM", support: "Suport" };
const SHADES = ["bg-[#0a0a0a]", "bg-[#0a0a0a]/60", "bg-[#0a0a0a]/35"];
const dateFmt = new Intl.DateTimeFormat("ro-RO", { day: "2-digit", month: "2-digit", year: "numeric" });
const yearsFmt = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 1 });

export function PlayerCard({ r, previousStrength }: { r: Results; previousStrength: number | null }) {
  const total = r.lanes.reduce((a, l) => a + l.roles, 0);
  const kitchen = r.lanes[0]?.domain === "hospitality";
  const filled = r.strength === null ? 0 : Math.round(r.strength / 10);
  return (
    <aside aria-label="Cartea ta de vizită" className="player-in flex flex-col gap-[3px] self-start lg:sticky lg:top-6">
      <div className="bg-bone p-6" style={{ color: INK }}>
        <div className="flex items-center justify-between">
          <span className="label !text-[#0a0a0a]">Profil · v{r.version}</span>
          <span className="label !text-[#0a0a0a]">{dateFmt.format(r.analysedAt).replace(/\//g, ".")}</span>
        </div>
        <p className="display m-0 mt-6 text-[3rem] leading-[0.85] !text-[#0a0a0a] [overflow-wrap:anywhere]">{r.archetype}.</p>
        <p className="m-0 mt-3 text-sm">{[r.seniority, `${yearsFmt.format(r.years)} ani`, r.city].filter(Boolean).join(" · ")}</p>
        {r.lanes.length > 0 && (
          <div className="mt-6">
            <p className="label m-0 !text-[9px] !text-[#0a0a0a]">Culoarele tale</p>
            <div className="mt-2 flex h-7 gap-[3px]" role="img" aria-label={r.lanes.map((l) => `${l.label} ${l.roles}`).join(", ")}>
              {r.lanes.slice(0, 3).map((l, i) => {
                const small = l.roles / total < 0.12;
                const word = SHORT[l.domain] ?? l.label.split(" · ").pop()!;
                return (
                  <span
                    key={l.domain}
                    title={`${l.label}: ${l.roles}`}
                    className={`flex min-w-0 items-center overflow-hidden font-mono text-[9px] uppercase text-bone ${SHADES[i]} ${small ? "justify-center px-0.5" : "px-2"}`}
                    style={{ flex: l.roles }}
                  >
                    <span className="truncate">{small ? word : `${SHORT[l.domain] ?? l.label.split(" · ")[0]} ${l.roles}`}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
        {r.strength !== null && (
          <div className="mt-6 flex items-end justify-between border-t border-[#0a0a0a]/20 pt-4">
            <div>
              <p className="label m-0 !text-[9px] !text-[#0a0a0a]">Puterea profilului</p>
              <p className="display m-0 text-6xl !text-[#0a0a0a]">
                <StrengthCount to={r.strength} from={previousStrength} />%
              </p>
            </div>
            <div className="flex h-16 items-end gap-[3px]" aria-hidden="true">
              {Array.from({ length: 10 }, (_, i) => (
                <span key={i} className={`w-2 ${i < filled ? "bg-[#0a0a0a]" : "bg-[#0a0a0a]/20"}`} style={{ height: `${30 + i * 7}%` }} />
              ))}
            </div>
          </div>
        )}
      </div>

      {r.recognitions.length > 0 && (
        <div className="bg-[#1a1918] p-5">
          <p className="label m-0 mb-3">{kitchen ? "Ai gătit în bucătării recunoscute de" : "Ai lucrat în locuri recunoscute de"}</p>
          <ul className="m-0 flex list-none flex-col gap-[3px] p-0">
            {r.recognitions.map((a) => (
              <li key={a.name} className="flex items-center justify-between gap-3 border border-line px-3 py-2">
                <span className="display text-lg">{a.name}</span>
                <span className="shrink-0 font-mono text-[9px] text-muted">{a.where}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <a href="#corecturi" className="flex items-center justify-between border-2 border-dashed border-bone p-5 no-underline hover:bg-bone/5">
        <span className="display text-2xl">CV vs realitate</span>
        <span className="display bg-bone px-3 py-1 text-2xl !text-[#0a0a0a]">{r.cvFixes.length}</span>
      </a>
    </aside>
  );
}

export function HonestPicture({ r }: { r: Results }) {
  const { lead, muted, tail } = r.honestPicture;
  return (
    <section aria-label="Imaginea sinceră">
      <p className="label m-0 mb-4">Imaginea sinceră</p>
      <p className="display m-0 text-[clamp(2.6rem,4.6vw,4.4rem)] leading-[0.95]">
        {lead} {muted && <span className="!text-muted">{muted}</span>} {tail}
      </p>
    </section>
  );
}
