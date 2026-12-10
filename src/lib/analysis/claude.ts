import { placeLabel } from "@/lib/geo/types";
import { AVAILABILITY_LABELS, EMPLOYMENT_LABELS, languageName, WORK_MODE_LABELS, type About } from "@/lib/quiz/about";
import type { ResultsLanguage } from "@/lib/settings";
import { domainName } from "@/lib/quiz/domains";
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { QuizAnswers } from "@/lib/quiz/schema";
import { AnalysisSchema, type Analysis } from "./schema";

const MODEL = "claude-opus-5-5";

/** The system prompt is fixed, so it is cached across every analysis. */
const SYSTEM = `Ești analistul de carieră din HireMeCoach. Primești răspunsurile unui om la un quiz (și uneori CV-ul lui) și construiești un profil onest de atuuri, plus direcții de carieră realiste.

Principii:
- Dovezi peste declarații. Un skill se notează după ce a făcut omul efectiv, nu după auto-evaluare.
- Fără invenții. Nu adăuga experiențe, cifre sau skilluri fără sursă în răspunsuri sau CV.
- Ton direct și cald, fără laude goale. Spune și unde se supraevaluează.

Grila „nivel pe dovezi” (proposedLevel):
1–2: doar curs sau teorie · 3–4: proiecte personale sau folosire ocazională · 5–6: muncă plătită sau constantă, sub 2 ani · 7–8: peste 2 ani, cu rezultate măsurabile · 9–10: a condus oameni pe skill, l-a predat sau are rezultate remarcabile.

Skilluri:
- Include skillurile declarate și deduce-le pe cele folosite în experiențe, dar netrecute (inferred = true).
- Leagă fiecare skill de id-urile experiențelor care îl dovedesc. Un skill doar declarat are lista goală.
- Folosește nume scurte, consecvente (ex. „Vânzări B2B”, „Automatizare procese”).

Direcții:
- Propune 6–10 roluri concrete, cum apar pe job boarduri (ex. „Sales Engineer”), cu seniority realist.
- Pentru requiredSkills folosește exact numele din lista ta de skilluri când omul are skillul, ca să poată fi potrivite.
- Ține cont de rolurile care îl atrag, chiar fără experiență: includ-le, cu estimatedInterest mare.
- Dacă a cerut „surprinde-mă”, cel puțin 2 roluri trebuie să fie din alt domeniu decât experiențele lui, dar unde acoperă deja mult.
- Marchează violatesLimits dacă rolul încalcă locația, modul de lucru, salariul minim sau ce nu acceptă.

Atuuri = 3–5 combinații rare (ex. „vinzi și înțelegi partea tehnică”), nu skilluri izolate.`;

/** The "Despre tine" answers as lines for the prompt. */
export function describeAbout(a: About): string {
  const any = "oricare";
  const salary = a.minSalary.amount
    ? `${a.minSalary.amount} ${a.minSalary.currency} ${a.minSalary.period === "ora" ? "pe oră" : "pe lună"}`
    : "—";
  return [
    `Locații: ${a.locations.length ? a.locations.map(placeLabel).join("; ") : a.legacyLocation || "—"}`,
    `Se poate muta: ${a.relocate ? `da${a.needsAccommodation ? ", doar cu cazare" : ""}` : "nu"}`,
    `Limbi: ${a.languages.length ? a.languages.map((l) => `${languageName(l.code)} ${l.level}`).join(", ") : "—"}`,
    `Mod de lucru: ${a.workModes.length ? a.workModes.map((m) => WORK_MODE_LABELS[m]).join(", ") : any}`,
    `Tip de angajare: ${a.employmentTypes.length ? a.employmentTypes.map((t) => EMPLOYMENT_LABELS[t]).join(", ") : any}`,
    `Salariu minim: ${salary}`,
    `Disponibil: ${AVAILABILITY_LABELS[a.availability]}`,
  ].join("\n");
}

function describeQuiz(q: QuizAnswers, language: ResultsLanguage): string {
  const exps = q.experiences
    .map(
      (e) =>
        `[${e.id}] ${e.kind} · ${e.role}${e.organization ? ` @ ${e.organization}` : ""} · ${e.startYear}–${e.endYear ?? "prezent"} · plăcere ${e.enjoyment ? `${e.enjoyment}/5` : "nespusă"}\n  Ce a făcut: ${e.description || "—"}\n  Rezultat: ${e.result || "—"}${e.recognitions?.length ? `\n  Recunoașteri ale locului (dovezi pentru meserie, NU skilluri): ${e.recognitions.join(", ")}` : ""}`,
    )
    .join("\n");
  const skills = q.skills.length
    ? q.skills.map((s) => `- ${s.name}: ${s.years} ani, ${s.selfRating ? `auto-evaluare ${s.selfRating}/5` : "fără auto-evaluare"}`).join("\n")
    : "(niciunul declarat)";
  const g = q.goals;
  return `## Despre
${describeAbout(q.about)}

## Experiențe
${exps}

## Skilluri declarate
${skills}

## Obiective
Obiectiv principal: ${g.mainGoal || "—"}
Domenii alese pe roată: ${q.domains.length ? q.domains.map(domainName).join(", ") : "—"}
Roluri sau domenii care îl atrag: ${g.interests || "—"}
Termen: ${g.timeframe || "—"}
Îi dă energie: ${g.energizers || "—"}
Îl seacă: ${g.drainers || "—"}
Nu acceptă: ${g.dealBreakers || "—"}
Surprinde-mă: ${g.surpriseMe ? "da" : "nu"}

## CV
${q.cv.pdfBase64 ? "Atașat ca PDF mai sus." : q.cv.text.trim() || "Nu a încărcat CV."}

Scrie tot textul în ${language === "en" ? "engleză" : "română"}.`;
}

export class AnalysisError extends Error {}

export async function analyzeWithClaude(quiz: QuizAnswers, language: ResultsLanguage = "ro"): Promise<Analysis> {
  const client = new Anthropic();

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (quiz.cv.pdfBase64) {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: quiz.cv.pdfBase64 },
      title: quiz.cv.pdfName ?? "CV",
    });
  }
  content.push({ type: "text", text: describeQuiz(quiz, language) });

  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 32000,
      // Server-side fallback: if a safety classifier declines, the API re-runs
      // the request on a suitable model inside the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(AnalysisSchema) },
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
    });

    if (response.stop_reason === "refusal") {
      throw new AnalysisError("Analiza a fost refuzată. Verifică textul introdus și încearcă din nou.");
    }
    if (response.stop_reason === "max_tokens" || !response.parsed_output) {
      throw new AnalysisError("Analiza a ieșit incompletă. Încearcă din nou.");
    }
    return response.parsed_output;
  } catch (error) {
    if (error instanceof AnalysisError) throw error;
    if (error instanceof Anthropic.AuthenticationError) {
      throw new AnalysisError("Cheia Anthropic nu e validă. Verifică ANTHROPIC_API_KEY.");
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new AnalysisError("Prea multe cereri acum. Încearcă din nou peste un minut.");
    }
    if (error instanceof Anthropic.APIError) {
      throw new AnalysisError(`Serviciul AI a răspuns cu o eroare (${error.status}). Încearcă din nou.`);
    }
    throw error;
  }
}

/** Real analysis needs credentials; without them the app runs in demo mode. */
export const hasClaudeCredentials = () =>
  Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
