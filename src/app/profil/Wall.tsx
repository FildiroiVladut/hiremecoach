import type { Results } from "@/lib/results";

/**
 * "The wall": one tile per skill, filled from the bottom to its evidence level.
 * A bone corner marks a skill the person rated lower than the evidence shows.
 */
export function Wall({ skills }: { skills: Results["skills"] }) {
  if (!skills.length) return null;
  return (
    <section aria-label="Skilluri, notate pe dovezi">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label m-0 mb-2">02 — Skilluri, notate pe dovezi</p>
          <h2 className="m-0 text-[clamp(2.4rem,4vw,3.8rem)]">Zidul.</h2>
        </div>
        <p className="label m-0 max-w-xs text-right !text-[9px]">
          Umplerea = nivelul pe dovezi, 1-10. Un colț deschis: tu te-ai notat mai jos decât arată dovezile.
        </p>
      </div>
      <ul className="m-0 grid list-none grid-cols-2 gap-[3px] p-0 md:grid-cols-3 xl:grid-cols-4">
        {skills.map((s, i) => (
          <li
            key={s.name}
            tabIndex={0}
            aria-label={`${s.shown}: ${s.level} din 10. ${s.evidence}${s.selfRating ? `. Tu ai zis ${s.selfRating}/5` : ""}${s.tag ? `. ${s.tag}` : ""}`}
            className="group relative flex min-h-44 flex-col overflow-hidden bg-[#1a1918] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bone"
          >
            {/* The meter on top, the name under it: the level line never crosses the label (C6). */}
            <div className="relative min-h-24 flex-1">
              <div className="wall-fill absolute inset-x-0 bottom-0 bg-[#2b2a27]" style={{ height: `${s.level * 10}%`, animationDelay: `${i * 40}ms` }}>
                <span className="absolute inset-x-0 top-0 h-[3px] bg-bone" />
              </div>
              <span className="display relative block p-4 pb-0 text-5xl tabular-nums">{s.level}</span>
            </div>
            {s.tag === "Subevaluat" && <span aria-hidden="true" className="absolute top-0 right-0 size-0 border-t-[22px] border-l-[22px] border-t-bone border-l-transparent" />}
            <div className="relative min-w-0 border-t border-[#2b2a27] px-4 pt-2 pb-4">
              {s.tag === "Supraevaluat" && <p className="label m-0 mb-1 !text-[9px] !text-bone">Supraevaluat</p>}
              <p className="display m-0 text-xl leading-none [overflow-wrap:anywhere]" title={s.shown !== s.name ? s.name : undefined}>{s.shown}</p>
              <p className="m-0 mt-1 truncate font-mono text-[9px] text-muted group-hover:hidden group-focus-visible:hidden">{s.evidence}</p>
            </div>
            {/* The whole proof, and what the person said, on hover or focus. */}
            <div className="absolute inset-0 hidden flex-col justify-end gap-2 bg-[#121211] p-4 group-hover:flex group-focus-visible:flex" aria-hidden="true">
              <p className="display m-0 text-lg leading-none" title={s.shown !== s.name ? s.name : undefined}>{s.shown}</p>
              <p className="m-0 font-mono text-[10px] leading-relaxed text-body">{s.evidence}</p>
              <p className="label m-0 !text-[9px]">
                {s.selfRating ? `Tu ai zis ${s.selfRating}/5` : "Nu te-ai notat"}
                {s.tag ? ` · ${s.tag}` : ""}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
