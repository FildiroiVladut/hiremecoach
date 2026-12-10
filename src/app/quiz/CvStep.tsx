"use client";

import { useState } from "react";
import type { CvImport } from "@/lib/cv/rules";
import { applyCvImport, hasExperiences, type Draft } from "./draft";

const MAX_BYTES = 4 * 1024 * 1024;
const MIN_READING_MS = 900;
const ACCEPT = ".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain";

const SOURCE_LABEL: Record<string, string> = {
  europass: "Șablon Europass",
  linkedin: "Export LinkedIn",
  generic: "Citit după reguli · verifică câmpurile marcate",
};

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** The rules engine, loaded only when a CV is read, so pdf.js doesn't weigh on the first page. */
async function readCv(input: File | string): Promise<CvImport> {
  const [{ parseCvFile, parseCvText, toCvImport }, { learned }] = await Promise.all([
    import("@/lib/cv/rules"),
    import("@/lib/cv/rules/learn"),
  ]);
  const know = { learned: learned() };
  const parsed = typeof input === "string" ? parseCvText(input, know) : await parseCvFile(input, know);
  return toCvImport(parsed);
}

/**
 * Quiz step 3: upload or paste a CV. It is read here in the browser, with
 * rules only (no AI, no server); what was found goes onto editable cards.
 */
export function CvStep({ draft, onApply, onSkip }: { draft: Draft; onApply: (next: Draft) => void; onSkip: () => void }) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ data: CvImport; pdf: { name: string; base64: string } | null; name: string } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");

  async function read(input: File | string) {
    if (typeof input !== "string") {
      if (input.size > MAX_BYTES) return setError("Fișierul trebuie să aibă sub 4 MB.");
      if (!/\.(pdf|docx|txt)$/i.test(input.name)) return setError("Încarcă un PDF, un document Word (.docx) sau un fișier text.");
    }
    setError(null);
    setFound(null);
    setReading(true);
    const started = Date.now();
    try {
      const data = await readCv(input);
      const pdf = typeof input !== "string" && /\.pdf$/i.test(input.name) ? { name: input.name, base64: await readBase64(input) } : null;
      await new Promise((r) => setTimeout(r, Math.max(0, MIN_READING_MS - (Date.now() - started))));
      if (data.scanned) {
        setError("PDF-ul e o poză scanată, fără text de citit. Completează experiențele de mână; ți-am deschis un card gol.");
        onApply({ ...draft, cv: pdf ? { ...draft.cv, pdfName: pdf.name, pdfBase64: pdf.base64 } : draft.cv });
        return;
      }
      if (!data.experiences.length && !data.skills.length) {
        return setError("N-am recunoscut experiențe în CV. Completează-le de mână sau verifică dacă perioadele apar ca „2020 – 2022”.");
      }
      setFound({ data, pdf, name: typeof input === "string" ? "textul lipit" : input.name });
      setPasting(false);
    } catch (e) {
      console.error("cv read failed", e);
      setError("Nu am putut deschide fișierul. Încearcă alt format sau lipește textul.");
    } finally {
      setReading(false);
    }
  }

  function apply(mode: "replace" | "add") {
    if (!found) return;
    onApply(applyCvImport(draft, found.data, mode, found.pdf));
    setFound(null);
    setPasted("");
  }

  const data = found?.data;
  const asks = hasExperiences(draft);
  const unsure = data?.experiences.filter((e) => e.check && Object.values(e.check).some((f) => f.confidence < 0.8)).length ?? 0;

  return (
    <div className="flex flex-col gap-5">
      {reading ? (
        <section role="status" className="neu flex min-h-[260px] flex-col items-start justify-end gap-3 p-8">
          <p className="display m-0 text-[clamp(3rem,8vw,5.5rem)]">
            Citim CV-ul<span className="animate-pulse">_</span>
          </p>
          <p className="caption m-0">Titluri, perioade, firme · totul în browserul tău, fără AI</p>
        </section>
      ) : !data ? (
        <section className="neu flex flex-col gap-5 p-6">
          <label className="group flex min-h-[200px] cursor-pointer flex-col items-start justify-end gap-3 p-6 shadow-[inset_0_0_0_1px_var(--color-line)] transition-shadow hover:shadow-[inset_0_0_0_1px_var(--color-bone)]">
            <span className="display text-[clamp(2.2rem,6vw,4rem)]">Încarcă CV-ul</span>
            <span className="caption">PDF, Word (.docx) sau text · sub 4 MB · rămâne în browser</span>
            <input
              type="file"
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) read(f);
                e.target.value = "";
              }}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn" onClick={() => setPasting((p) => !p)}>
              {pasting ? "Ascunde" : "Lipește textul"}
            </button>
            <button type="button" className="btn" onClick={onSkip}>
              N-am CV · completez de mână
            </button>
          </div>
          {pasting && (
            <div className="flex flex-col gap-2">
              <label className="label">
                Textul CV-ului
                <textarea className="field" rows={7} value={pasted} onChange={(e) => setPasted(e.target.value)} />
              </label>
              <button type="button" className="btn self-start" disabled={!pasted.trim()} onClick={() => read(pasted)}>
                Citește textul
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="neu flex flex-col gap-4 p-6">
          <p className="caption m-0">{SOURCE_LABEL[data.source]}</p>
          <p className="display m-0 text-[clamp(2rem,5vw,3.4rem)]">
            {String(data.experiences.length).padStart(2, "0")} {data.experiences.length === 1 ? "experiență" : "experiențe"} ·{" "}
            {String(data.skills.length).padStart(2, "0")} skilluri
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-body">
            {data.experiences.map((e, i) => (
              <li key={i} className="flex flex-wrap gap-x-2">
                <span className="caption w-8 shrink-0 pt-0.5">{String(i + 1).padStart(2, "0")}</span>
                <span className="text-ink">{e.role || "Post de ales"}</span>
                {e.organization && <span>· {e.organization}</span>}
                <span className="text-muted">
                  · {e.startYear || "?"}
                  {e.ongoing ? " – prezent" : e.endYear && e.endYear !== e.startYear ? ` – ${e.endYear}` : ""}
                </span>
              </li>
            ))}
          </ul>
          {data.notes.map((n) => (
            <p key={n} className="m-0 bg-warn-soft px-4 py-2 text-sm text-warn-ink">
              {n}
            </p>
          ))}
          <p className="m-0 text-[13px] text-muted">
            Din {found!.name}. {unsure ? `${unsure} ${unsure === 1 ? "card are" : "carduri au"} câmpuri de verificat sau întrebări. ` : ""}
            Cât ți-a plăcut fiecare experiență nu scrie în CV, așa că alegi tu.
          </p>
          <div className="flex flex-wrap gap-3">
            {asks ? (
              <>
                <button type="button" className="btn-primary" onClick={() => apply("add")}>
                  Adaugă la ce am scris <span aria-hidden="true" className="arrow">→</span>
                </button>
                <button type="button" className="btn" onClick={() => apply("replace")}>
                  Înlocuiește experiențele
                </button>
              </>
            ) : (
              <button type="button" className="btn-primary" onClick={() => apply("replace")}>
                Verifică experiențele <span aria-hidden="true" className="arrow">→</span>
              </button>
            )}
            <button type="button" className="btn" onClick={() => setFound(null)}>
              Alt CV
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="m-0 bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
