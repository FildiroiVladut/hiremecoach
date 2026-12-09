import type { TailoredCv } from "@/lib/db/schema";

/** One-column, table-free CV: what ATS systems read best. */
export function CvSheet({ cv, name }: { cv: TailoredCv; name?: string }) {
  return (
    <article className="cv-sheet flex flex-col gap-4 bg-white p-8 text-[14px] leading-relaxed text-ink">
      <header>
        {name && <p className="m-0 text-xl font-bold">{name}</p>}
        <p className="m-0 text-[15px] font-semibold">{cv.headline}</p>
        {cv.summary && <p className="m-0 mt-2 text-body">{cv.summary}</p>}
      </header>
      <section>
        <h3 className="m-0 mb-2 border-b border-line pb-1 text-[13px] uppercase tracking-wide">Experiență</h3>
        {cv.experiences.map((e) => (
          <div key={e.key} className="mb-3">
            <p className="m-0 font-semibold">
              {e.title}
              {e.organization && `, ${e.organization}`}
              <span className="font-normal text-muted"> · {e.period}</span>
            </p>
            <ul className="m-0 mt-1 list-disc pl-5">
              {e.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      <section>
        <h3 className="m-0 mb-2 border-b border-line pb-1 text-[13px] uppercase tracking-wide">Skilluri</h3>
        <p className="m-0">{cv.skills.join(" · ")}</p>
      </section>
    </article>
  );
}
