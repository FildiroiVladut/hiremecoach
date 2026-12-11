"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { TailoredCv } from "@/lib/db/schema";
import { A4, paperVars, type CvStyle } from "@/lib/tailor/style";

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

/**
 * The CV Atelier's paper (r4 F3): a real A4 sheet drawn at 794 px and scaled
 * down to fit its stage; print shows it at 1:1, so the PDF is the preview.
 * `side` is the bar (left, right or none: one column); the paper's colours
 * come only from the style's --cv-* variables. Pages past the first get a
 * dashed marker on screen, and `onPages` reports how many there are.
 */
export function CvPaper({ style, side, main, onPages }: { style: CvStyle; side: ReactNode; main: ReactNode; onPages?: (n: number) => void }) {
  const fit = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ scale: 1, height: A4.height });
  const pagesRef = useRef(onPages);
  useLayoutEffect(() => {
    pagesRef.current = onPages;
  });
  useLayoutEffect(() => {
    const measure = () => {
      if (!fit.current || !sheet.current) return;
      const scale = Math.min(1, fit.current.clientWidth / A4.width);
      const height = sheet.current.offsetHeight;
      setBox((b) => (b.scale === scale && b.height === height ? b : { scale, height }));
      pagesRef.current?.(Math.max(1, Math.ceil((height - 2) / A4.height)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(fit.current!);
    ro.observe(sheet.current!);
    return () => ro.disconnect();
  }, []);
  const pages = Math.max(1, Math.ceil((box.height - 2) / A4.height));
  const bar = style.layout !== "coloana";
  return (
    <div ref={fit} className="cv-fit relative w-full" style={{ height: box.height * box.scale }}>
      <div
        ref={sheet}
        className="cv-paper cv-scale absolute top-0 left-0 grid origin-top-left shadow-[0_30px_80px_rgb(0_0_0/0.6)]"
        style={{
          ...(paperVars(style) as CSSProperties),
          width: A4.width,
          minHeight: A4.height * pages,
          transform: `scale(${box.scale})`,
          gridTemplateColumns: !bar ? "1fr" : style.layout === "dreapta" ? "1fr 30%" : "30% 1fr",
        }}
      >
        {bar && (
          <aside className={`cv-side flex min-w-0 flex-col px-[26px] py-[34px] ${style.layout === "dreapta" ? "order-2" : ""}`}>{side}</aside>
        )}
        <div className={`flex min-w-0 flex-col ${bar ? "px-[38px] py-[34px]" : "px-[56px] py-[46px]"}`}>{main}</div>
        {Array.from({ length: pages - 1 }, (_, i) => (
          <div key={i} aria-hidden="true" className="no-print pointer-events-none absolute inset-x-0 border-t border-dashed border-[#9a9ca3]" style={{ top: A4.height * (i + 1) }}>
            <span className="absolute right-2 -top-4 font-mono text-[9px] tracking-[0.14em] text-[#9a9ca3]">PAGINA {i + 2}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
