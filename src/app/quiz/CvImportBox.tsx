"use client";

import { useState, useTransition } from "react";
import { importCv } from "@/app/actions";
import type { CvImport } from "@/lib/cv/parse";
import { applyCvImport, hasExperiences, type Draft } from "./draft";

const MAX_BYTES = 4 * 1024 * 1024;

const readBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** Quiz step 2: upload or paste a CV, see what was found, then fill the fields with it. */
export function CvImportBox({ draft, onApply }: { draft: Draft; onApply: (next: Draft) => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ data: CvImport; pdf: { name: string; base64: string } | null } | null>(null);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");

  function read(file: File | null, text = "") {
    if (file && file.size > MAX_BYTES) return setError("Fișierul trebuie să aibă sub 4 MB.");
    setError(null);
    setFound(null);
    start(async () => {
      const form = new FormData();
      if (file) form.set("file", file);
      form.set("text", text);
      try {
        const result = await importCv(form);
        if ("error" in result) return setError(result.error);
        const isPdf = file && /\.pdf$/i.test(file.name);
        setFound({ data: result.ok, pdf: isPdf ? { name: file.name, base64: await readBase64(file) } : null });
        setPasting(false);
      } catch {
        setError("Citirea CV-ului nu a mers. Încearcă din nou.");
      }
    });
  }

  function apply(mode: "replace" | "add") {
    if (!found) return;
    onApply(applyCvImport(draft, found.data, mode, found.pdf));
    setFound(null);
    setPasted("");
  }

  const { data } = found ?? {};
  const asks = hasExperiences(draft);

  return (
    <section aria-label="Completează din CV" className="neu-in flex flex-col gap-3 rounded-none p-5">
      {!data ? (
        <>
          <div>
            <p className="m-0 font-semibold text-ink">Ai un CV? Completăm noi câmpurile</p>
            <p className="m-0 mt-1 text-sm text-body">
              Citim experiențele, perioadele, rezultatele și skillurile. Tu verifici, modifici ce nu e bine și adaugi ce lipsește.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className={`btn cursor-pointer ${pending ? "pointer-events-none opacity-60" : ""}`}>
              {pending ? "Citim CV-ul…" : "Încarcă CV-ul"}
              <input
                type="file"
                accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                className="sr-only"
                disabled={pending}
                onChange={(e) => {
                  read(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>
            <button type="button" className="min-h-11 cursor-pointer border-0 bg-transparent px-2 text-sm text-accent underline" onClick={() => setPasting((p) => !p)}>
              {pasting ? "Ascunde" : "sau lipește textul"}
            </button>
            <span className="text-[13px] text-muted">PDF, Word (.docx) sau text · sub 4 MB</span>
          </div>
          {pasting && (
            <div className="flex flex-col gap-2">
              <label className="label">
                Textul CV-ului
                <textarea className="field" rows={6} value={pasted} onChange={(e) => setPasted(e.target.value)} />
              </label>
              <button type="button" className="btn self-start" disabled={pending || !pasted.trim()} onClick={() => read(null, pasted)}>
                {pending ? "Citim…" : "Citește textul"}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="m-0 font-semibold text-ink">
            Am găsit {data.experiences.length} {data.experiences.length === 1 ? "experiență" : "experiențe"} și {data.skills.length} skilluri
          </p>
          {data.experiences.length > 0 && (
            <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-body">
              {data.experiences.map((e, i) => (
                <li key={i}>
                  {e.role}
                  {e.organization ? ` · ${e.organization}` : ""} · {e.startYear || "?"}
                  {e.ongoing ? " – prezent" : e.endYear && e.endYear !== e.startYear ? ` – ${e.endYear}` : ""}
                </li>
              ))}
            </ul>
          )}
          {data.skills.length > 0 && <p className="m-0 text-sm text-body">Skilluri: {data.skills.map((s) => s.name).join(", ")}</p>}
          {data.notes.map((n) => (
            <p key={n} className="m-0 rounded-none bg-warn-soft px-4 py-2 text-sm text-ink">
              {n}
            </p>
          ))}
          <p className="m-0 text-[13px] text-muted">
            {data.by === "demo" ? "Citit fără AI, după titluri și perioade: verifică fiecare câmp. " : ""}
            Cât ți-a plăcut fiecare experiență nu scrie în CV, așa că alegi tu.
          </p>
          <div className="flex flex-wrap gap-3">
            {asks ? (
              <>
                <button type="button" className="btn-primary" onClick={() => apply("add")}>
                  Adaugă la ce am scris
                </button>
                <button type="button" className="btn" onClick={() => apply("replace")}>
                  Înlocuiește experiențele
                </button>
              </>
            ) : (
              <button type="button" className="btn-primary" onClick={() => apply("replace")}>
                Completează câmpurile
              </button>
            )}
            <button type="button" className="min-h-11 cursor-pointer border-0 bg-transparent px-2 text-sm text-body" onClick={() => setFound(null)}>
              Renunță
            </button>
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="m-0 rounded-none bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
