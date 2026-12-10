"use client";

import type { ExperienceKind } from "@/lib/quiz/schema";
import type { DraftExperience, DraftIssue } from "./draft";

export const KIND_LABELS: Record<ExperienceKind, string> = {
  job: "Job",
  freelance: "Freelance",
  stagiu: "Stagiu",
  proiect: "Proiect personal",
  voluntariat: "Voluntariat",
  curs: "Curs / studii",
  altceva: "Altceva",
};

const SURE = 0.8;

/** Which tile of the Spec sheet a question sends the person to. */
export type FocusField = "period" | "description" | null;

/** The collapsed card. */
export function ExperienceRow({ exp, onOpen }: { exp: DraftExperience; onOpen: () => void }) {
  const open = exp.check ? Object.values(exp.check).filter((f) => f && f.confidence < SURE).length : 0;
  return (
    <section className="neu flex flex-wrap items-center justify-between gap-3 px-6 py-4">
      <div>
        <p className="m-0 font-semibold text-ink">
          {KIND_LABELS[exp.kind]} · {exp.role || "Post de ales"}
          {exp.organization && <span className="font-normal text-body"> · {exp.organization}</span>}
        </p>
        <p className="m-0 mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          {exp.startYear || "?"}
          {exp.ongoing ? " – prezent" : exp.endYear && exp.endYear !== exp.startYear ? ` – ${exp.endYear}` : ""} · {exp.enjoyment ? `plăcere ${exp.enjoyment}/5` : "plăcere nespusă"}
          {exp.fromCv && <span className="chip bg-accent-soft text-ink">{open ? `din CV · ${open} de verificat` : "din CV"}</span>}
        </p>
      </div>
      <button type="button" className="btn" onClick={onOpen}>
        Editează
      </button>
    </section>
  );
}

/** Questions about the history read from the CV: gaps, overlaps, entries with nothing about what was done. */
export function HistoryIssues({
  issues,
  experiences,
  onFocus,
  onDismiss,
}: {
  issues: DraftIssue[];
  experiences: DraftExperience[];
  onFocus: (id: string, field: FocusField) => void;
  onDismiss: (issue: DraftIssue) => void;
}) {
  const byId = new Map(experiences.map((e) => [e.id, e]));
  const name = (id: string) => byId.get(id)?.role || byId.get(id)?.organization || "experiența fără titlu";
  // Gaps show on the timeline (step "Profil complet").
  const open = issues.filter((i) =>
    i.type === "gap" ? false : i.type === "overlap" ? byId.has(i.a) && byId.has(i.b) : byId.has(i.id) && !byId.get(i.id)!.description.trim(),
  );
  if (!open.length) return null;
  return (
    <section aria-label="Întrebări despre istoric" className="flex flex-col gap-2">
      <p className="caption m-0">Întrebări despre istoric</p>
      {open.map((issue) => (
        <div key={JSON.stringify(issue)} className="neu-in flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-ink">
          {issue.type === "overlap" && (
            <>
              <span>
                Au fost în același timp „{name(issue.a)}” și „{name(issue.b)}”?
              </span>
              <span className="flex flex-wrap gap-2">
                <button type="button" className="chip" onClick={() => onDismiss(issue)}>
                  Da
                </button>
                <button type="button" className="chip" onClick={() => onFocus(issue.b, "period")}>
                  Corectez datele
                </button>
              </span>
            </>
          )}
          {issue.type === "no-summary" && (
            <>
              <span>Spune într-o propoziție ce ai făcut la „{name(issue.id)}”.</span>
              <button type="button" className="chip" onClick={() => onFocus(issue.id, "description")}>
                Scriu acum
              </button>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
